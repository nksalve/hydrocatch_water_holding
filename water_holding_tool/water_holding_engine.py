"""
water_holding_engine.py
High-performance hydrologic depression storage and post-rain water holding area extraction engine.
Uses Priority-Flood sink filling, vectorized scipy statistics, rasterio polygonization,
and exports to GeoPackage, Shapefile, and styled KML.
"""

import os
import time
import heapq
import numpy as np
import rasterio
from rasterio.features import shapes
from shapely.geometry import shape, MultiPolygon
from scipy.ndimage import label, maximum, mean, sum as ndi_sum
from osgeo import gdal, ogr, osr

gdal.UseExceptions()
gdal.AllRegister()
ogr.RegisterAll()

def run_water_holding_analysis(
    dem_path,
    min_depth_m=0.35,
    min_area_m2=500.0,
    min_volume_m3=500.0,
    rain_event_mm=50.0,
    out_vector_path=None,
    out_depth_raster_path=None,
    out_kml_path=None,
    progress_callback=None
):
    """
    Executes depression filling, water holding basin extraction, and exports.
    progress_callback: callable(percent: int, message: str)
    Returns: dict of summary statistics and generated output paths.
    """
    def update_progress(pct, msg):
        if progress_callback:
            progress_callback(pct, msg)
        print(f"[{pct:3d}%] {msg}")

    update_progress(5, f"Opening DEM: {os.path.basename(dem_path)}")
    with rasterio.open(dem_path) as src:
        dem = src.read(1).astype(np.float64)
        profile = src.profile.copy()
        transform = src.transform
        crs = src.crs
        nodata = src.nodata
        H, W = dem.shape

    # Handle NoData or NaNs
    if nodata is not None:
        dem[dem == nodata] = np.nan

    # Approximate cell dimensions in meters
    # If projected (meters), use direct transform res
    if crs and crs.is_projected:
        cell_w_m = abs(transform[0])
        cell_h_m = abs(transform[4])
    else:
        # Lat/Lon geographic coordinate system (e.g. WGS84 EPSG:4326)
        # Compute central latitude
        lat_center = transform[3] + (H / 2.0) * transform[4]
        lat_rad = np.radians(lat_center)
        cell_w_m = abs(transform[0]) * 111320.0 * np.cos(lat_rad)
        cell_h_m = abs(transform[4]) * 110540.0

    cell_area_m2 = cell_w_m * cell_h_m
    update_progress(10, f"Grid resolution: {cell_w_m:.2f}m x {cell_h_m:.2f}m (Cell Area: {cell_area_m2:.1f} m²)")

    # Priority-Flood Depression Filling
    update_progress(20, f"Running Priority-Flood depression filling on {W}x{H} grid...")
    filled = np.full((H, W), np.inf, dtype=np.float64)
    visited = np.zeros((H, W), dtype=bool)
    pq = []

    # Mask valid cells
    valid_mask = ~np.isnan(dem)
    # If invalid boundary cells exist, handle them
    dem_work = np.where(valid_mask, dem, -9999.0)

    # Push boundary cells into priority queue
    for r in range(H):
        for c in (0, W - 1):
            if valid_mask[r, c]:
                heapq.heappush(pq, (dem[r, c], r, c))
                visited[r, c] = True
                filled[r, c] = dem[r, c]

    for c in range(W):
        for r in (0, H - 1):
            if not visited[r, c] and valid_mask[r, c]:
                heapq.heappush(pq, (dem[r, c], r, c))
                visited[r, c] = True
                filled[r, c] = dem[r, c]

    step_counter = 0
    total_valid = int(np.sum(valid_mask))
    update_interval = max(50000, total_valid // 10)

    while pq:
        elev, r, c = heapq.heappop(pq)
        step_counter += 1
        if step_counter % update_interval == 0:
            pct = 20 + int(35 * (step_counter / total_valid))
            update_progress(min(55, pct), f"Simulating overland drainage equilibrium ({step_counter:,} cells)...")

        for dr, dc in [(-1,0), (1,0), (0,-1), (0,1), (-1,-1), (-1,1), (1,-1), (1,1)]:
            nr, nc = r + dr, c + dc
            if 0 <= nr < H and 0 <= nc < W and not visited[nr, nc] and valid_mask[nr, nc]:
                visited[nr, nc] = True
                fill_elev = max(elev, dem[nr, nc])
                filled[nr, nc] = fill_elev
                heapq.heappush(pq, (fill_elev, nr, nc))

    # Calculate Water Depth Difference
    update_progress(58, "Calculating depression ponding depth and capacity...")
    diff = np.where(valid_mask, filled - dem, 0.0)
    diff = np.where(diff > 0, diff, 0.0)

    # Save Water Depth Raster if requested
    if out_depth_raster_path:
        update_progress(62, f"Saving water depth raster: {os.path.basename(out_depth_raster_path)}")
        depth_profile = profile.copy()
        depth_profile.update(dtype=rasterio.float32, count=1, nodata=-9999.0)
        depth_out = np.where(diff >= min_depth_m, diff, -9999.0).astype(np.float32)
        os.makedirs(os.path.dirname(os.path.abspath(out_depth_raster_path)), exist_ok=True)
        with rasterio.open(out_depth_raster_path, 'w', **depth_profile) as dst:
            dst.write(depth_out, 1)

    # Label connected depression components
    update_progress(65, f"Detecting holding areas with depth >= {min_depth_m:.2f}m...")
    pond_mask = (diff >= min_depth_m).astype(np.int32)
    labeled_array, num_features = label(pond_mask)

    if num_features == 0:
        update_progress(100, "No depression holding areas detected matching criteria.")
        return {
            "num_basins": 0,
            "total_volume_m3": 0,
            "total_volume_ml": 0,
            "total_area_ha": 0,
            "max_depth_m": 0,
            "out_vector_path": None,
            "out_depth_raster_path": out_depth_raster_path,
            "out_kml_path": None
        }

    update_progress(70, f"Computing volumetric statistics for {num_features:,} candidate basins...")
    labels = np.arange(1, num_features + 1)
    counts = ndi_sum(np.ones_like(labeled_array), labeled_array, labels)
    max_depths = maximum(diff, labeled_array, labels)
    mean_depths = mean(diff, labeled_array, labels)
    sum_depths = ndi_sum(diff, labeled_array, labels)
    spill_elevs = maximum(filled, labeled_array, labels)

    # Filter by user thresholds
    min_cell_count = max(1, int(np.ceil(min_area_m2 / cell_area_m2)))
    keep_indices = []
    for idx, i in enumerate(labels):
        area = counts[idx] * cell_area_m2
        vol = sum_depths[idx] * cell_area_m2
        if counts[idx] >= min_cell_count and area >= min_area_m2 and vol >= min_volume_m3:
            keep_indices.append(i)

    keep_set = set(keep_indices)
    update_progress(78, f"Filtered to {len(keep_set):,} significant water holding areas (>= {min_area_m2:.0f} m², >= {min_volume_m3:.0f} m³)...")

    # Fast 1-pass polygonization
    labeled_filtered = np.where(np.isin(labeled_array, list(keep_set)), labeled_array, 0).astype(np.int32)
    update_progress(82, "Vectorizing water holding basin perimeters...")
    geom_by_id = {}
    for geom, val in shapes(labeled_filtered, mask=(labeled_filtered > 0), transform=transform):
        val = int(val)
        s = shape(geom)
        if val not in geom_by_id:
            geom_by_id[val] = []
        geom_by_id[val].append(s)

    # Build basin feature records
    features = []
    total_vol_m3 = 0.0
    total_area_m2 = 0.0
    global_max_depth = 0.0

    for basin_id, poly_list in geom_by_id.items():
        idx = basin_id - 1
        b_area_m2 = counts[idx] * cell_area_m2
        b_vol_m3 = sum_depths[idx] * cell_area_m2
        b_max_depth = float(max_depths[idx])
        b_mean_depth = float(mean_depths[idx])
        b_spill_elev = float(spill_elevs[idx])
        b_min_elev = b_spill_elev - b_max_depth
        b_area_ha = b_area_m2 / 10000.0
        b_vol_ml = b_vol_m3 / 1000.0
        fill_rain_mm = (b_vol_m3 / b_area_m2) * 1000.0 if b_area_m2 > 0 else 0.0

        if len(poly_list) == 1:
            poly = poly_list[0]
        else:
            poly = MultiPolygon(poly_list).buffer(0)

        total_vol_m3 += b_vol_m3
        total_area_m2 += b_area_m2
        if b_max_depth > global_max_depth:
            global_max_depth = b_max_depth

        features.append({
            "geometry": poly,
            "properties": {
                "Basin_ID": int(basin_id),
                "MaxDepth_m": round(b_max_depth, 2),
                "MeanDepth_m": round(b_mean_depth, 2),
                "Volume_m3": round(b_vol_m3, 1),
                "Volume_ML": round(b_vol_ml, 3),
                "Area_m2": round(b_area_m2, 1),
                "Area_Ha": round(b_area_ha, 3),
                "SpillElev_m": round(b_spill_elev, 1),
                "MinElev_m": round(b_min_elev, 1),
                "FillRain_mm": round(fill_rain_mm, 1)
            }
        })

    # Sort descending by volume
    features.sort(key=lambda x: x["properties"]["Volume_m3"], reverse=True)

    # Re-index Basin_ID 1 to N
    for new_id, feat in enumerate(features, 1):
        feat["properties"]["Basin_ID"] = new_id

    update_progress(88, f"Total basins: {len(features):,}, Total Volume: {total_vol_m3:,.0f} m³ ({total_vol_m3/1000:,.1f} ML), Total Area: {total_area_m2/10000:,.1f} ha")

    # Write Vector File (GeoPackage or Shapefile)
    if out_vector_path:
        update_progress(92, f"Writing vector layer: {os.path.basename(out_vector_path)}")
        os.makedirs(os.path.dirname(os.path.abspath(out_vector_path)), exist_ok=True)
        from osgeo import ogr, osr

        driver_name = "GPKG" if out_vector_path.lower().endswith(".gpkg") else "ESRI Shapefile"
        drv = ogr.GetDriverByName(driver_name)
        if os.path.exists(out_vector_path):
            drv.DeleteDataSource(out_vector_path)

        ds = drv.CreateDataSource(out_vector_path)
        srs = osr.SpatialReference()
        if crs:
            srs.SetFromUserInput(crs.to_string())

        layer_name = os.path.splitext(os.path.basename(out_vector_path))[0]
        layer = ds.CreateLayer(layer_name, srs, ogr.wkbMultiPolygon)

        # Create fields
        field_defs = [
            ("Basin_ID", ogr.OFTInteger),
            ("MaxDepth_m", ogr.OFTReal),
            ("MeanDepth_m", ogr.OFTReal),
            ("Volume_m3", ogr.OFTReal),
            ("Volume_ML", ogr.OFTReal),
            ("Area_m2", ogr.OFTReal),
            ("Area_Ha", ogr.OFTReal),
            ("SpillElev_m", ogr.OFTReal),
            ("MinElev_m", ogr.OFTReal),
            ("FillRain_mm", ogr.OFTReal)
        ]
        for fld_name, fld_type in field_defs:
            fld = ogr.FieldDefn(fld_name, fld_type)
            layer.CreateField(fld)

        layer_defn = layer.GetLayerDefn()
        for feat in features:
            ogr_feat = ogr.Feature(layer_defn)
            for k, v in feat["properties"].items():
                ogr_feat.SetField(k, v)
            ogr_geom = ogr.CreateGeometryFromWkt(feat["geometry"].wkt)
            ogr_geom = ogr.ForceToMultiPolygon(ogr_geom)
            ogr_feat.SetGeometry(ogr_geom)
            layer.CreateFeature(ogr_feat)

        ds = None  # Flush to disk

    # Write Styled KML if requested
    if out_kml_path:
        update_progress(96, f"Generating styled KML: {os.path.basename(out_kml_path)}")
        os.makedirs(os.path.dirname(os.path.abspath(out_kml_path)), exist_ok=True)
        write_styled_kml(features, out_kml_path, dem_name=os.path.basename(dem_path))

    update_progress(100, f"Analysis complete! Extracted {len(features):,} water holding areas.")

    return {
        "num_basins": len(features),
        "total_volume_m3": round(total_vol_m3, 1),
        "total_volume_ml": round(total_vol_m3 / 1000.0, 2),
        "total_area_ha": round(total_area_m2 / 10000.0, 2),
        "max_depth_m": round(global_max_depth, 2),
        "features": features,
        "out_vector_path": out_vector_path,
        "out_depth_raster_path": out_depth_raster_path,
        "out_kml_path": out_kml_path
    }

def write_styled_kml(features, kml_path, dem_name="DEM"):
    """
    Writes KML file with extended data tables and graduated cyan-to-navy water styling.
    """
    def get_color(depth):
        if depth >= 5.0:
            return "d93b1e1b"  # Deep navy blue (AABBGGRR)
        elif depth >= 2.5:
            return "c8d84e1d"  # Dark royal blue
        elif depth >= 1.0:
            return "b3c78402"  # Medium blue
        else:
            return "99f9e867"  # Cyan/light blue

    total_vol = sum(f["properties"]["Volume_m3"] for f in features)
    total_area_ha = sum(f["properties"]["Area_Ha"] for f in features)

    kml = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<kml xmlns="http://www.opengis.net/kml/2.2">',
        '<Document>',
        f'  <name>Post-Rain Water Holding Areas - {dem_name}</name>',
        f'  <description><![CDATA[',
        f'    <h3>HydroCatch: Water Holding Capacity Analysis</h3>',
        f'    <p><b>Total Water Holding Basins:</b> {len(features):,}</p>',
        f'    <p><b>Total Storage Capacity:</b> {total_vol:,.0f} m³ ({total_vol/1000:,.1f} ML)</p>',
        f'    <p><b>Total Surface Area:</b> {total_area_ha:,.1f} ha</p>',
        f'    <hr><p><i>Generated by HydroCatch QGIS Tool</i></p>',
        f'  ]]></description>',
        '  <Style id="shallow"><LineStyle><color>ff38bdf8</color><width>1.5</width></LineStyle><PolyStyle><color>99f9e867</color><fill>1</fill><outline>1</outline></PolyStyle></Style>',
        '  <Style id="moderate"><LineStyle><color>ff0284c7</color><width>1.5</width></LineStyle><PolyStyle><color>b3c78402</color><fill>1</fill><outline>1</outline></PolyStyle></Style>',
        '  <Style id="deep"><LineStyle><color>ff1d4ed8</color><width>1.8</width></LineStyle><PolyStyle><color>c8d84e1d</color><fill>1</fill><outline>1</outline></PolyStyle></Style>',
        '  <Style id="very_deep"><LineStyle><color>ff1e1b4b</color><width>2.0</width></LineStyle><PolyStyle><color>d93b1e1b</color><fill>1</fill><outline>1</outline></PolyStyle></Style>',
        '  <Folder>',
        f'    <name>Water Holding Basins ({len(features):,})</name>'
    ]

    for feat in features:
        p = feat["properties"]
        geom = feat["geometry"]
        d = p["MaxDepth_m"]
        style_id = "very_deep" if d >= 5.0 else ("deep" if d >= 2.5 else ("moderate" if d >= 1.0 else "shallow"))

        desc = f"""<![CDATA[
          <div style="font-family:Arial, sans-serif; font-size:13px; line-height:1.5;">
            <h4 style="margin:0 0 8px 0; color:#0284c7;">Basin #{p['Basin_ID']}</h4>
            <table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse; width:100%;">
              <tr style="background:#f1f5f9;"><td><b>Water Volume</b></td><td>{p['Volume_m3']:,.1f} m³ ({p['Volume_ML']:.2f} ML)</td></tr>
              <tr><td><b>Max Ponding Depth</b></td><td>{p['MaxDepth_m']:.2f} m</td></tr>
              <tr style="background:#f1f5f9;"><td><b>Mean Depth</b></td><td>{p['MeanDepth_m']:.2f} m</td></tr>
              <tr><td><b>Water Surface Area</b></td><td>{p['Area_Ha']:.2f} ha ({p['Area_m2']:,.0f} m²)</td></tr>
              <tr style="background:#f1f5f9;"><td><b>Spill Elevation</b></td><td>{p['SpillElev_m']:.1f} m</td></tr>
              <tr><td><b>Lowest Point</b></td><td>{p['MinElev_m']:.1f} m</td></tr>
              <tr style="background:#f1f5f9;"><td><b>Rain to Fill</b></td><td>{p['FillRain_mm']:.1f} mm</td></tr>
            </table>
          </div>
        ]]>"""

        kml.append('    <Placemark>')
        kml.append(f'      <name>Basin #{p["Basin_ID"]} ({p["Volume_m3"]:,.0f} m³)</name>')
        kml.append(f'      <styleUrl>#{style_id}</styleUrl>')
        kml.append(f'      <description>{desc}</description>')

        # Geometry XML
        if geom.geom_type == 'Polygon':
            kml.append(polygon_to_kml(geom))
        elif geom.geom_type == 'MultiPolygon':
            kml.append('      <MultiGeometry>')
            for sub_poly in geom.geoms:
                kml.append(polygon_to_kml(sub_poly))
            kml.append('      </MultiGeometry>')

        kml.append('    </Placemark>')

    kml.append('  </Folder>')
    kml.append('</Document>')
    kml.append('</kml>')

    with open(kml_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(kml))

def polygon_to_kml(poly):
    lines = ['      <Polygon><tessellate>1</tessellate>']
    lines.append('        <outerBoundaryIs><LinearRing><coordinates>')
    coords_str = ' '.join(f'{x:.6f},{y:.6f},0' for x, y in poly.exterior.coords)
    lines.append(f'          {coords_str}')
    lines.append('        </coordinates></LinearRing></outerBoundaryIs>')
    for interior in poly.interiors:
        lines.append('        <innerBoundaryIs><LinearRing><coordinates>')
        coords_str = ' '.join(f'{x:.6f},{y:.6f},0' for x, y in interior.coords)
        lines.append(f'          {coords_str}')
        lines.append('        </coordinates></LinearRing></innerBoundaryIs>')
    lines.append('      </Polygon>')
    return '\n'.join(lines)
