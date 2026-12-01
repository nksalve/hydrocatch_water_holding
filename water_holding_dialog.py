# -*- coding: utf-8 -*-
"""
water_holding_dialog.py
PyQt GUI Dialog for HydroCatch Post-Rain Water Holding Analyzer plugin.
"""

import os
from qgis.PyQt.QtCore import Qt, QThread, pyqtSignal
from qgis.PyQt.QtGui import QIcon, QFont, QColor
from qgis.PyQt.QtWidgets import (
    QDialog, QVBoxLayout, QHBoxLayout, QLabel, QComboBox,
    QPushButton, QDoubleSpinBox, QSpinBox, QCheckBox, QLineEdit,
    QFileDialog, QProgressBar, QTextEdit, QGroupBox, QGridLayout,
    QMessageBox, QFrame
)
from qgis.core import (
    QgsProject, QgsMapLayerType, QgsRasterLayer, QgsVectorLayer,
    QgsGraduatedSymbolRenderer, QgsRendererRange, QgsFillSymbol,
    QgsRasterShader, QgsColorRampShader, QgsSingleBandPseudoColorRenderer
)

class WorkerThread(QThread):
    progress = pyqtSignal(int, str)
    finished = pyqtSignal(dict)
    error = pyqtSignal(str)

    def __init__(self, engine_func, kwargs):
        super().__init__()
        self.engine_func = engine_func
        self.kwargs = kwargs

    def run(self):
        try:
            def cb(pct, msg):
                self.progress.emit(pct, msg)

            self.kwargs['progress_callback'] = cb
            results = self.engine_func(**self.kwargs)
            self.finished.emit(results)
        except Exception as e:
            self.error.emit(str(e))

class WaterHoldingDialog(QDialog):
    def __init__(self, iface, parent=None):
        super().__init__(parent)
        self.iface = iface
        self.last_results = None
        self.init_ui()
        self.populate_raster_layers()

    def init_ui(self):
        self.setWindowTitle("HydroCatch - Post-Rain Water Holding & Ponding Analyzer")
        self.resize(620, 720)
        self.setMinimumWidth(560)

        main_layout = QVBoxLayout(self)
        main_layout.setSpacing(12)
        main_layout.setContentsMargins(16, 16, 16, 16)

        # Header Banner
        header = QFrame(self)
        header.setStyleSheet("background: qlineargradient(x1:0, y1:0, x2:1, y2:0, stop:0 #0f172a, stop:1 #1e293b); border-radius: 8px; padding: 10px;")
        h_layout = QHBoxLayout(header)
        h_layout.setContentsMargins(10, 8, 10, 8)

        icon_label = QLabel()
        icon_path = os.path.join(os.path.dirname(__file__), 'icon.png')
        if os.path.exists(icon_path):
            icon_label.setPixmap(QIcon(icon_path).pixmap(48, 48))
        h_layout.addWidget(icon_label)

        title_vbox = QVBoxLayout()
        title_lbl = QLabel("HydroCatch: Post-Rain Water Holding Analyzer")
        title_lbl.setStyleSheet("color: #38bdf8; font-size: 16px; font-weight: bold;")
        sub_lbl = QLabel("Extract depression storage basins, holding volumes (m³), ponding depths & KML")
        sub_lbl.setStyleSheet("color: #94a3b8; font-size: 11px;")
        title_vbox.addWidget(title_lbl)
        title_vbox.addWidget(sub_lbl)
        h_layout.addLayout(title_vbox)
        h_layout.addStretch()
        main_layout.addWidget(header)

        # Section 1: DEM Input
        dem_grp = QGroupBox("1. Digital Elevation Model (DEM) Input")
        dem_layout = QGridLayout(dem_grp)
        dem_layout.setSpacing(8)

        dem_layout.addWidget(QLabel("Select Active QGIS Raster:"), 0, 0)
        self.cmb_raster = QComboBox()
        self.cmb_raster.currentIndexChanged.connect(self.on_raster_selected)
        dem_layout.addWidget(self.cmb_raster, 0, 1)

        btn_refresh = QPushButton("⟳")
        btn_refresh.setFixedWidth(32)
        btn_refresh.setToolTip("Refresh loaded raster layers")
        btn_refresh.clicked.connect(self.populate_raster_layers)
        dem_layout.addWidget(btn_refresh, 0, 2)

        dem_layout.addWidget(QLabel("Or Select File on Disk:"), 1, 0)
        self.txt_dem_path = QLineEdit()
        self.txt_dem_path.setPlaceholderText("Select or browse .tif, .dem, .img...")
        self.txt_dem_path.textChanged.connect(self.on_dem_path_changed)
        dem_layout.addWidget(self.txt_dem_path, 1, 1)

        btn_browse_dem = QPushButton("Browse...")
        btn_browse_dem.clicked.connect(self.browse_dem)
        dem_layout.addWidget(btn_browse_dem, 1, 2)

        main_layout.addWidget(dem_grp)

        # Section 2: Depression Thresholds
        thresh_grp = QGroupBox("2. Depression Storage & Ponding Thresholds")
        thresh_layout = QGridLayout(thresh_grp)
        thresh_layout.setSpacing(8)

        thresh_layout.addWidget(QLabel("Minimum Ponding Depth:"), 0, 0)
        self.spn_depth = QDoubleSpinBox()
        self.spn_depth.setRange(0.05, 50.0)
        self.spn_depth.setValue(0.35)
        self.spn_depth.setSingleStep(0.05)
        self.spn_depth.setSuffix(" m")
        self.spn_depth.setToolTip("Depressions shallower than this are treated as micro-roughness and ignored.")
        thresh_layout.addWidget(self.spn_depth, 0, 1)

        thresh_layout.addWidget(QLabel("Minimum Surface Area:"), 1, 0)
        self.spn_area = QSpinBox()
        self.spn_area.setRange(10, 1000000)
        self.spn_area.setValue(500)
        self.spn_area.setSingleStep(100)
        self.spn_area.setSuffix(" m²")
        thresh_layout.addWidget(self.spn_area, 1, 1)

        thresh_layout.addWidget(QLabel("Minimum Holding Volume:"), 2, 0)
        self.spn_volume = QSpinBox()
        self.spn_volume.setRange(10, 50000000)
        self.spn_volume.setValue(500)
        self.spn_volume.setSingleStep(250)
        self.spn_volume.setSuffix(" m³")
        thresh_layout.addWidget(self.spn_volume, 2, 1)

        main_layout.addWidget(thresh_grp)

        # Section 3: Outputs & Exports
        out_grp = QGroupBox("3. Output Layers & File Exports")
        out_layout = QGridLayout(out_grp)
        out_layout.setSpacing(8)

        self.chk_load_basins = QCheckBox("Add Water Holding Basins (Vector Polygons) to QGIS Map")
        self.chk_load_basins.setChecked(True)
        out_layout.addWidget(self.chk_load_basins, 0, 0, 1, 3)

        self.chk_style_basins = QCheckBox("Apply Graduated Water Depth Symbology (Cyan to Deep Blue)")
        self.chk_style_basins.setChecked(True)
        self.chk_style_basins.setStyleSheet("margin-left: 20px; color: #0284c7; font-weight: bold;")
        out_layout.addWidget(self.chk_style_basins, 1, 0, 1, 3)

        self.chk_load_depth_raster = QCheckBox("Add Continuous Water Depth Map (Raster)")
        self.chk_load_depth_raster.setChecked(True)
        out_layout.addWidget(self.chk_load_depth_raster, 2, 0, 1, 3)

        self.chk_export_kml = QCheckBox("Export Styled KML (.kml for Google Earth & GPS):")
        self.chk_export_kml.setChecked(True)
        out_layout.addWidget(self.chk_export_kml, 3, 0)

        self.txt_kml_path = QLineEdit()
        out_layout.addWidget(self.txt_kml_path, 3, 1)
        btn_browse_kml = QPushButton("Browse...")
        btn_browse_kml.clicked.connect(self.browse_kml)
        out_layout.addWidget(btn_browse_kml, 3, 2)

        self.chk_export_gpkg = QCheckBox("Export GeoPackage (.gpkg):")
        self.chk_export_gpkg.setChecked(True)
        out_layout.addWidget(self.chk_export_gpkg, 4, 0)

        self.txt_gpkg_path = QLineEdit()
        out_layout.addWidget(self.txt_gpkg_path, 4, 1)
        btn_browse_gpkg = QPushButton("Browse...")
        btn_browse_gpkg.clicked.connect(self.browse_gpkg)
        out_layout.addWidget(btn_browse_gpkg, 4, 2)

        main_layout.addWidget(out_grp)

        # Section 4: Progress & Status
        self.progress_bar = QProgressBar()
        self.progress_bar.setRange(0, 100)
        self.progress_bar.setValue(0)
        self.progress_bar.setTextVisible(True)
        main_layout.addWidget(self.progress_bar)

        self.lbl_status = QLabel("Ready. Select DEM and click 'Run Analysis'.")
        self.lbl_status.setStyleSheet("color: #64748b; font-style: italic;")
        main_layout.addWidget(self.lbl_status)

        # Summary Results Area
        self.txt_results = QTextEdit()
        self.txt_results.setReadOnly(True)
        self.txt_results.setMaximumHeight(110)
        self.txt_results.setVisible(False)
        self.txt_results.setStyleSheet("background: #0f172a; color: #e2e8f0; font-family: Consolas, monospace; font-size: 11px; border-radius: 4px; padding: 6px;")
        main_layout.addWidget(self.txt_results)

        # Bottom Buttons
        btn_layout = QHBoxLayout()
        self.btn_zoom = QPushButton("🔍 Zoom to Water Basins")
        self.btn_zoom.setVisible(False)
        self.btn_zoom.clicked.connect(self.zoom_to_basins)
        btn_layout.addWidget(self.btn_zoom)

        self.btn_3d = QPushButton("🌧️ 3D Rain & Flow")
        self.btn_3d.setStyleSheet("background-color: #0f172a; color: #38bdf8; font-weight: bold; padding: 8px 12px; border: 1px solid #0284c7; border-radius: 4px;")
        self.btn_3d.clicked.connect(self.open_3d_simulator)
        btn_layout.addWidget(self.btn_3d)

        btn_layout.addStretch()

        self.btn_run = QPushButton("⚡ Run Water Holding Analysis")
        self.btn_run.setStyleSheet("background-color: #0284c7; color: white; font-weight: bold; padding: 8px 16px; border-radius: 4px; font-size: 13px;")
        self.btn_run.clicked.connect(self.run_analysis)
        btn_layout.addWidget(self.btn_run)

        btn_close = QPushButton("Close")
        btn_close.clicked.connect(self.close)
        btn_layout.addWidget(btn_close)

        main_layout.addLayout(btn_layout)

    def populate_raster_layers(self):
        self.cmb_raster.clear()
        layers = QgsProject.instance().mapLayers().values()
        raster_count = 0
        for lyr in layers:
            if lyr.type() == QgsMapLayerType.RasterLayer:
                self.cmb_raster.addItem(lyr.name(), lyr.source())
                raster_count += 1

        if raster_count == 0:
            self.cmb_raster.addItem("-- No raster layers in project (Browse below) --", "")
            # Check default Girnar DEM if exists
            default_girnar = r"D:\Girnar\DEM_30m.tif"
            if os.path.exists(default_girnar) and not self.txt_dem_path.text():
                self.txt_dem_path.setText(default_girnar)

    def on_raster_selected(self, index):
        src = self.cmb_raster.currentData()
        if src and os.path.exists(src):
            self.txt_dem_path.setText(src)

    def on_dem_path_changed(self, path):
        if path and os.path.exists(path):
            base_dir = os.path.dirname(os.path.abspath(path))
            name = os.path.splitext(os.path.basename(path))[0]
            if not self.txt_kml_path.text() or self.txt_kml_path.text().endswith("_water_holding.kml"):
                self.txt_kml_path.setText(os.path.join(base_dir, f"{name}_water_holding.kml"))
            if not self.txt_gpkg_path.text() or self.txt_gpkg_path.text().endswith("_water_holding.gpkg"):
                self.txt_gpkg_path.setText(os.path.join(base_dir, f"{name}_water_holding.gpkg"))

    def browse_dem(self):
        f, _ = QFileDialog.getOpenFileName(self, "Select Digital Elevation Model", "", "GeoTIFF (*.tif *.tiff);;All Raster Files (*.*)")
        if f:
            self.txt_dem_path.setText(f)

    def browse_kml(self):
        f, _ = QFileDialog.getSaveFileName(self, "Save Water Holding KML", self.txt_kml_path.text(), "KML Files (*.kml)")
        if f:
            self.txt_kml_path.setText(f)

    def browse_gpkg(self):
        f, _ = QFileDialog.getSaveFileName(self, "Save Water Holding GeoPackage", self.txt_gpkg_path.text(), "GeoPackage (*.gpkg);;Shapefile (*.shp)")
        if f:
            self.txt_gpkg_path.setText(f)

    def run_analysis(self):
        dem_path = self.txt_dem_path.text().strip()
        if not dem_path or not os.path.exists(dem_path):
            QMessageBox.warning(self, "Missing DEM", "Please select a valid DEM elevation raster file first.")
            return

        min_depth = self.spn_depth.value()
        min_area = float(self.spn_area.value())
        min_vol = float(self.spn_volume.value())

        base_dir = os.path.dirname(os.path.abspath(dem_path))
        name = os.path.splitext(os.path.basename(dem_path))[0]

        out_gpkg = self.txt_gpkg_path.text().strip() if self.chk_export_gpkg.isChecked() or self.chk_load_basins.isChecked() else None
        if not out_gpkg and (self.chk_load_basins.isChecked() or self.chk_export_gpkg.isChecked()):
            out_gpkg = os.path.join(base_dir, f"{name}_water_holding.gpkg")
            self.txt_gpkg_path.setText(out_gpkg)

        out_kml = self.txt_kml_path.text().strip() if self.chk_export_kml.isChecked() else None
        out_depth = os.path.join(base_dir, f"{name}_ponding_depth.tif") if self.chk_load_depth_raster.isChecked() else None

        self.btn_run.setEnabled(False)
        self.progress_bar.setValue(0)
        self.lbl_status.setText("Starting Priority-Flood analysis...")

        # Import engine
        from .water_holding_engine import run_water_holding_analysis

        kwargs = {
            'dem_path': dem_path,
            'min_depth_m': min_depth,
            'min_area_m2': min_area,
            'min_volume_m3': min_vol,
            'out_vector_path': out_gpkg,
            'out_depth_raster_path': out_depth,
            'out_kml_path': out_kml
        }

        self.worker = WorkerThread(run_water_holding_analysis, kwargs)
        self.worker.progress.connect(self.on_worker_progress)
        self.worker.finished.connect(self.on_worker_finished)
        self.worker.error.connect(self.on_worker_error)
        self.worker.start()

    def on_worker_progress(self, pct, msg):
        self.progress_bar.setValue(pct)
        self.lbl_status.setText(msg)

    def on_worker_error(self, err_msg):
        self.btn_run.setEnabled(True)
        self.lbl_status.setText("Error during calculation.")
        QMessageBox.critical(self, "Analysis Failed", f"An error occurred during analysis:\n{err_msg}")

    def on_worker_finished(self, results):
        self.btn_run.setEnabled(True)
        self.progress_bar.setValue(100)
        self.last_results = results
        num = results['num_basins']
        vol_m3 = results['total_volume_m3']
        vol_ml = results['total_volume_ml']
        area_ha = results['total_area_ha']
        max_d = results['max_depth_m']

        self.lbl_status.setText(f"Done! {num:,} basins extracted ({vol_m3:,.0f} m³ total holding capacity).")

        summary_text = (
            f"=== HYDROCATCH WATER HOLDING ANALYSIS SUMMARY ===\n"
            f"Basins Extracted: {num:,}\n"
            f"Total Water Holding Capacity: {vol_m3:,.0f} m³ ({vol_ml:,.1f} Megaliters)\n"
            f"Total Flooded Surface Area: {area_ha:,.1f} ha ({area_ha*10000:,.0f} m²)\n"
            f"Maximum Ponding Depth: {max_d:.2f} m\n"
        )
        if results.get('out_vector_path'):
            summary_text += f"Vector Layer: {results['out_vector_path']}\n"
        if results.get('out_kml_path'):
            summary_text += f"Styled KML: {results['out_kml_path']}\n"
        if results.get('out_depth_raster_path'):
            summary_text += f"Depth Raster: {results['out_depth_raster_path']}\n"

        self.txt_results.setText(summary_text)
        self.txt_results.setVisible(True)

        # Load layers into QGIS
        self.load_results_into_qgis(results)

        self.btn_zoom.setVisible(True)
        QMessageBox.information(
            self,
            "Water Holding Analysis Complete",
            f"Successfully extracted {num:,} post-rain water holding areas!\n\n"
            f"• Storage Capacity: {vol_m3:,.0f} m³ ({vol_ml:,.1f} ML)\n"
            f"• Flooded Area: {area_ha:,.1f} ha\n"
            f"• Max Depth: {max_d:.2f} m\n\n"
            f"Layers have been added to your QGIS map canvas."
        )

    def load_results_into_qgis(self, results):
        project = QgsProject.instance()

        # 1. Depth Raster
        if self.chk_load_depth_raster.isChecked() and results.get('out_depth_raster_path') and os.path.exists(results['out_depth_raster_path']):
            r_path = results['out_depth_raster_path']
            r_name = os.path.splitext(os.path.basename(r_path))[0]
            rlayer = QgsRasterLayer(r_path, r_name)
            if rlayer.isValid():
                # Apply blues shader
                shader = QgsRasterShader()
                ramp = QgsColorRampShader()
                ramp.setColorRampType(QgsColorRampShader.Interpolated)
                max_d = max(3.0, results['max_depth_m'])
                items = [
                    QgsColorRampShader.ColorRampItem(0.0, QColor(0, 0, 0, 0), "0 m"),
                    QgsColorRampShader.ColorRampItem(0.35, QColor(103, 232, 249, 180), "0.35 m"),
                    QgsColorRampShader.ColorRampItem(1.0, QColor(2, 132, 199, 210), "1.0 m"),
                    QgsColorRampShader.ColorRampItem(3.0, QColor(29, 78, 216, 230), "3.0 m"),
                    QgsColorRampShader.ColorRampItem(max_d, QColor(30, 27, 75, 255), f"{max_d:.1f} m")
                ]
                ramp.setColorRampItemList(items)
                shader.setRasterShaderFunction(ramp)
                renderer = QgsSingleBandPseudoColorRenderer(rlayer.dataProvider(), 1, shader)
                rlayer.setRenderer(renderer)
                rlayer.triggerRepaint()
                project.addMapLayer(rlayer)

        # 2. Water Holding Polygons
        if self.chk_load_basins.isChecked() and results.get('out_vector_path') and os.path.exists(results['out_vector_path']):
            v_path = results['out_vector_path']
            v_name = f"Water Holding Basins ({results['num_basins']:,})"
            vlayer = QgsVectorLayer(v_path, v_name, "ogr")
            if vlayer.isValid():
                if self.chk_style_basins.isChecked():
                    self.apply_water_symbology(vlayer, results['max_depth_m'])

                # Set map tip template
                tip = (
                    '<div style="font-family:Arial; font-size:12px; padding:6px; background:#0f172a; color:#f8fafc; border-radius:4px;">'
                    '<h4 style="margin:0 0 6px 0; color:#38bdf8;">Basin #[% "Basin_ID" %]</h4>'
                    '<b>Water Volume:</b> [% format_number("Volume_m3", 1) %] m³ ([% format_number("Volume_ML", 2) %] ML)<br>'
                    '<b>Max Ponding Depth:</b> [% format_number("MaxDepth_m", 2) %] m<br>'
                    '<b>Mean Depth:</b> [% format_number("MeanDepth_m", 2) %] m<br>'
                    '<b>Flooded Area:</b> [% format_number("Area_Ha", 2) %] ha ([% format_number("Area_m2", 0) %] m²)<br>'
                    '<b>Spill Elevation:</b> [% format_number("SpillElev_m", 1) %] m<br>'
                    '<b>Rain to Fill:</b> [% format_number("FillRain_mm", 1) %] mm'
                    '</div>'
                )
                vlayer.setMapTipTemplate(tip)
                project.addMapLayer(vlayer)
                self.last_vlayer = vlayer

    def apply_water_symbology(self, vlayer, max_depth):
        ranges = [
            QgsRendererRange(0.0, 1.0, QgsFillSymbol.createSimple({'color': '103,232,249,160', 'outline_color': '2,132,199,220', 'outline_width': '0.3'}), "Shallow (< 1.0m)"),
            QgsRendererRange(1.0, 2.5, QgsFillSymbol.createSimple({'color': '2,132,199,190', 'outline_color': '3,105,161,240', 'outline_width': '0.4'}), "Moderate (1.0m - 2.5m)"),
            QgsRendererRange(2.5, 5.0, QgsFillSymbol.createSimple({'color': '29,78,216,215', 'outline_color': '30,64,175,255', 'outline_width': '0.5'}), "Deep Basin (2.5m - 5.0m)"),
            QgsRendererRange(5.0, 999.0, QgsFillSymbol.createSimple({'color': '30,27,75,235', 'outline_color': '15,23,42,255', 'outline_width': '0.6'}), "Major Reservoir (> 5.0m)")
        ]
        renderer = QgsGraduatedSymbolRenderer('MaxDepth_m', ranges)
        vlayer.setRenderer(renderer)
        vlayer.triggerRepaint()

    def zoom_to_basins(self):
        if hasattr(self, 'last_vlayer') and self.last_vlayer and self.last_vlayer.isValid():
            canvas = self.iface.mapCanvas()
            canvas.setExtent(self.last_vlayer.extent())
            canvas.refresh()

    def open_3d_simulator(self):
        from .flow_3d_dialog import Flow3DDialog
        if not hasattr(self, 'dialog_3d') or self.dialog_3d is None:
            self.dialog_3d = Flow3DDialog(self.iface, parent=self.iface.mainWindow() if self.iface else self)
        self.dialog_3d.populate_rasters()
        dem_path = self.txt_dem_path.text().strip()
        if dem_path and os.path.exists(dem_path):
            idx = self.dialog_3d.cmb_raster.findData(dem_path)
            if idx < 0:
                self.dialog_3d.cmb_raster.addItem(os.path.basename(dem_path), dem_path)
                idx = self.dialog_3d.cmb_raster.count() - 1
            self.dialog_3d.cmb_raster.setCurrentIndex(idx)
        self.dialog_3d.show()
        self.dialog_3d.raise_()
        self.dialog_3d.activateWindow()
        if dem_path and os.path.exists(dem_path):
            self.dialog_3d.load_simulation()
