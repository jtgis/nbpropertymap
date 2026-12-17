# nbpropertymap

Tap any New Brunswick property to see its assessment, civic address, LiDAR elevation, flood risk and nearby wetlands, on one interactive map.

**Live:** [property.nbapps.ca](https://property.nbapps.ca) · **Source:** [github.com/jtgis/nbpropertymap](https://github.com/jtgis/nbpropertymap) · Part of [nbapps.ca](https://nbapps.ca)

> **Disclaimer:** This is an unofficial community project. It is not a survey, an appraisal or a legal description. Flood and wetland maps are models and can miss or overstate what is on the ground, and property details come from Service New Brunswick and may be out of date.

---

## Features

- **Pick a property**: tap a parcel, or search by civic address, PAN or location.
- **Draw an area**: outline any area yourself, or tap where there is no parcel to get a report for that spot alone.
- **Assessment**: PAN, location, description, taxing authority, assessed value, tax levy and last sale.
- **Civic addresses**: every Address NB point on the parcel, with community, county and PID.
- **LiDAR elevation**: ground level at the spot you tapped, plus the lowest, highest and average ground level and the rise across the parcel.
- **Flood risk**: for the 1-in-20 and 1-in-100 year floods, today and in 2100 with climate change, the water depth at the spot and the share of the parcel that floods. Older local flood hazard zones are listed where they apply.
- **Wetlands**: mapped wetland on the property by class, distance to the nearest wetland and to the nearest provincially significant wetland, and a note when a wetland is within 30 m.
- **Layers**: assessment parcels, property boundaries (PID), civic addresses, the four flood maps, older flood maps, wetlands, provincially significant wetlands, the 30 m wetland buffer, shaded relief, hillshade and slope.
- **PDF export**: the map and the full report on letter-size pages.
- **Place names and basemaps**: the NB boundary, city and town labels, Esri World Imagery (default) or OpenStreetMap.

## Data sources

| Source | Provider | What it provides |
|--------|----------|------------------|
| [Property assessment map](https://geonb.snb.ca/arcgis/rest/services/GeoNB_SNB_Pan/MapServer) | Service New Brunswick (GeoNB) | Assessment parcels (PAN) and assessment data |
| [Digital property maps](https://geonb.snb.ca/arcgis/rest/services/GeoNB_SNB_Parcels/MapServer) | Service New Brunswick (GeoNB) | Property boundaries with PIDs |
| [Address NB civic addresses](https://geonb.snb.ca/arcgis/rest/services/GeoNB_DPS_Civic_Address/MapServer) | GNB Public Safety (GeoNB) | Civic address points |
| [LiDAR DEM](https://geonb.snb.ca/image/rest/services/Elevation/DEM_Raw_MNE_Brut/ImageServer) | GeoNB | 1 m bare-earth elevation, CGVD2013 |
| [GeoNB elevation products](https://geonb.snb.ca/image/rest/services/Elevation) | GeoNB | Shaded relief, hillshade and slope |
| [Flood hazard maps](https://geonb.snb.ca/image/rest/services/Flood) | GNB Environment and Local Government (GeoNB) | 1-in-20 and 1-in-100 year flood water levels, today and 2100 |
| [Flood risk areas](https://geonb.snb.ca/arcgis/rest/services/GeoNB_ENV_Flood/MapServer) | GNB Environment and Local Government (GeoNB) | Older local flood hazard zones and ice-jam zones |
| [Wetlands](https://geonb.snb.ca/arcgis/rest/services/GeoNB_ENV_Wetlands/MapServer) | GNB Environment and Local Government (GeoNB) | Mapped wetlands, provincially significant wetlands, 30 m buffer |
| [Canada Province Boundary](https://services6.arcgis.com/MgHatnn8VBHh0mIt/ArcGIS/rest/services/Canada_Province_Boundary/FeatureServer) | ArcGIS Online | New Brunswick boundary |
| [Esri World Imagery](https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer) | Esri | Satellite basemap |
| [OpenStreetMap](https://www.openstreetmap.org/) | OpenStreetMap contributors | Street basemap |

All data stays the property of its providers and is used under their terms.

## How it works

A static page on GitHub Pages with no server and no build step. When you pick a property, the browser asks each government service directly about that parcel and the spot you tapped:

1. **Assessment and addresses.** The parcel comes from the PAN layer; civic address points inside it come from Address NB.
2. **Elevation.** The DEM `identify` operation gives the ground level at the spot. `computeStatisticsHistograms` gives the lowest, highest and average level over the parcel.
3. **Flood depth at the spot.** Each provincial flood map is a 1 m raster of the flood *water level*, with data only where it floods. Depth = water level − ground level from the DEM, both from the same LiDAR. No water level, or water below the ground, reads as dry.
4. **Share of the parcel that floods.** The number of flood-map pixels with data inside the parcel, divided by the number of pixels the parcel covers. Parcels over 100 ha are read on a coarser grid (2 m, 3 m, ...) so each request stays near a million pixels.
5. **Which flood is which.** The service names are `HighRisk` and `LowRisk`, for `2010` and `2100`. `HighRisk` is the 1-in-20 year flood (5% chance in any year) and `LowRisk` the 1-in-100 year flood (1%): GeoNB's depth raster for `HighRisk_2100` is described as "1:20 year return period, 5% AEP", and at a spot checked in downtown Fredericton the `LowRisk` level (9.80 m) is above the `HighRisk` level (9.00 m). `2010` is present-day climate and `2100` includes climate change, as in the province's flood hazard map fact sheet.
6. **Wetlands.** Wetlands within 500 m are clipped to the parcel with Turf (overlaps counted once). The distance to each one is the shortest distance between the two outlines, checked from every corner of each.

Built with:

- **[Leaflet 1.9.4](https://leafletjs.com/)** and **[Leaflet.draw 1.0.4](https://github.com/Leaflet/Leaflet.draw)**: the map and area drawing.
- **[Esri Leaflet 3.0](https://esri.github.io/esri-leaflet/)**: ArcGIS queries and layers.
- **[Turf 6.5](https://turfjs.org/)**: clipping, areas and distances.
- **[jsPDF 2.5](https://github.com/parallax/jsPDF)** and **[html2canvas 1.4](https://html2canvas.hertzen.com/)**: PDF export.
- **Vanilla JavaScript**: each file is a plain script that exposes one global (`PropertyMap`, `PropertyAnalysis`, ...), so the page also works when opened straight from disk.

## Project structure

```
├── index.html          # page markup
├── favicon.svg         # tab icon (matches the nbapps.ca logo)
├── CNAME               # custom domain: property.nbapps.ca
├── css/style.css       # the whole theme (shared nbapps.ca look)
└── js/
    ├── config.js       # service addresses, flood scenarios, units
    ├── utils.js        # shared helpers
    ├── analysis.js     # addresses, elevation, flood and wetland facts
    ├── map.js          # Leaflet map, overlays, place labels, drawing
    ├── search.js       # address, PAN and location search
    ├── report.js       # report panel and PDF export
    └── app.js          # start-up and UI wiring
```

## Running locally

Open `index.html` in a current browser, or serve the folder:

```bash
python3 -m http.server 8000    # then open http://localhost:8000
```

All data is fetched from public APIs at runtime, so you need an internet connection. Works in current Chrome, Firefox, Edge and Safari.

The flood service names end in `_2025`, the year of the last update. If GeoNB publishes a newer set, change the four addresses in `FLOOD` in `js/config.js`.

## Acknowledgements

- **Government of New Brunswick**, for publishing its LiDAR, flood hazard maps, wetlands and civic addresses.
- **Service New Brunswick**, for the property parcel and assessment data on GeoNB.
- **[NB Fire Map](https://fire.nbapps.ca)**, **[nbfloodmap](https://flood.nbapps.ca)** and **[nbtimbermap](https://timber.nbapps.ca)**, for the interface design and the place-name data.
- **Leaflet, Esri, Turf and jsPDF**, for the open-source libraries.
- **OpenStreetMap contributors**, for the street map.

## License

[MIT](LICENSE). The data belongs to its providers and is subject to their terms.
