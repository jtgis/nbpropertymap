/* ==========================================================================
   search.js - Find a property by civic address, PAN or location
   ========================================================================== */

const PropertySearch = (function () {
    'use strict';

    let input, list, clearBtn;
    let items = [];
    let active = -1;
    let seq = 0;
    let onPickParcel = () => {};
    let onPickAddress = () => {};

    // Street type words are kept in their own field, so skip them when matching
    const STREET_TYPES = new Set(['ST', 'STREET', 'RD', 'ROAD', 'AVE', 'AVENUE', 'DR', 'DRIVE', 'CRT',
        'COURT', 'CT', 'LANE', 'LN', 'WAY', 'BLVD', 'BOULEVARD', 'CRES', 'CRESCENT', 'HWY', 'HIGHWAY',
        'PL', 'PLACE', 'TERR', 'TERRACE', 'RUE', 'CHEMIN', 'CH', 'ROUTE', 'RTE', 'PROM', 'PROMENADE',
        'BOUL', 'ALLEE', 'IMPASSE', 'CIRCLE', 'CIR', 'NORTH', 'SOUTH',
        'EAST', 'WEST', 'NORD', 'SUD', 'EST', 'OUEST']);

    function init(handlers) {
        onPickParcel = handlers.parcel;
        onPickAddress = handlers.address;
        input = document.getElementById('search-input');
        list = document.getElementById('search-results');
        clearBtn = document.getElementById('search-clear');

        input.addEventListener('input', PropertyUtils.debounce(run, 250));
        input.addEventListener('keydown', onKey);
        input.addEventListener('focus', () => { if (items.length) show(true); });
        clearBtn.addEventListener('click', () => { clear(); input.focus(); });
        list.addEventListener('click', e => {
            const el = e.target.closest('[data-idx]');
            if (el) pick(Number(el.dataset.idx));
        });
        document.addEventListener('click', e => {
            if (!e.target.closest('.search-box')) show(false);
        });
    }

    function clear() {
        seq++;
        input.value = '';
        items = [];
        list.innerHTML = '';
        show(false);
        clearBtn.hidden = true;
    }

    function show(on) { list.classList.toggle('hidden', !on); }

    // Only letters, digits, spaces and a few separators reach a WHERE clause;
    // quotes are removed so a term can't end the string early.
    function cleanTerm(raw) {
        return raw.toUpperCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^A-Z0-9 .,\-#/]/g, '').replace(/\s+/g, ' ').trim();
    }

    function query(url, where, fields, limit) {
        return new Promise(resolve => {
            L.esri.query({ url }).where(where).fields(fields).returnGeometry(false).limit(limit)
                .run((err, fc) => resolve(err ? null : ((fc && fc.features) || [])));
        });
    }

    async function run() {
        const term = cleanTerm(input.value);
        clearBtn.hidden = !input.value;
        if (term.length < 3) { items = []; list.innerHTML = ''; show(false); return; }
        const mySeq = ++seq;
        const U = PropertyConfig.URLS;

        // "123 Main St" -> civic number 123 on a street whose name holds the
        // longest word typed after the number (street type is a separate field)
        const m = term.match(/^(\d+)\s*[A-Z]?\s+(.+)$/);
        let addrWhere = null;
        if (m) {
            const word = m[2].split(/[ ,.]+/).find(w => w.length > 1 && !STREET_TYPES.has(w));
            if (word) addrWhere = `CIVIC_NUM = ${Number(m[1])} AND UPPER(STREET) LIKE '%${word}%'`;
        }

        const [pans, addrs] = await Promise.all([
            query(U.PAN_LAYER, `UPPER(Pan) LIKE '${term}%' OR UPPER(Location) LIKE '%${term}%'`,
                ['OBJECTID', 'Pan', 'Location', 'TA_Desc'], 25),
            addrWhere
                ? query(U.ADDRESS_LAYER, addrWhere,
                    ['OBJECTID', 'CIVIC_NUM', 'NUM_SUFFIX', 'STREET', 'ST_TYPE_E', 'COMMUNITY', 'LATITUDE', 'LONGITUDE'], 15)
                : Promise.resolve([])
        ]);
        if (mySeq !== seq) return;
        if (pans === null && addrs === null) { render([], 'Search is not available right now.'); return; }

        const found = [];
        (addrs || []).forEach(f => {
            const p = f.properties;
            if (!isFinite(p.LATITUDE) || !isFinite(p.LONGITUDE)) return;
            found.push({
                kind: 'address',
                head: `${p.CIVIC_NUM}${p.NUM_SUFFIX || ''} ${[p.STREET, p.ST_TYPE_E].filter(Boolean).join(' ')}`,
                sub: p.COMMUNITY || '',
                lngLat: [Number(p.LONGITUDE), Number(p.LATITUDE)]
            });
        });
        const panItems = (pans || []).map(f => ({
            kind: 'parcel',
            oid: f.properties.OBJECTID,
            head: f.properties.Pan,
            sub: f.properties.Location || '',
            ta: f.properties.TA_Desc
        }));
        // PAN matches first, then locations that start with the term
        const rank = it => (String(it.head || '').startsWith(term) ? 0
            : String(it.sub || '').toUpperCase().startsWith(term) ? 1 : 2);
        panItems.sort((a, b) => rank(a) - rank(b));
        render(found.slice(0, 6).concat(panItems).slice(0, 12), 'Nothing found.');
    }

    function render(found, emptyText) {
        items = found;
        active = -1;
        const esc = PropertyUtils.escapeHtml;
        list.innerHTML = found.length
            ? found.map((it, i) => `
                <li class="search-item" data-idx="${i}" role="option">
                    <span class="search-pan">${it.kind === 'address' ? '<span class="search-tag">address</span>' : '<span class="search-tag">PAN</span>'}${esc(it.head || '—')}</span>
                    <span class="search-loc">${esc(it.sub || '')}${it.ta ? ` <em>${esc(it.ta)}</em>` : ''}</span>
                </li>`).join('')
            : `<li class="search-empty">${esc(emptyText)}</li>`;
        show(true);
    }

    function onKey(e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!items.length) return;
            e.preventDefault();
            active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            list.querySelectorAll('.search-item').forEach((n, i) => n.classList.toggle('active', i === active));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (items.length) pick(active >= 0 ? active : 0);
        } else if (e.key === 'Escape') {
            show(false);
        }
    }

    function pick(i) {
        const it = items[i];
        if (!it) return;
        input.value = it.head || it.sub || '';
        show(false);
        if (it.kind === 'address') { onPickAddress(it.lngLat); return; }
        L.esri.query({ url: PropertyConfig.URLS.PAN_LAYER })
            .where(`OBJECTID = ${Number(it.oid)}`)
            .fields(['*'])
            .returnGeometry(true)
            .run((err, fc) => {
                if (err || !fc || !fc.features || !fc.features.length) {
                    PropertyUtils.showToast('Could not load that parcel.');
                    return;
                }
                onPickParcel(fc.features[0]);
            });
    }

    return { init, clear };
})();
