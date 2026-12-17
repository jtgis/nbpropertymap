/* ==========================================================================
   analysis.js - Addresses, elevation, flood and wetland facts for a parcel
   ========================================================================== */

const PropertyAnalysis = (function () {
    'use strict';

    const C = PropertyConfig;

    // ---- Feature queries ----

    // Features of a layer that touch a GeoJSON geometry, as [{ attr, geom }]
    function queryFeatures(url, geometry, fields) {
        return new Promise((resolve, reject) => {
            L.esri.query({ url })
                .intersects(geometry)
                .fields(fields || ['*'])
                .returnGeometry(true)
                .limit(2000)
                .run((err, fc) => {
                    if (err) return reject(err);
                    resolve(((fc && fc.features) || [])
                        .filter(f => f.geometry)
                        .map(f => ({ attr: f.properties || {}, geom: f.geometry })));
                });
        });
    }

    // ---- Geometry helpers (turf 6.5) ----

    function toFeature(g) {
        if (!g) return null;
        return g.type === 'Feature' ? g : turf.feature(g);
    }

    function areaM2(g) { return g ? turf.area(g) : 0; }

    function safeIntersect(a, b) {
        try { return turf.intersect(toFeature(a), toFeature(b)); } catch (e) { return null; }
    }

    function safeDifference(a, b) {
        try { return turf.difference(toFeature(a), toFeature(b)); } catch (e) { return toFeature(a); }
    }

    function safeUnion(a, b) {
        if (!a) return toFeature(b);
        if (!b) return toFeature(a);
        try { return turf.union(toFeature(a), toFeature(b)) || toFeature(a); } catch (e) { return toFeature(a); }
    }

    function safeBuffer(g, metres) {
        try {
            const b = turf.buffer(toFeature(g), metres, { units: 'meters' });
            return b && b.geometry ? b : null;
        } catch (e) { return null; }
    }

    // Every outline of a (multi)polygon as LineStrings
    function outlines(geom) {
        const g = geom.type === 'Feature' ? geom.geometry : geom;
        const rings = g.type === 'Polygon' ? g.coordinates
            : g.type === 'MultiPolygon' ? [].concat(...g.coordinates) : [];
        return rings.filter(r => r.length > 1).map(r => turf.lineString(r));
    }

    function vertices(geom) {
        const pts = [];
        turf.coordEach(toFeature(geom), c => pts.push(c));
        return pts;
    }

    /**
     * Shortest distance in metres between two polygons, 0 if they touch.
     * For two separate polygons the closest pair of points always includes
     * a corner of one of them, so checking every corner of each against the
     * other's outline gives the exact minimum.
     */
    function polygonDistance(a, b) {
        if (safeIntersect(a, b)) return 0;
        const linesA = outlines(a), linesB = outlines(b);
        let best = Infinity;
        const check = (pts, lines) => {
            for (const p of pts) {
                const pt = turf.point(p);
                for (const ln of lines) {
                    const d = turf.pointToLineDistance(pt, ln, { units: 'meters' });
                    if (d < best) best = d;
                }
            }
        };
        check(vertices(a), linesB);
        check(vertices(b), linesA);
        return best;
    }

    // ---- Raster requests ----

    function toEsriPolygon(geom) {
        const g = geom.type === 'Feature' ? geom.geometry : geom;
        const rings = [];
        if (g.type === 'Polygon') g.coordinates.forEach(r => rings.push(r));
        else if (g.type === 'MultiPolygon') g.coordinates.forEach(p => p.forEach(r => rings.push(r)));
        return { rings, spatialReference: { wkid: 4326 } };
    }

    async function postForm(url, params) {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(params)
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json && json.error) throw new Error(json.error.message || 'Service error');
        return json;
    }

    /** Pixel value of a single-band image service at [lng, lat], or null for NoData. */
    async function pixelAt(imageUrl, lngLat) {
        const json = await postForm(imageUrl + '/identify', {
            f: 'json',
            geometryType: 'esriGeometryPoint',
            geometry: JSON.stringify({ x: lngLat[0], y: lngLat[1], spatialReference: { wkid: 4326 } }),
            returnGeometry: false,
            returnCatalogItems: false
        });
        const v = Number(json && json.value);
        return json && json.value !== 'NoData' && isFinite(v) ? v : null;
    }

    /**
     * Statistics of an image service inside a polygon: { count, min, max, mean }
     * plus the pixel size used. Large parcels are read at a coarser pixel so
     * the request stays near MAX_STAT_PIXELS. Only pixels with data count.
     */
    async function statsIn(imageUrl, geom, pixelSize) {
        const params = {
            f: 'json',
            geometryType: 'esriGeometryPolygon',
            geometry: JSON.stringify(toEsriPolygon(geom))
        };
        if (pixelSize > 1) {
            params.pixelSize = JSON.stringify({ x: pixelSize, y: pixelSize, spatialReference: { wkid: 2036 } });
        }
        const json = await postForm(imageUrl + '/computeStatisticsHistograms', params);
        const s = json && json.statistics && json.statistics[0];
        if (!s || !(s.count > 0)) return { count: 0, min: null, max: null, mean: null };
        return { count: Number(s.count), min: Number(s.min), max: Number(s.max), mean: Number(s.mean) };
    }

    // ---- Pieces of the report ----

    async function addresses(geom) {
        const feats = await queryFeatures(C.URLS.ADDRESS_LAYER, geom,
            ['OBJECTID', 'CIVIC_NUM', 'NUM_SUFFIX', 'STREET', 'ST_TYPE_E', 'ST_DIR_E', 'COMMUNITY',
             'COUNTY', 'PID', 'ADD_TYPE_E', 'STRUCT_E', 'STRU_NAME', 'ADDR_DESC']);
        const seen = new Set();
        return feats.map(f => {
            const a = f.attr;
            const street = [a.STREET, a.ST_TYPE_E, a.ST_DIR_E].filter(Boolean).join(' ');
            const num = a.CIVIC_NUM != null ? `${a.CIVIC_NUM}${a.NUM_SUFFIX || ''}` : '';
            return {
                line: [num, street].filter(Boolean).join(' '),
                community: a.COMMUNITY || '',
                county: a.COUNTY || '',
                pid: a.PID || '',
                type: [a.STRUCT_E, a.ADD_TYPE_E].filter(Boolean).join(', '),
                name: a.STRU_NAME || '',
                unit: a.ADDR_DESC || '',
                lngLat: f.geom.coordinates
            };
        }).filter(a => {
            const k = a.line + '|' + a.unit + '|' + a.community;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        }).sort((x, y) => x.line.localeCompare(y.line, 'en', { numeric: true }));
    }

    async function wetlands(parcel) {
        const search = safeBuffer(parcel, C.WETLAND_SEARCH_M) || parcel;
        const [wet, psw] = await Promise.all([
            queryFeatures(C.URLS.WETLAND_LAYER, search.geometry || search, ['OBJECTID', 'WC', 'WETLAND_CLASS', 'Hectares']),
            queryFeatures(C.URLS.PSW_LAYER, search.geometry || search, ['OBJECTID', 'WC', 'WETLAND_CLASS']).catch(() => [])
        ]);

        // Area of wetland inside the parcel, by class, counting overlaps once
        const byClass = {};
        let covered = null;
        let nearest = Infinity;
        let nearestClass = '';
        wet.forEach(f => {
            const d = polygonDistance(parcel, f.geom);
            if (d < nearest) { nearest = d; nearestClass = className(f.attr); }
            if (d > 0) return;
            let piece = safeIntersect(parcel, f.geom);
            if (!piece) return;
            if (covered) piece = safeDifference(piece, covered);
            if (!piece) return;
            const m2 = areaM2(piece);
            if (m2 <= 0) return;
            const cls = className(f.attr);
            byClass[cls] = (byClass[cls] || 0) + m2;
            covered = safeUnion(covered, piece);
        });

        let pswNearest = Infinity;
        psw.forEach(f => { pswNearest = Math.min(pswNearest, polygonDistance(parcel, f.geom)); });

        return {
            insideM2: covered ? areaM2(covered) : 0,
            byClass: Object.entries(byClass).map(([name, m2]) => ({ name, m2 })).sort((a, b) => b.m2 - a.m2),
            nearestM: isFinite(nearest) ? nearest : null,
            nearestClass,
            pswNearestM: isFinite(pswNearest) ? pswNearest : null,
            searchedM: C.WETLAND_SEARCH_M
        };
    }

    function className(attr) {
        return C.WETLAND_CLASSES[attr.WC] || attr.WETLAND_CLASS || 'Wetland';
    }

    async function oldFloodMaps(geom) {
        const feats = await queryFeatures(C.URLS.FLOOD_HAZARD_LAYER, geom, ['OBJECTID', 'DESCR']);
        const labels = {
            '1:20 year flood line': '1-in-20 year flood zone',
            '1:100 year flood line': '1-in-100 year flood zone',
            'flood envelope': 'Flood envelope',
            '1976 ice-jam flood zone': '1976 ice-jam flood (Perth-Andover)',
            '1987 ice-jam flood zone': '1987 ice-jam flood (Perth-Andover)'
        };
        return [...new Set(feats.map(f => labels[f.attr.DESCR] || f.attr.DESCR).filter(Boolean))];
    }

    // ---- Main entry ----

    /**
     * Facts for a parcel (or drawn area) and one spot in it.
     * geometry: GeoJSON Polygon/MultiPolygon or null for a spot alone.
     * lngLat:   [lng, lat] of the spot used for point elevation and depths.
     */
    async function summarize(geometry, lngLat, onStep) {
        const step = t => onStep && onStep(t);
        const out = { errors: [], notes: [] };
        const parcel = geometry ? toFeature(geometry) : null;

        out.areaM2 = parcel ? areaM2(parcel) : 0;
        // Pixel size for raster statistics: 1 m (native) up to a million pixels
        const px = out.areaM2 > C.MAX_STAT_PIXELS ? Math.ceil(Math.sqrt(out.areaM2 / C.MAX_STAT_PIXELS)) : 1;
        out.statPixel = px;

        const tasks = [];

        // Ground level at the spot
        step('Reading LiDAR elevation…');
        tasks.push(pixelAt(C.URLS.DEM, lngLat)
            .then(v => { out.groundAtPoint = v; })
            .catch(() => { out.groundAtPoint = null; out.errors.push('Elevation at the spot could not be read.'); }));

        // Flood water levels at the spot
        out.flood = C.FLOOD.map(s => ({ key: s.key, label: s.label, short: s.short, chance: s.chance }));
        C.FLOOD.forEach((s, i) => tasks.push(pixelAt(s.url, lngLat)
            .then(v => { out.flood[i].levelAtPoint = v; })
            .catch(() => { out.flood[i].failed = true; })));

        if (parcel) {
            tasks.push(statsIn(C.URLS.DEM, parcel, px)
                .then(s => { out.elevation = s; })
                .catch(() => { out.elevation = null; out.errors.push('Elevation across the parcel could not be read.'); }));

            // Flooded share: water-level rasters only have data where it floods
            const parcelPixels = out.areaM2 / (px * px);
            C.FLOOD.forEach((s, i) => tasks.push(statsIn(s.url, parcel, px)
                .then(st => {
                    const share = parcelPixels > 0 ? Math.min(1, st.count / parcelPixels) : 0;
                    out.flood[i].share = share;
                    out.flood[i].floodedM2 = share * out.areaM2;
                    out.flood[i].maxLevel = st.max;
                })
                .catch(() => { out.flood[i].failed = true; })));

            step('Looking up civic addresses…');
            tasks.push(addresses(parcel.geometry)
                .then(a => { out.addresses = a; })
                .catch(() => { out.addresses = null; out.errors.push('Civic addresses could not be loaded.'); }));

            step('Checking wetlands…');
            tasks.push(wetlands(parcel)
                .then(w => { out.wetlands = w; })
                .catch(() => { out.wetlands = null; out.errors.push('Wetlands could not be loaded.'); }));

            tasks.push(oldFloodMaps(parcel.geometry)
                .then(f => { out.oldFlood = f; })
                .catch(() => { out.oldFlood = null; }));
        }

        step('Checking flood maps…');
        await Promise.all(tasks);

        // Depth at the spot = flood water level - ground level
        out.flood.forEach(f => {
            if (f.failed) return;
            if (f.levelAtPoint == null) f.depthAtPoint = 0;
            else if (out.groundAtPoint != null) f.depthAtPoint = Math.max(0, f.levelAtPoint - out.groundAtPoint);
            else f.depthAtPoint = null;
        });
        if (out.flood.some(f => f.failed)) out.errors.push('Some flood maps did not answer; those rows are blank.');
        if (px > 1) out.notes.push(`This is a large parcel, so elevation and flooded area were read on a ${px} m grid instead of 1 m.`);

        return out;
    }

    return { summarize, polygonDistance };
})();
