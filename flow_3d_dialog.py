# -*- coding: utf-8 -*-
"""
flow_3d_dialog.py
QGIS 3D Rain & Overland Flow Simulator Dialog using QWebEngineView + Three.js WebGL2.
"""

import os
import json
import base64
import numpy as np
import rasterio
from rasterio.enums import Resampling

from qgis.PyQt.QtCore import Qt, QUrl, QSize
from qgis.PyQt.QtGui import QIcon, QImage
from qgis.PyQt.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QComboBox,
    QPushButton, QCheckBox, QFileDialog, QMessageBox, QFrame
)
from qgis.PyQt.QtWebEngineWidgets import QWebEngineView, QWebEngineSettings
from qgis.core import (
    QgsProject, QgsMapLayerType, QgsMapSettings, QgsMapRendererSequentialJob
)


class Flow3DDialog(QDialog):
    def __init__(self, iface, parent=None):
        super().__init__(parent)
        self.iface = iface
        self.flow_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "flow_3d")
        self.setWindowTitle("HydroCatch 3D — Live Rain & Overland Flow Simulator")
        self.setWindowFlags(
            Qt.Window |
            Qt.WindowMinimizeButtonHint |
            Qt.WindowMaximizeButtonHint |
            Qt.WindowCloseButtonHint
        )
        self.resize(1180, 780)
        self.init_ui()
        self.populate_rasters()

    def init_ui(self):
        layout = QVBoxLayout(self)
        layout.setContentsMargins(6, 6, 6, 6)
        layout.setSpacing(6)

        # Top Control Bar
        bar = QFrame(self)
        bar.setStyleSheet("background: #0f172a; color: #f8fafc; border-radius: 6px; padding: 4px;")
        bar_layout = QHBoxLayout(bar)
        bar_layout.setContentsMargins(10, 6, 10, 6)
        bar_layout.setSpacing(8)

        lbl = QLabel("DEM Layer:")
        lbl.setStyleSheet("color: #cbd5e1; font-weight: bold;")
        bar_layout.addWidget(lbl)

        self.cmb_raster = QComboBox()
        self.cmb_raster.setMinimumWidth(220)
        self.cmb_raster.setStyleSheet("background: #1e293b; color: #f8fafc; padding: 4px 8px; border: 1px solid #334155; border-radius: 4px;")
        bar_layout.addWidget(self.cmb_raster)

        btn_browse = QPushButton("Browse .tif...")
        btn_browse.setStyleSheet("background: #334155; color: #f8fafc; padding: 5px 10px; border-radius: 4px;")
        btn_browse.clicked.connect(self.browse_dem)
        bar_layout.addWidget(btn_browse)

        lbl_q = QLabel("Grid:")
        lbl_q.setStyleSheet("color: #cbd5e1;")
        bar_layout.addWidget(lbl_q)

        self.cmb_quality = QComboBox()
        self.cmb_quality.addItem("Balanced (220px)", 220)
        self.cmb_quality.addItem("Fast (160px)", 160)
        self.cmb_quality.addItem("High Detail (256px)", 256)
        self.cmb_quality.setStyleSheet("background: #1e293b; color: #f8fafc; padding: 4px 8px; border: 1px solid #334155; border-radius: 4px;")
        bar_layout.addWidget(self.cmb_quality)

        self.chk_drape_map = QCheckBox("Drape QGIS Map Canvas")
        self.chk_drape_map.setChecked(True)
        self.chk_drape_map.setStyleSheet("color: #38bdf8; font-weight: bold;")
        self.chk_drape_map.setToolTip("Renders active QGIS layers (satellite, contours, basins) as 3D ground texture")
        bar_layout.addWidget(self.chk_drape_map)

        bar_layout.addStretch()

        self.btn_load = QPushButton("🌧️ Launch 3D Simulator")
        self.btn_load.setStyleSheet("background: #0284c7; color: white; font-weight: bold; padding: 6px 14px; border-radius: 4px;")
        self.btn_load.clicked.connect(self.load_simulation)
        bar_layout.addWidget(self.btn_load)

        layout.addWidget(bar)

        # WebEngine 3D Viewport
        self.webview = QWebEngineView(self)
        settings = self.webview.settings()
        settings.setAttribute(QWebEngineSettings.WebGLEnabled, True)
        settings.setAttribute(QWebEngineSettings.Accelerated2dCanvasEnabled, True)
        settings.setAttribute(QWebEngineSettings.LocalContentCanAccessFileUrls, True)
        settings.setAttribute(QWebEngineSettings.LocalContentCanAccessRemoteUrls, True)
        layout.addWidget(self.webview, 1)

        # Placeholder HTML before loading
        self.webview.setHtml("""
        <html><body style="background:#0e1411; color:#94a3b8; font-family:system-ui; display:flex; align-items:center; justify-content:center; height:100vh; margin:0; flex-direction:column;">
          <h2 style="color:#38bdf8; margin-bottom:8px;">HydroCatch 3D Rain & Overland Flow Simulator</h2>
          <p>Select a DEM raster above and click <b>Launch 3D Simulator</b> to start.</p>
        </body></html>
        """)

    def populate_rasters(self):
        self.cmb_raster.clear()
        for lyr in QgsProject.instance().mapLayers().values():
            if lyr.type() == QgsMapLayerType.RasterLayer:
                self.cmb_raster.addItem(lyr.name(), lyr.source())

        default_girnar = r"D:\Girnar\DEM_30m.tif"
        if self.cmb_raster.count() == 0 and os.path.exists(default_girnar):
            self.cmb_raster.addItem("DEM_30m.tif (D:\\Girnar)", default_girnar)

    def browse_dem(self):
        f, _ = QFileDialog.getOpenFileName(self, "Select DEM Raster", "", "GeoTIFF (*.tif *.tiff);;All Files (*.*)")
        if f:
            self.cmb_raster.addItem(os.path.basename(f), f)
            self.cmb_raster.setCurrentIndex(self.cmb_raster.count() - 1)

    def render_qgis_map_texture(self, bounds_rect, crs, width_px, height_px):
        """Renders current QGIS map layers over the DEM extent into a PNG base64 Data URL."""
        try:
            layers = [lyr for lyr in QgsProject.instance().mapLayers().values()]
            if not layers:
                return None

            settings = QgsMapSettings()
            settings.setLayers(self.iface.mapCanvas().layers() if self.iface else layers)
            settings.setDestinationCrs(crs)
            settings.setExtent(bounds_rect)
            settings.setOutputSize(QSize(width_px, height_px))

            job = QgsMapRendererSequentialJob(settings)
            job.start()
            job.waitForFinished()
            img = job.renderedImage()

            tmp_png = os.path.join(self.flow_dir, "_qgis_tex.png")
            img.save(tmp_png, "PNG")
            with open(tmp_png, "rb") as f:
                b64 = base64.b64encode(f.read()).decode("ascii")
            return f"data:image/png;base64,{b64}"
        except Exception as e:
            print("Map texture render skipped:", e)
            return None

    def load_simulation(self):
        dem_path = self.cmb_raster.currentData()
        if not dem_path or not os.path.exists(dem_path):
            QMessageBox.warning(self, "Missing DEM", "Please select or browse to a valid DEM raster file.")
            return

        max_dim = self.cmb_quality.currentData() or 220

        try:
            with rasterio.open(dem_path) as src:
                H0, W0 = src.height, src.width
                scale = min(1.0, max_dim / float(max(H0, W0)))
                W = max(8, int(round(W0 * scale)))
                H = max(8, int(round(H0 * scale)))

                dem = src.read(
                    1,
                    out_shape=(H, W),
                    resampling=Resampling.bilinear
                ).astype(np.float32)

                nodata = src.nodata
                transform = src.transform
                crs = src.crs
                bounds = src.bounds

            if crs and crs.is_projected:
                cell_w_m = abs(transform[0]) * (W0 / float(W))
                cell_h_m = abs(transform[4]) * (H0 / float(H))
            else:
                lat_center = (bounds.bottom + bounds.top) / 2.0
                lat_rad = np.radians(lat_center)
                cell_w_m = abs(transform[0]) * (W0 / float(W)) * 111320.0 * np.cos(lat_rad)
                cell_h_m = abs(transform[4]) * (H0 / float(H)) * 110540.0

            cell_m = float((cell_w_m + cell_h_m) / 2.0)

            valid = np.isfinite(dem)
            if nodata is not None:
                valid &= (dem != nodata)

            sec = np.where(valid, 0, -1).astype(np.int8)
            dem_clean = np.where(valid, np.round(dem, 2), np.nan)

            # Convert NaNs to null or min valid elevation so JSON serializes cleanly
            min_z = float(np.nanmin(dem_clean)) if np.any(valid) else 0.0
            ex_list = [round(float(v), 2) if np.isfinite(v) else round(min_z, 2) for v in dem_clean.ravel()]
            sec_list = [int(v) for v in sec.ravel()]

            photo_data_url = None
            if self.chk_drape_map.isChecked() and self.iface:
                from qgis.core import QgsRectangle, QgsCoordinateReferenceSystem
                q_rect = QgsRectangle(bounds.left, bounds.bottom, bounds.right, bounds.top)
                q_crs = QgsCoordinateReferenceSystem(crs.to_wkt()) if crs else QgsProject.instance().crs()
                tex_w = min(1024, W * 4)
                tex_h = min(1024, H * 4)
                photo_data_url = self.render_qgis_map_texture(q_rect, q_crs, tex_w, tex_h)

            payload = {
                "W": W,
                "H": H,
                "cell": round(cell_m, 2),
                "ex": ex_list,
                "sec": sec_list,
                "photoDataUrl": photo_data_url
            }

            sim_js_path = os.path.join(self.flow_dir, "sim_data.js")
            with open(sim_js_path, "w", encoding="utf-8") as f:
                f.write("window.QGIS_DEM_DATA = ")
                json.dump(payload, f)
                f.write(";\n")

            html_path = os.path.join(self.flow_dir, "flow_3d.html")
            self.webview.load(QUrl.fromLocalFile(html_path))

        except Exception as e:
            QMessageBox.critical(self, "3D Load Error", f"Failed to load DEM into 3D simulator:\n{e}")
