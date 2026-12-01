# -*- coding: utf-8 -*-
"""
HydroCatch: Post-Rain Water Holding Analyzer
QGIS Plugin initialization.
"""

def classFactory(iface):
    from .water_holding_tool import WaterHoldingTool
    return WaterHoldingTool(iface)
