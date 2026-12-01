# HydroCatch: Post-Rain Water Holding Analyzer

![QGIS](https://img.shields.io/badge/QGIS-3.0%20--%204.99-green.svg)
![Qt6](https://img.shields.io/badge/Qt6-Supported-blue.svg)
![License](https://img.shields.io/badge/License-GPLv3-blue.svg)

A **QGIS 3 / Qt6** plugin that automatically runs **Priority-Flood depression filling** on any Digital Elevation Model (DEM) to extract post-rain water holding areas, ponding depths, surface areas, and volumetric storage capacity (`m³`) with graduated blue symbology and Google Earth KML export.

---

## Features

- **Priority-Flood Depression Filling**: Identifies natural and terrain-based post-rain water holding basins on any DEM.
- **Ponding Depth & Volumetric Storage**: Computes water holding surface area, ponding depths, and storage volume (`m³`).
- **Styled QGIS Output**: Automatically adds extracted water-holding layers to QGIS with graduated blue symbology.
- **3D Rain & Flow Visualization**: Built-in 3D rainfall and ponding viewer (`flow_3d`).
- **GeoPackage & Google Earth KML Export**: Save results directly to `.gpkg` and `.kml` for viewing in Google Earth.
- **QGIS 3 & Qt6 Ready**: Compatible with QGIS `3.0` through `4.99` (`supportsQt6=True`).

---

## Installation

### Requirements
- **QGIS 3.0 – 4.99** (Qt5 and Qt6 supported).

### Method 1: Install from ZIP (Recommended)
1. Download `hydrocatch_water_holding.zip` from the repository Releases (or compress the `water_holding_tool/` folder into a `.zip` file).
2. Open **QGIS**.
3. Go to **Plugins → Manage and Install Plugins...**
4. Select the **Install from ZIP** tab on the left.
5. Browse to `hydrocatch_water_holding.zip` and click **Install Plugin**.
6. Go to the **Installed** tab and ensure **HydroCatch: Post-Rain Water Holding Analyzer** is checked.

### Method 2: Manual Installation
1. Clone or download this repository.
2. Copy the `water_holding_tool/` folder into your QGIS plugins directory:
   - **Windows**: `%APPDATA%\QGIS\QGIS3\profiles\default\python\plugins\`
   - **Linux**: `~/.local/share/QGIS/QGIS3/profiles/default/python/plugins/`
   - **macOS**: `~/Library/Application Support/QGIS/QGIS3/profiles/default/python/plugins/`
3. Restart QGIS, then open **Plugins → Manage and Install Plugins... → Installed** and enable **HydroCatch: Post-Rain Water Holding Analyzer**.

---

## How to Use

### Step 1: Open HydroCatch
1. Load any DEM raster layer into QGIS (or have a DEM `.tif` ready on disk).
2. Click the **HydroCatch** icon on the QGIS toolbar (or open it from **Plugins**).

### Step 2: Select DEM & Output Paths
1. Choose your DEM from the raster dropdown (click **⟳** to refresh), or click **Browse...** to load a DEM file from disk.
2. *(Optional)* Set custom output file paths for Google Earth `.kml` and GeoPackage `.gpkg` using their **Browse...** buttons.

### Step 3: Run Water Holding Analysis
1. Click **⚡ Run Water Holding Analysis**.
2. HydroCatch runs Priority-Flood depression filling, computes ponding depths and storage volumes (`m³`), and adds the styled water-holding basin layers to QGIS.
3. Click **🔍 Zoom to Water Basins** to focus the QGIS map canvas on the extracted holding areas.

### Step 4: View 3D Rain & Flow
- Click **🌧️ 3D Rain & Flow** to open the interactive 3D rainfall and ponding visualization.

---

## Repository Structure

```text
hydrocatch-water-holding/
├── water_holding_tool/
│   ├── __init__.py
│   ├── metadata.txt
│   ├── water_holding_tool.py
│   ├── water_holding_dialog.py
│   ├── water_holding_engine.py
│   ├── flow_3d_dialog.py
│   ├── icon.png
│   ├── icon_3d.png
│   └── flow_3d/
├── LICENSE
├── .gitignore
└── README.md
```

---

## License & Author

- **Author**: Nikunj Salve (<nksalve.work@gmail.com>)
- **License**: GNU General Public License v3.0 or later (`GPL-3.0-or-later`) — see [LICENSE](LICENSE).
