/* ==========================================================================
   app.js - Start-up and UI wiring
   ========================================================================== */

(function () {
    'use strict';

    let mode = 'parcel';     // 'parcel' (tap a parcel) or 'draw' (draw an area)
    let runId = 0;           // newer summaries cancel older ones

    document.addEventListener('DOMContentLoaded', () => {
        const map = PropertyMap.init();
        PropertyReport.init();
        PropertySearch.init({
            parcel: feature => summarizeParcel(feature, null),
            address: lngLat => pickAtPoint(lngLat, true)
        });

        setupSplashScreen();
        setupLeftControls();
        setupLayersPanel();
        setupBottomBar();
        setupModals();
        setupKeyboard();

        // Parcels on by default
        PropertyMap.toggleOverlay('parcels', true);

        map.on('click', e => {
            if (mode === 'parcel' && !PropertyMap.isDrawing()) identifyParcel(e.latlng);
        });

        document.getElementById('report-close').addEventListener('click', clearAll);
        setMode('parcel');
    });

    // ---- Splash ----

    function setupSplashScreen() {
        const splash = document.getElementById('splash-screen');
        if (!splash) return;
        const enterBtn = document.getElementById('splash-enter');
        enterBtn.focus();
        splash.addEventListener('keydown', e => trapFocus(e, splash));
        enterBtn.addEventListener('click', () => {
            splash.classList.add('hidden');
            setTimeout(() => splash.remove(), 500);
        });
    }

    // ---- Selecting an area ----

    function identifyParcel(latlng) {
        const map = PropertyMap.getMap();
        if (map.getZoom() < 12) {
            PropertyUtils.showToast('Zoom in closer to pick a property.');
            return;
        }
        pickAtPoint([latlng.lng, latlng.lat], false);
    }

    // Find the parcel under a point; the point becomes the marked spot.
    function pickAtPoint(lngLat, fly) {
        if (fly) PropertyMap.flyToPoint(lngLat, 17);
        L.esri.query({ url: PropertyConfig.URLS.PAN_LAYER })
            .intersects(L.latLng(lngLat[1], lngLat[0]))
            .fields(['*'])
            .returnGeometry(true)
            .limit(5)
            .run((err, fc) => {
                const feats = (!err && fc && fc.features) || [];
                if (err) PropertyUtils.showToast('The parcel service is not answering, so only this spot is shown.');
                if (!feats.length) { summarizeSpot(lngLat); return; }
                // If parcels overlap at this point, take the smallest one
                feats.sort((a, b) => turf.area(a) - turf.area(b));
                summarizeParcel(feats[0], lngLat);
            });
    }

    function summarizeParcel(feature, lngLat) {
        const p = feature.properties || {};
        const title = p.Pan ? `PAN ${p.Pan}` : 'Parcel';
        runSummary(feature.geometry, lngLat, title, p.Location || '', p);
    }

    function summarizeDrawn(feature) {
        runSummary(feature.geometry, null, 'Drawn area', '', null);
        // Stay in draw mode so another area can be drawn straight away
        if (mode === 'draw') PropertyMap.startDrawing(summarizeDrawn);
    }

    function summarizeSpot(lngLat) {
        runSummary(null, lngLat, 'Spot', `${lngLat[1].toFixed(5)}, ${lngLat[0].toFixed(5)} · no parcel here`, null);
    }

    async function runSummary(geometry, lngLat, title, subtitle, parcel) {
        if (geometry && geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') {
            PropertyUtils.showToast('That shape is not an area.');
            return;
        }
        // Without a tapped spot, use a point inside the area
        let spot = lngLat;
        if (!spot && geometry) {
            try { spot = turf.pointOnFeature(turf.feature(geometry)).geometry.coordinates; } catch (e) { spot = null; }
        }
        if (!spot) { PropertyUtils.showToast('That shape is not an area.'); return; }

        const id = ++runId;
        if (geometry) PropertyMap.showSelection(geometry, !lngLat);
        else PropertyMap.clearSelection();
        PropertyMap.showSpot(spot);
        togglePanel('layers-panel', false);
        PropertyReport.showLoading(title, subtitle, 'Starting…');
        try {
            const summary = await PropertyAnalysis.summarize(geometry, spot, step => {
                if (id === runId) PropertyReport.setStep(step);
            });
            if (id !== runId) return;
            PropertyReport.render(title, subtitle, parcel, summary);
        } catch (err) {
            console.error(err);
            if (id === runId) PropertyReport.showError('The report could not be made. One of the government services may be down; please try again shortly.');
        }
    }

    function clearAll() {
        runId++;
        PropertyMap.clearSelection();
        PropertyReport.close();
        PropertySearch.clear();
    }

    // ---- Mode (parcel / draw) ----

    function setMode(next) {
        mode = next;
        document.getElementById('bb-parcel').classList.toggle('active', mode === 'parcel');
        document.getElementById('bb-draw').classList.toggle('active', mode === 'draw');
        document.getElementById('bb-hint').textContent = mode === 'parcel'
            ? 'Tap a property or search an address'
            : 'Tap to add points, tap the first point to finish';
        document.getElementById('map').classList.toggle('drawing', mode === 'draw');
        if (mode === 'draw') PropertyMap.startDrawing(summarizeDrawn);
        else PropertyMap.stopDrawing();
    }

    // ---- Left controls ----

    function setupLeftControls() {
        document.getElementById('btn-reset').addEventListener('click', () => PropertyMap.resetView());
        document.getElementById('btn-zoom-in').addEventListener('click', () => PropertyMap.zoomIn());
        document.getElementById('btn-zoom-out').addEventListener('click', () => PropertyMap.zoomOut());
        document.getElementById('btn-layers').addEventListener('click', () => togglePanel('layers-panel'));
        document.getElementById('btn-locate').addEventListener('click', () => {
            if (!('geolocation' in navigator)) return;
            navigator.geolocation.getCurrentPosition(
                pos => PropertyMap.getMap().flyTo([pos.coords.latitude, pos.coords.longitude], 15, { duration: 0.8 }),
                () => PropertyUtils.showToast('Location not available', 3000)
            );
        });
    }

    // ---- Layers panel ----

    function setupLayersPanel() {
        document.getElementById('layers-close').addEventListener('click', () => togglePanel('layers-panel', false));
        setupCollapsible('toggle-basemap', 'basemap-section');
        setupCollapsible('toggle-property', 'property-section');
        setupCollapsible('toggle-flood', 'flood-section');
        setupCollapsible('toggle-wetland', 'wetland-section');
        setupCollapsible('toggle-lidar', 'lidar-section');

        document.querySelectorAll('input[name="basemap"]').forEach(r =>
            r.addEventListener('change', () => PropertyMap.switchBasemap(r.value)));
        document.querySelectorAll('[data-layer]').forEach(chk =>
            chk.addEventListener('change', () => PropertyMap.toggleOverlay(chk.dataset.layer, chk.checked)));
    }

    function togglePanel(panelId, open) {
        const panel = document.getElementById(panelId);
        if (typeof open === 'boolean') panel.classList.toggle('hidden', !open);
        else panel.classList.toggle('hidden');
    }

    function setupCollapsible(headerId, sectionId) {
        const header = document.getElementById(headerId);
        const section = document.getElementById(sectionId);
        if (!header || !section) return;
        header.addEventListener('click', () => {
            header.classList.toggle('collapsed');
            section.classList.toggle('collapsed-content');
        });
    }

    // ---- Bottom bar ----

    function setupBottomBar() {
        document.getElementById('bb-parcel').addEventListener('click', () => setMode('parcel'));
        document.getElementById('bb-draw').addEventListener('click', () => setMode(mode === 'draw' ? 'parcel' : 'draw'));
        document.getElementById('bb-clear').addEventListener('click', clearAll);
        document.getElementById('bb-help').addEventListener('click', () => openModal('help-modal'));
    }

    // ---- Modals ----

    let lastFocus = null;

    function openModal(id) {
        lastFocus = document.activeElement;
        const m = document.getElementById(id);
        m.classList.remove('hidden');
        const btn = m.querySelector('.modal-close');
        if (btn) btn.focus();
    }

    function closeModal(id) {
        document.getElementById(id).classList.add('hidden');
        if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    function setupModals() {
        document.querySelectorAll('.modal-close').forEach(b =>
            b.addEventListener('click', () => closeModal(b.dataset.close)));
        document.querySelectorAll('.modal-overlay').forEach(o => {
            o.addEventListener('click', e => { if (e.target === o) closeModal(o.id); });
            o.addEventListener('keydown', e => trapFocus(e, o));
        });
    }

    function trapFocus(e, container) {
        if (e.key !== 'Tab') return;
        const f = container.querySelectorAll('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    function setupKeyboard() {
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            const modal = document.querySelector('.modal-overlay:not(.hidden)');
            if (modal) { closeModal(modal.id); return; }
            if (document.getElementById('splash-screen')) return;
            if (mode === 'draw') { setMode('parcel'); return; }
            const layers = document.getElementById('layers-panel');
            if (!layers.classList.contains('hidden')) { togglePanel('layers-panel', false); return; }
            if (PropertyReport.isOpen()) clearAll();
        });
    }
})();
