# CoreScope fork: terrain, imagery and map additions

Prepared from the deployed frontend and public client configuration on December 29, 2026. Fork: https://github.com/DarenCJones/CoreScope. This document describes the recovered deployment customizations and their integration into this fork.

## Provenance and integration

The fork retains Kpa-clawbot/CoreScope and its GPL-3.0-or-later license and attribution. The upstream default branch at capture was `e4add9b8cfd915a3dd17ce4b374d34127f777cfc`. The deployed image reports its source commit as `unknown`, so it cannot be reliably assigned an upstream revision.

Active custom files recovered from the running application:

- `public/ky-terrain-profile.js`: the two-point terrain control and profile interface.
- `public/ky-terrain-loader.js`: early registration of Live maps and loading of the terrain control.
- `public/map-tile-providers.js`: Kentucky reference overlays, ArcGIS image-overlay support and initial overlay preferences.
- `public/index.html`: terrain loader inclusion after the shared LOS scripts.
- Public map configuration: custom imagery registrations and Esri imagery defaults for both themes.

The deployed provider file predates several current upstream changes. Integration should port the Kentucky additions onto current upstream rather than replace the entire file: that preserves upstream attribution controls, layer-list sizing, cross-tab preference fixes, lazy basemap loading and ducting support.

## Imagery and reference layers

| Addition | Role and behavior | Source |
| --- | --- | --- |
| KyFromAbove - 3 Inch Imagery | Raster imagery overlay, available in either theme, configured maximum zoom 21; initial overlay enabled for a browser with no stored selection | Kentucky DGI `Ky_Imagery_Phase3_3IN_WGS84WM` MapServer |
| Esri World Imagery | Raster imagery basemap, available in either theme, configured maximum zoom 21; default base for both dark and light themes | Esri World Imagery MapServer |
| Kentucky Roads & Names | Transparent ArcGIS export image, drawing layers 10, 11 and 12 of Kentucky cartobase; minimum zoom 6 | Kentucky DGI / KYTC `Ky_Cartobase_WGS84WM` MapServer |
| Kentucky Counties & Names | Transparent ArcGIS export image with county outlines and server-generated county labels; minimum zoom 6 | Kentucky DGI `Ky_CountyLines_WGS84WM` MapServer |

Exact service URLs:

```text
https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Imagery_Phase3_3IN_WGS84WM/MapServer/tile/{z}/{y}/{x}
https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}
https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_Cartobase_WGS84WM/MapServer/export
https://kygisserver.ky.gov/arcgis/rest/services/WGS84WM_Services/Ky_CountyLines_WGS84WM/MapServer/export
```

The imagery attribution strings are `KyFromAbove / Kentucky DGI` and `Esri, Maxar, Earthstar Geographics, GIS User Community`. Roads credit Kentucky DGI / KYTC; counties credit Kentucky DGI.

The roads and county renderer requests transparent PNG32 images in EPSG:3857 for the visible map bounds. Requests occur on add and after map movement or resizing, with a 200 ms debounce. Images are requested only when the view intersects the Kentucky bounding box (36.4 to 39.2 degrees latitude, -89.7 to -81.8 longitude) and zoom is at least 6. Width and height are proportionally capped at 4096 pixels. The previous successful image remains visible while its replacement loads; a failed replacement is removed. The renderer maintains at most a displayed image and a pending replacement per layer and removes event handlers and images on layer removal.

County symbology uses a transparent polygon fill, yellow outlines, white bold Arial county names from `[NAME]`, and a dark label halo. Roads sit above ordinary raster overlays; counties sit one level above roads. Both remain below ordinary map features when assigned the shared overlay pane.

Initial overlays are `custom-kyfromabove`, `ky-roads` and `ky-counties`. A saved browser selection takes precedence, including a deliberately empty selection. Existing upstream map providers remain available according to upstream configuration.

“Include imagery” means preserving the provider registrations, service connections, labels and attribution in the fork. The underlying third-party imagery datasets remain hosted by their providers; they are not copied into the Git repository. Provider coverage, terms, availability and native resolution still apply. A configured zoom limit does not establish native image detail at that zoom.

## Terrain profile workflow

1. Open Map or Live and activate **Terrain**.
2. Select endpoint A, then endpoint B. Endpoint markers and a connecting line appear.
3. The tool requests elevation samples from the Kentucky bare-earth DEM service and renders a profile.
4. Change either antenna height in feet above ground level; the existing samples are reused to recalculate the profile and obstruction markers.
5. Touch or move across the profile to see the corresponding map position, distance in miles and elevation in feet.
6. Drag or resize the floating panel, close and reopen it from the line, or clear the measurement.

The Live control accounts for header and playback/timeline insets. The floating panel is constrained to the usable map area and responds to map resizing. It includes a collapsible explanation of the model and limitations. Red markers indicate a terrain obstruction; amber markers indicate incomplete first-Fresnel clearance. A **Show obstruction on map** action centers the relevant sample.

The loader captures Live map creation before the asynchronously loaded profile script runs. Maps are removed from the tracked set on unload. A WeakSet prevents duplicate controls on a map, and a generation counter prevents a cleared or superseded calculation from displaying stale results.

## Elevation source and sampling

```text
https://kyraster.ky.gov/arcgis/rest/services/ElevationServices/Ky_DEM_KYAPED_2FT_Phase2_ZMeters_WGS84WM/ImageServer/getSamples
```

The request sends a WGS84 polyline in longitude/latitude order, `geometryType=esriGeometryPolyline`, `f=json`, `returnFirstValueOnly=true`, and a sample count calculated as:

```text
sampleCount = min(500, max(10, ceil(distanceKm * 100)))
```

That targets roughly 10 m spacing on uncapped paths; long paths become coarser because of the 500-sample ceiling. Approximate displayed spacing is total path length divided by sample count minus one. Samples are sorted by `locationId`, converted to numbers, and rejected if fewer than three are returned or any elevation is non-finite, below -100 m or above 2000 m. Those elevation bounds suit the Kentucky tool and are not a global terrain validator.

The service name identifies a 2-foot DEM with elevation values in meters. The 2-foot designation does not imply 2-foot vertical accuracy or 2-foot spacing between the profile samples. Sampling coordinates are sent from the viewer's browser to the Kentucky service when the viewer requests a profile.

## Calculations and attribution

The customization supplies Kentucky elevation samples, interactive controls and display conversions. It calls the existing upstream `window.MeshLOS.analyze` and `renderProfileSvg` implementations. The underlying radio-path mathematics are inherited from CoreScope and should not be attributed as newly invented by this fork.

| Quantity | Calculation and units |
| --- | --- |
| Surface distance | Upstream haversine calculation on a sphere with radius 6371 km |
| A-to-B and B-to-A azimuth | Initial great-circle bearing, independently calculated in both directions, normalized to 0–360 degrees relative to true north |
| Default antenna heights | 20 ft AGL at each end, converted to 6.096 m |
| User antenna heights | Nonnegative finite feet values multiplied by 0.3048 to obtain meters |
| Frequency | 915 MHz, fixed in the deployed tool |
| Effective Earth radius | k = 4/3, the inherited model default |
| Earth bulge | For distance d along a total path D, `1000*d*(D-d)/(2*k*6371)` meters, with d and D in kilometers |
| First Fresnel radius | `17.32*sqrt(d*(D-d)/(D*(frequencyMHz/1000)))` meters, subject to upstream endpoint safeguards |
| Direct path | Linear interpolation between the endpoint terrain elevations plus their respective antenna heights |
| Normalized clearance | `(lineOfSightHeight - curvatureAdjustedTerrainHeight) / firstFresnelRadius` at interior samples |
| Worst sample | Interior sample with minimum normalized clearance |
| Verdict | Full clearance at >= 1; 60% clearance at >= 0.6; marginal at >= 0; terrain-blocked below 0 |
| Feet | Meters multiplied by 3.28084 |
| Miles | Kilometers multiplied by 0.621371 |

The plot uses the raw DEM terrain heights and subtracts the same curvature adjustment from the rendered sight line; the analysis still evaluates curvature-corrected clearance. Cursor positions correspond to the returned sample locations, and displayed heights are converted to feet.

The inherited engine also computes free-space path loss as `32.45 + 20*log10(distanceKm) + 20*log10(frequencyMHz)`. This is not a complete link budget and should not be described as a new calibrated coverage prediction.

Terrain clearance does not guarantee a working radio link. This bare-earth model does not account for trees, buildings, actual antenna patterns or gains, cable loss, receiver sensitivity, interference, diffraction loss, varying atmospheric refraction or measured packet-delivery probability. Sampling can miss narrow obstacles. Paths outside the service coverage may have no usable elevation data.

## Memory-bounded deployment profile

The Unraid configuration was adjusted separately during the memory investigation:

```json
{
  "runtime": { "maxMemoryMB": 1706 },
  "packetStore": {
    "maxMemoryMB": 256,
    "estimatedPacketBytes": 450,
    "retentionHours": 24,
    "hotStartupHours": 1
  }
}
```

Docker retains a 4 GiB hard memory limit. In the deployed version, the server applies a 1.5 multiplier to `runtime.maxMemoryMB`, logging a 2559 MiB Go runtime soft limit; the ingestor logs 1706 MiB. The same server multiplier is present in the fork base revision’s cmd/server/memlimit.go; the deployed commit itself is unknown. A Go soft limit and estimated packet-cache budget are not hard process-RSS guarantees; Docker supplies the hard cap.

The original seven-day history load repeatedly approached the container limit and the server was killed. Loading one day instead completed at 100% coverage during verification, using approximately 873 MiB total container memory with no new OOM kills. This was one observed workload and is not a long-term bound or benchmark for other installations. The cache window change does not itself delete the older SQLite history; disk retention is a separate setting. Analytics that rely on the in-memory packet store now use the shorter history window.

## Integration and validation

The terrain scripts, Kentucky overlays, initial layer preferences and example configuration are included in the source tree. Automatic cache versioning and current upstream map behavior are preserved. See [validation results](validation.md) for the tests performed.

### Compatibility changes in this fork

- The Kentucky reference layers and their first-visit defaults activate when the Kentucky imagery entry is configured. Copy `config.kentucky.example.json` to your private `config.json` to enable the complete profile. Existing saved layer choices remain authoritative.
- The terrain script calls the existing upstream bearing helper; the formulas are unchanged.
- External elevation JSON goes through `CSApi.externalJSON`, an HTTPS-only helper that omits credentials and the referrer. It works independently of a static deployment's API origin.
- The loader inherits the automatic asset version from its script URL instead of generating a timestamp for each load, and resolves the profile script relative to the loader URL.
- Elevation-service error messages are escaped before display.
- The deployed palette is retained in overridable CSS variables in `ky-terrain.css`.
- Current upstream provider behavior is preserved; unrelated differences in the older deployed file are not copied over.

### Run the Kentucky profile

Copy `config.kentucky.example.json` to a private `config.json`, set your MQTT connection locally, and build this fork using the upstream Dockerfile. Bind your config at `/app/config.json` and your existing data at `/app/data`. Apply `--memory=4g --memory-swap=4g` (or the matching Compose limits) for the hard cap. The upstream published image does not contain this fork's terrain scripts. See [deployment example](../../docker-compose.kentucky.yml).

The terrain frequency, endpoint-height defaults, source URL and palette should be exposed through the customizer in a future change. Their current deployed values are documented above.
