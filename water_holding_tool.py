# -*- coding: utf-8 -*-
"""
water_holding_tool.py
Main plugin class for HydroCatch Post-Rain Water Holding Analyzer & 3D Rain/Flow Simulator.
"""

import os
from qgis.PyQt.QtCore import QObject
from qgis.PyQt.QtGui import QIcon
from qgis.PyQt.QtWidgets import QAction
from .water_holding_dialog import WaterHoldingDialog
from .flow_3d_dialog import Flow3DDialog


class WaterHoldingTool(QObject):
    def __init__(self, iface):
        super().__init__()
        self.iface = iface
        self.plugin_dir = os.path.dirname(__file__)
        self.action = None
        self.action_3d = None
        self.dialog = None
        self.dialog_3d = None

    def initGui(self):
        icon_path = os.path.join(self.plugin_dir, 'icon.png')
        icon = QIcon(icon_path) if os.path.exists(icon_path) else QIcon()

        self.action = QAction(
            icon,
            "HydroCatch - Post-Rain Water Holding Analyzer",
            self.iface.mainWindow()
        )
        self.action.setObjectName("HydroCatchWaterHoldingAction")
        self.action.setToolTip("Extract post-rain water holding areas, ponding depths & storage volumes")
        self.action.triggered.connect(self.run)

        icon_3d_path = os.path.join(self.plugin_dir, 'icon_3d.png')
        icon_3d = QIcon(icon_3d_path) if os.path.exists(icon_3d_path) else icon

        self.action_3d = QAction(
            icon_3d,
            "HydroCatch 3D - Live Rain & Flow Simulator",
            self.iface.mainWindow()
        )
        self.action_3d.setObjectName("HydroCatch3DFlowAction")
        self.action_3d.setToolTip("Open interactive 3D Rain & Overland Flow Physics Simulator")
        self.action_3d.triggered.connect(self.run_3d)

        # Add to Raster menu
        self.iface.addPluginToRasterMenu("HydroCatch", self.action)
        self.iface.addPluginToRasterMenu("HydroCatch", self.action_3d)
        # Add to Plugins menu
        self.iface.addPluginToMenu("&HydroCatch", self.action)
        self.iface.addPluginToMenu("&HydroCatch", self.action_3d)
        # Add to Toolbar
        self.iface.addToolBarIcon(self.action)
        self.iface.addToolBarIcon(self.action_3d)

    def unload(self):
        for act in (self.action, self.action_3d):
            if act:
                self.iface.removePluginRasterMenu("HydroCatch", act)
                self.iface.removePluginMenu("&HydroCatch", act)
                self.iface.removeToolBarIcon(act)
        self.action = None
        self.action_3d = None

    def run(self):
        if self.dialog is None:
            self.dialog = WaterHoldingDialog(self.iface, parent=self.iface.mainWindow())
        self.dialog.populate_raster_layers()
        self.dialog.show()
        self.dialog.raise_()
        self.dialog.activateWindow()

    def run_3d(self):
        if self.dialog_3d is None:
            self.dialog_3d = Flow3DDialog(self.iface, parent=self.iface.mainWindow())
        self.dialog_3d.populate_rasters()
        self.dialog_3d.show()
        self.dialog_3d.raise_()
        self.dialog_3d.activateWindow()
