/* ==========================================================================
   map.js - Leaflet map, basemaps, overlays, place labels and selection
   ========================================================================== */

const PropertyMap = (function () {
    'use strict';

    const U = () => PropertyConfig.URLS;

    let map = null;
    const baseLayers = {};
    let currentBase = 'imagery';
    const overlays = {};
    let selectionLayer = null;
    let drawHandler = null;

    const NB_CENTER = [46.7, -66.2];
    const NB_BOUNDS = [[44.0, -69.5], [48.5, -62.0]];

    // ---- Raster colour ramps (ArcGIS rendering rules) ----

    function ramp(from, to) {
        return { type: 'algorithmic', algorithm: 'esriHSVAlgorithm', fromColor: from, toColor: to };
    }

    function colormap(colorRamp, stretch) {
        return {
            rasterFunction: 'Colormap',
            rasterFunctionArguments: {
                ColorRamp: colorRamp,
                Raster: {
                    rasterFunction: 'Stretch',
                    rasterFunctionArguments: Object.assign({ StretchType: 5, DRA: true, UseGamma: false }, stretch || {}),
                    outputPixelType: 'U8',
                    variableName: 'Raster'
                }
            }
        };
    }

    // One flat colour wherever the raster has data (flood extents)
    function solid(rgb) {
        const c = rgb.concat(255);
        return colormap(ramp(c, c));
    }

    const RULES = {
        hillshade: colormap(ramp([0, 0, 0, 255], [255, 255, 255, 255])),
        slope: colormap({ type: 'multipart', colorRamps: [
            ramp([216, 242, 182, 255], [102, 189, 99, 255]),
            ramp([102, 189, 99, 255], [255, 255, 178, 255]),
            ramp([255, 255, 178, 255], [254, 178, 76, 255]),
            ramp([254, 178, 76, 255], [240, 59, 32, 255]),
            ramp([240, 59, 32, 255], [128, 0, 128, 255])
        ] }, { Min: [0], Max: [90], DRA: false })
    };

    // ---- Init ----

    function init() {
        map = L.map('map', {
            center: NB_CENTER,
            zoom: 7,
            minZoom: 5,
            maxZoom: 19,
            zoomControl: false
        });
        map.fitBounds(NB_BOUNDS);

        map.createPane('nbBoundaryPane').style.zIndex = 405;
        map.createPane('selectionPane').style.zIndex = 450;
        map.createPane('cityLabelsPane').style.zIndex = 650;

        baseLayers.street = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
            maxZoom: 19, maxNativeZoom: 19, crossOrigin: true
        });
        baseLayers.imagery = L.tileLayer(
            'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
            attribution: '&copy; Esri', maxZoom: 19, maxNativeZoom: 18, crossOrigin: true
        });
        baseLayers.imagery.addTo(map);

        fetchNBBoundary();
        addCityLabels();
        buildOverlays();

        selectionLayer = L.geoJSON(null, {
            pane: 'selectionPane',
            style: { color: '#fbbf24', weight: 3, fillColor: '#fbbf24', fillOpacity: 0.12 },
            interactive: false
        }).addTo(map);

        return map;
    }

    // ---- Overlays ----

    function buildOverlays() {
        const u = U();

        overlays.parcels = L.esri.dynamicMapLayer({ url: u.PAN_SERVICE, layers: [0], opacity: 0.85, minZoom: 12 });
        overlays.pid = L.esri.dynamicMapLayer({ url: u.PID_SERVICE, layers: [0, 1], opacity: 0.9, minZoom: 14 });
        overlays.addresses = L.esri.dynamicMapLayer({ url: u.ADDRESS_SERVICE, layers: [0], opacity: 1, minZoom: 16 });

        overlays.wetland = L.esri.featureLayer({
            url: u.WETLAND_LAYER, minZoom: 12, simplifyFactor: 0.35, precision: 6, interactive: false,
            style: () => ({ color: '#2dd4bf', weight: 1, fillColor: '#14b8a6', fillOpacity: 0.3 })
        });
        overlays.psw = L.esri.featureLayer({
            url: u.PSW_LAYER, minZoom: 11, simplifyFactor: 0.35, precision: 6, interactive: false,
            style: () => ({ color: '#a3e635', weight: 2, fillColor: '#84cc16', fillOpacity: 0.15, dashArray: '4 3' })
        });
        overlays.wetbuffer = L.esri.dynamicMapLayer({ url: u.WETLAND_SERVICE, layers: [0], opacity: 0.9, minZoom: 13 });

        PropertyConfig.FLOOD.forEach(s => {
            overlays[s.key] = L.esri.imageMapLayer({ url: s.url, opacity: 0.55, renderingRule: solid(s.color) });
        });
        overlays.oldflood = L.esri.dynamicMapLayer({ url: u.FLOOD_SERVICE, layers: [2], opacity: 0.6 });

        overlays.shaded = L.esri.imageMapLayer({ url: u.SHADED, opacity: 1 });
        overlays.hillshade = L.esri.imageMapLayer({ url: u.HILLSHADE, opacity: 1, renderingRule: RULES.hillshade });
        overlays.slope = L.esri.imageMapLayer({ url: u.SLOPE, opacity: 0.85, renderingRule: RULES.slope });
    }

    function toggleOverlay(key, visible) {
        const layer = overlays[key];
        if (!layer) return;
        if (visible) layer.addTo(map); else map.removeLayer(layer);
        bringSelectionToFront();
    }

    function isOverlayOn(key) {
        return !!overlays[key] && map.hasLayer(overlays[key]);
    }

    // ---- NB outline ----

    async function fetchNBBoundary() {
        try {
            const geojson = await (await fetch(U().NB_OUTLINE)).json();
            L.geoJSON(geojson, {
                pane: 'nbBoundaryPane',
                style: { color: '#0b0f19', weight: 3, fill: false, opacity: 0.8 },
                interactive: false
            }).addTo(map);
        } catch (err) {
            console.warn('NB boundary fetch failed:', err);
        }
    }

    // ---- City / town labels (same list as the other nbapps.ca maps) ----

    const CITY_DATA = [
        ['Moncton', 46.0878, -64.7782, 79000], ['Saint John', 45.2733, -66.0633, 69000],
        ['Fredericton', 45.9636, -66.6431, 63000], ['Dieppe', 46.0842, -64.6877, 28500],
        ['Riverview', 46.0617, -64.8052, 20500], ['Miramichi', 47.0281, -65.5019, 17500],
        ['Quispamsis', 45.4319, -65.9469, 19500], ['Edmundston', 47.3730, -68.3251, 16000],
        ['Rothesay', 45.3830, -65.9965, 12000], ['Bathurst', 47.6186, -65.6517, 12000],
        ['Oromocto', 45.8491, -66.4828, 9500], ['Shediac', 46.2197, -64.5403, 7000],
        ['Campbellton', 48.0075, -66.6731, 6700], ['Sackville', 45.8960, -64.3688, 5500],
        ['Grand Bay-Westfield', 45.3629, -66.2306, 5200], ['Woodstock', 46.1527, -67.6016, 5200],
        ['Grand Falls', 47.0469, -67.7394, 5200], ['Memramcook', 46.0020, -64.5480, 5000],
        ['Tracadie', 47.5081, -64.9117, 4800], ['St. Stephen', 45.1942, -67.2756, 4500],
        ['Hampton', 45.5322, -65.8332, 4400], ['Sussex', 45.7221, -65.5060, 4300],
        ['Caraquet', 47.7943, -64.9386, 4200], ['Dalhousie', 48.0658, -66.3737, 2900],
        ['Shippagan', 47.7400, -64.7078, 2700], ['Bouctouche', 46.4711, -64.7400, 2400],
        ['Minto', 46.1480, -66.0840, 2400], ['Cap-Pelé', 46.2260, -64.2750, 2400],
        ['Saint-Quentin', 47.5120, -67.3920, 2100], ['St. Andrews', 45.0730, -67.0530, 2100],
        ['Perth-Andover', 46.7372, -67.7089, 1600], ['Florenceville-Bristol', 46.4448, -67.6170, 1600],
        ['Neguac', 47.2420, -65.0580, 1500], ['St. George', 45.1290, -66.8270, 1500],
        ['Petit-Rocher', 47.7900, -65.7130, 1400], ['Bas-Caraquet', 47.7860, -64.9730, 1400],
        ['Richibucto', 46.6770, -64.8710, 1300], ['Saint-Léonard', 47.1640, -67.9250, 1300],
        ['Hillsborough', 45.9190, -64.7630, 1300], ['Rogersville', 46.7370, -65.4380, 1200],
        ['Chipman', 46.1680, -65.8820, 1200], ['McAdam', 45.5940, -67.3250, 1100],
        ['Plaster Rock', 46.9108, -67.3949, 1100], ['Nackawic', 45.9960, -67.2510, 950],
        ['Hartland', 46.2990, -67.5150, 950], ['Kedgwick', 47.6450, -67.3430, 950],
        ['Blacks Harbour', 45.0520, -66.7880, 900], ['Rexton', 46.6490, -64.8750, 830],
        ['Doaktown', 46.5550, -66.1180, 800]
    ];

    function getCityZoomThreshold(pop) {
        if (pop >= 50000) return 6;
        if (pop >= 15000) return 7;
        if (pop >= 5000) return 8;
        if (pop >= 2000) return 9;
        return 10;
    }

    const cityMarkers = [];

    function addCityLabels() {
        CITY_DATA.forEach(([name, lat, lng, pop]) => {
            const marker = L.marker([lat, lng], {
                icon: L.divIcon({ className: 'city-marker-icon', iconSize: [0, 0] }),
                pane: 'cityLabelsPane',
                interactive: false,
                keyboard: false
            });
            marker.bindTooltip(`<span class="city-label">${name}</span>`,
                { permanent: true, direction: 'top', className: 'city-label-tooltip', offset: [0, 2] });
            marker._cityPop = pop;
            marker._cityThreshold = getCityZoomThreshold(pop);
            cityMarkers.push(marker);
        });
        map.on('moveend', updateCityVisibility);
        updateCityVisibility();
    }

    function updateCityVisibility() {
        const zoom = map.getZoom();
        // Hide town names once parcels are on screen; they get in the way
        const visible = cityMarkers.filter(m => {
            if (zoom >= m._cityThreshold && zoom < 14) return true;
            if (map.hasLayer(m)) map.removeLayer(m);
            return false;
        });
        visible.sort((a, b) => b._cityPop - a._cityPop);
        const placed = [];
        visible.forEach(m => {
            const pt = map.latLngToContainerPoint(m.getLatLng());
            if (placed.some(o => pt.distanceTo(o) < 80)) {
                if (map.hasLayer(m)) map.removeLayer(m);
            } else {
                if (!map.hasLayer(m)) m.addTo(map);
                placed.push(pt);
            }
        });
    }

    // ---- Selection ----

    function showSelection(geojson, fit = true) {
        selectionLayer.clearLayers();
        selectionLayer.addData(geojson);
        bringSelectionToFront();
        if (fit) {
            const b = selectionLayer.getBounds();
            if (b.isValid()) map.flyToBounds(b.pad(0.15), { duration: 0.6, maxZoom: 17, paddingBottomRight: panelPadding() });
        }
    }

    // Leave room on the right for the report panel on wide screens
    function panelPadding() {
        return window.innerWidth > 900 ? [400, 0] : [0, 0];
    }

    function bringSelectionToFront() {
        if (selectionLayer) selectionLayer.bringToFront();
    }

    function clearSelection() {
        if (selectionLayer) selectionLayer.clearLayers();
        if (spotMarker) { map.removeLayer(spotMarker); spotMarker = null; }
    }

    // The spot used for elevation and flood depth
    let spotMarker = null;
    function showSpot(lngLat) {
        if (spotMarker) map.removeLayer(spotMarker);
        spotMarker = L.circleMarker([lngLat[1], lngLat[0]], {
            pane: 'selectionPane', radius: 6, color: '#fff', weight: 2,
            fillColor: '#7c3aed', fillOpacity: 1, interactive: false
        }).addTo(map);
    }

    function flyToPoint(lngLat, zoom) {
        map.flyTo([lngLat[1], lngLat[0]], zoom || 17, { duration: 0.6 });
    }

    // ---- Drawing (leaflet-draw handler, no toolbar) ----

    function startDrawing(onDone) {
        stopDrawing();
        drawHandler = new L.Draw.Polygon(map, {
            showArea: true,
            metric: ['ha', 'm'],
            allowIntersection: false,
            shapeOptions: { color: '#fbbf24', weight: 3, fillOpacity: 0.15 }
        });
        map.once(L.Draw.Event.CREATED, e => {
            drawHandler = null;
            onDone(e.layer.toGeoJSON());
        });
        drawHandler.enable();
    }

    function stopDrawing() {
        if (drawHandler) { drawHandler.disable(); drawHandler = null; }
        map.off(L.Draw.Event.CREATED);
    }

    function isDrawing() { return !!drawHandler; }

    // ---- Basic controls ----

    function switchBasemap(key) {
        if (!baseLayers[key] || key === currentBase) return;
        map.removeLayer(baseLayers[currentBase]);
        baseLayers[key].addTo(map);
        currentBase = key;
    }

    function resetView() { if (map) map.flyToBounds(NB_BOUNDS, { duration: 0.6 }); }
    function zoomIn() { if (map) map.zoomIn(); }
    function zoomOut() { if (map) map.zoomOut(); }

    return {
        init, toggleOverlay, isOverlayOn, switchBasemap, resetView, zoomIn, zoomOut,
        showSelection, clearSelection, showSpot, flyToPoint, startDrawing, stopDrawing, isDrawing,
        getMap: () => map
    };
})();
