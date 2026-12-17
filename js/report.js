/* ==========================================================================
   report.js - The property report panel and its PDF export
   ========================================================================== */

const PropertyReport = (function () {
    'use strict';

    const U = PropertyUtils;
    const C = PropertyConfig;
    const esc = U.escapeHtml;

    let panel, body, titleEl, subEl, exportBtn;
    let current = null;     // { title, subtitle, parcel, summary }

    function init() {
        panel = document.getElementById('report-panel');
        body = document.getElementById('report-body');
        titleEl = document.getElementById('report-title');
        subEl = document.getElementById('report-subtitle');
        exportBtn = document.getElementById('report-export');
        exportBtn.addEventListener('click', exportPdf);
    }

    function open() { panel.classList.remove('hidden'); panel.setAttribute('aria-hidden', 'false'); }
    function close() { panel.classList.add('hidden'); panel.setAttribute('aria-hidden', 'true'); }
    function isOpen() { return !panel.classList.contains('hidden'); }

    function setHeader(title, subtitle) {
        titleEl.textContent = title;
        subEl.textContent = subtitle || '';
        subEl.hidden = !subtitle;
    }

    function showLoading(title, subtitle, step) {
        current = null;
        exportBtn.disabled = true;
        setHeader(title, subtitle);
        body.innerHTML = `<div class="report-loading"><div class="spinner-ring"></div><p id="report-step">${esc(step || 'Working…')}</p></div>`;
        open();
    }

    function setStep(text) {
        const el = document.getElementById('report-step');
        if (el) el.textContent = text;
    }

    function showError(message) {
        exportBtn.disabled = true;
        body.innerHTML = `<p class="report-error">${esc(message)}</p>`;
    }

    // ---- Formatting helpers (plain text; escaped where they enter HTML) ----

    const ha = m2 => `${U.fmt(m2 / 10000, 2)} ha`;
    const ac = m2 => `${U.fmt(m2 / 10000 * C.HA_TO_ACRES, 2)} ac`;
    const m = v => (v == null ? '—' : `${U.fmt(v, 1)} m`);
    const mft = v => (v == null ? '—' : `${U.fmt(v, 1)} m (${U.fmt(v * C.M_TO_FT, 0)} ft)`);
    const pct = share => (share == null ? '—' : share > 0 && share < 0.005 ? 'under 1%' : `${U.fmt(share * 100, 0)}%`);

    function areaText(m2) {
        if (m2 < 10000) return `${U.fmt(m2, 0)} m² (${U.fmt(m2 * 10.7639, 0)} ft²)`;
        return `${ha(m2)} (${ac(m2)})`;
    }

    function distanceText(d) {
        if (d == null) return null;
        if (d === 0) return 'on the property';
        if (d < 1000) return `${U.fmt(d, 0)} m away`;
        return `${U.fmt(d / 1000, 1)} km away`;
    }

    function depthText(f) {
        if (f.failed || f.depthAtPoint == null) return '—';
        if (f.depthAtPoint <= 0.005) return 'Dry';
        return `${U.fmt(f.depthAtPoint, 2)} m deep`;
    }

    // Property fields from a PAN feature, as [label, value] pairs
    function propertyRows(p) {
        const ay = Number(p.Assess_Yr);
        const ta = [p.TA_Code, p.TA_Desc].filter(v => v != null && v !== '').join(' – ');
        return [
            ['PAN', p.Pan],
            ['Location', p.Location],
            ['Description', p.Descript],
            ['Taxing authority', ta],
            ['Assessment year', isFinite(ay) && ay ? String(ay) : ''],
            ['Assessed value', U.fmtMoney(p.Assess_Val)],
            ['Tax levy', U.fmtMoney(p.Tax_Levy)],
            [isFinite(ay) && ay ? `Tax levy (${ay - 1})` : 'Previous tax levy', U.fmtMoney(p.Tax_Levy_Prev)],
            ['Last sale date', p.Trans_Date ? U.fmtDate(p.Trans_Date) : '—'],
            ['Last sale amount', U.fmtMoney(p.Sale_Val)]
        ];
    }

    function elevationRows(s) {
        const rows = [['At the marked spot', mft(s.groundAtPoint)]];
        const e = s.elevation;
        if (e && e.count > 0) {
            rows.push(['Lowest point', mft(e.min)]);
            rows.push(['Highest point', mft(e.max)]);
            rows.push(['Average', mft(e.mean)]);
            rows.push(['Rise across the parcel', m(e.max - e.min)]);
        }
        return rows;
    }

    function wetlandRows(w) {
        const rows = [];
        rows.push(['Wetland on the property', w.insideM2 > 0 ? areaText(w.insideM2) : 'None mapped']);
        w.byClass.forEach(c => rows.push([`  ${c.name}`, areaText(c.m2)]));
        rows.push(['Nearest mapped wetland', w.nearestM == null
            ? `None within ${U.fmt(w.searchedM, 0)} m`
            : `${distanceText(w.nearestM)}${w.nearestClass ? ` (${w.nearestClass.toLowerCase()})` : ''}`]);
        rows.push(['Provincially significant wetland', w.pswNearestM == null
            ? `None within ${U.fmt(w.searchedM, 0)} m` : distanceText(w.pswNearestM)]);
        return rows;
    }

    // Short plain summary lines for the top of the report
    function headline(s) {
        const out = [];
        const f100 = s.flood.find(f => f.key === 'f100now');
        const f100cc = s.flood.find(f => f.key === 'f100cc');
        if (s.areaM2 > 0) {
            const anyNow = f100 && f100.share > 0;
            const anyCC = f100cc && f100cc.share > 0;
            if (anyNow) out.push({ tone: 'warn', text: `${pct(f100.share)} of the parcel is in the 1-in-100 year flood area today.` });
            else if (anyCC) out.push({ tone: 'warn', text: `Not in today's 1-in-100 year flood area, but ${pct(f100cc.share)} of it is by 2100.` });
            else if (f100 && !f100.failed && f100cc && !f100cc.failed) out.push({ tone: 'ok', text: 'Outside the mapped 1-in-100 year flood areas, today and in 2100.' });
        } else if (f100 && !f100.failed && f100.depthAtPoint != null) {
            out.push(f100.depthAtPoint > 0.005
                ? { tone: 'warn', text: `This spot is in the 1-in-100 year flood area today.` }
                : { tone: 'ok', text: 'This spot is outside today\'s 1-in-100 year flood area.' });
        }
        const w = s.wetlands;
        if (w) {
            if (w.insideM2 > 0) out.push({ tone: 'warn', text: `Mapped wetland covers ${pct(w.insideM2 / s.areaM2)} of the parcel.` });
            else if (w.nearestM != null && w.nearestM <= C.WETLAND_BUFFER_M) out.push({ tone: 'warn', text: `A mapped wetland is ${U.fmt(w.nearestM, 0)} m from the property line.` });
        }
        out.forEach(h => { h.text = h.text.charAt(0).toUpperCase() + h.text.slice(1); });
        return out;
    }

    // ---- Render ----

    function render(title, subtitle, parcel, summary) {
        current = { title, subtitle, parcel, summary };
        setHeader(title, subtitle);
        const s = summary;
        let html = '';

        const top = headline(s);
        if (top.length) {
            html += `<ul class="report-headline">${top.map(h => `<li class="${h.tone}">${esc(h.text)}</li>`).join('')}</ul>`;
        }

        if (s.areaM2 > 0) {
            html += `<section class="report-section">
                <h4>Area</h4>
                <table class="report-table"><tr><th>Mapped area</th><td>${esc(areaText(s.areaM2))}</td></tr></table>
            </section>`;
        }

        if (parcel) {
            html += `<section class="report-section">
                <h4>Assessment</h4>
                <table class="report-table kv">${propertyRows(parcel).map(([l, v]) => kv(l, v)).join('')}</table>
            </section>`;
        }

        if (s.addresses) {
            html += `<section class="report-section"><h4>Civic address${s.addresses.length === 1 ? '' : 'es'}</h4>`;
            html += s.addresses.length
                ? `<ul class="addr-list">${s.addresses.slice(0, 12).map(a => `<li>
                        <b>${esc(a.line)}${a.unit ? ` <span class="muted">${esc(a.unit)}</span>` : ''}</b>
                        <span>${esc([a.community, a.county ? a.county + ' County' : ''].filter(Boolean).join(', '))}</span>
                        <span class="muted">${esc([a.name, a.type, a.pid ? 'PID ' + a.pid : ''].filter(Boolean).join(' · '))}</span>
                    </li>`).join('')}</ul>${s.addresses.length > 12 ? `<p class="muted small">and ${s.addresses.length - 12} more</p>` : ''}`
                : '<p class="muted small">No civic address point falls on this parcel.</p>';
            html += '</section>';
        }

        html += `<section class="report-section">
            <h4>LiDAR elevation</h4>
            <table class="report-table kv">${elevationRows(s).map(([l, v]) => kv(l, v)).join('')}</table>
        </section>`;

        const hasArea = s.areaM2 > 0;
        html += `<section class="report-section">
            <h4>Flood risk</h4>
            <table class="report-table flood">
                <tr class="head"><th>Flood</th><td>At the spot</td>${hasArea ? '<td>Of the parcel</td>' : ''}</tr>
                ${s.flood.map(f => `<tr>
                    <th>${esc(f.short)}<span class="muted block">${esc(f.chance)}</span></th>
                    <td class="${f.depthAtPoint > 0.005 ? 'wet' : ''}">${esc(depthText(f))}</td>
                    ${hasArea ? `<td class="${f.share > 0 ? 'wet' : ''}">${f.failed ? '—' : esc(pct(f.share))}</td>` : ''}
                </tr>`).join('')}
            </table>
            ${s.oldFlood && s.oldFlood.length ? `<p class="small">Older local flood maps also show: ${esc(s.oldFlood.join(', '))}.</p>` : ''}
        </section>`;

        if (s.wetlands) {
            html += `<section class="report-section">
                <h4>Wetlands</h4>
                <table class="report-table kv">${wetlandRows(s.wetlands).map(([l, v]) => kv(l, v)).join('')}</table>
                ${(s.wetlands.nearestM != null && s.wetlands.nearestM <= C.WETLAND_BUFFER_M)
                    ? `<p class="small">Work within ${C.WETLAND_BUFFER_M} m of a wetland usually needs a Watercourse and Wetland Alteration permit from the province.</p>` : ''}
            </section>`;
        }

        const msgs = [...new Set(s.errors)].map(e => `<li class="warn">${esc(e)}</li>`)
            .concat(s.notes.map(n => `<li>${esc(n)}</li>`));
        if (msgs.length) html += `<section class="report-section"><ul class="report-notes">${msgs.join('')}</ul></section>`;

        html += `<p class="report-method">Elevations are from the province's 1 m LiDAR ground model, in metres above sea level. Flood depth at the spot is the mapped flood water level minus the ground level there; the parcel share is the part of the parcel inside each mapped flood. Wetlands are the province's mapped wetlands, which are not a field survey. For information only.</p>`;

        body.innerHTML = html;
        exportBtn.disabled = false;
        open();
    }

    function kv(label, value) {
        const indent = /^\s/.test(label);
        return `<tr${indent ? ' class="sub"' : ''}><th>${esc(label.trim())}</th><td>${esc(value == null || value === '' ? '—' : value)}</td></tr>`;
    }

    // ---- PDF export ----

    async function captureMap() {
        if (typeof html2canvas === 'undefined') return null;
        try {
            const el = document.getElementById('map');
            const canvas = await html2canvas(el, {
                useCORS: true,
                logging: false,
                scale: 1.5,
                backgroundColor: '#1a1a2e',
                ignoreElements: n => n.classList && (n.classList.contains('leaflet-control-container'))
            });
            return canvas.toDataURL('image/jpeg', 0.9);
        } catch (e) {
            console.warn('Map capture failed:', e);
            return null;
        }
    }

    async function exportPdf() {
        if (!current || !window.jspdf) return;
        const btn = exportBtn;
        btn.disabled = true;
        btn.textContent = 'Preparing PDF…';
        document.body.classList.add('exporting');
        try {
            const { title, subtitle, parcel, summary: s } = current;
            const { jsPDF } = window.jspdf;
            const pdf = new jsPDF({ unit: 'pt', format: 'letter' });
            const W = pdf.internal.pageSize.getWidth();
            const H = pdf.internal.pageSize.getHeight();
            const M = 48;
            let y = M;

            const ensure = need => { if (y + need > H - M) { pdf.addPage(); y = M; } };
            const heading = t => {
                ensure(40);
                y += 10;
                pdf.setFont('helvetica', 'bold').setFontSize(11).setTextColor(100, 116, 139);
                pdf.text(t.toUpperCase(), M, y);
                y += 6;
                pdf.setDrawColor(226, 232, 240).line(M, y, W - M, y);
                y += 14;
            };
            // jsPDF's built-in fonts have no ² or ³, so spell them out
            const pdfText = v => String(v == null || v === '' ? '—' : v).replace(/m²/g, 'm2').replace(/ft²/g, 'sq ft').replace(/–/g, '-');
            const row = (label, value) => {
                const lines = pdf.splitTextToSize(pdfText(value), W - M * 2 - 200);
                ensure(14 * lines.length + 2);
                pdf.setFont('helvetica', 'normal').setFontSize(10).setTextColor(71, 85, 105);
                pdf.text(pdfText(label), M, y);
                pdf.setTextColor(15, 23, 42);
                pdf.text(lines, M + 200, y);
                y += 14 * lines.length;
            };

            pdf.setFont('helvetica', 'bold').setFontSize(20).setTextColor(15, 23, 42);
            pdf.text(title, M, y + 6);
            y += 24;
            if (subtitle) {
                pdf.setFont('helvetica', 'normal').setFontSize(11).setTextColor(100, 116, 139);
                pdf.text(subtitle, M, y);
                y += 16;
            }
            pdf.setFontSize(9).setTextColor(148, 163, 184);
            pdf.text(`property.nbapps.ca · ${new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' })}`, M, y);
            y += 14;

            const img = await captureMap();
            if (img) {
                const mapEl = document.getElementById('map');
                const ratio = mapEl.clientHeight / mapEl.clientWidth;
                const w = W - M * 2;
                const h = Math.min(w * ratio, 300);
                const drawW = h / ratio;
                pdf.addImage(img, 'JPEG', M + (w - drawW) / 2, y, drawW, h);
                y += h + 10;
            }

            const top = headline(s);
            if (top.length) {
                heading('Summary');
                top.forEach(h => row('•', h.text));
            }

            if (s.areaM2 > 0) {
                heading('Area');
                row('Mapped area', areaText(s.areaM2));
            }

            if (parcel) {
                heading('Assessment');
                propertyRows(parcel).forEach(([l, v]) => row(l, v));
            }

            if (s.addresses) {
                heading('Civic addresses');
                if (!s.addresses.length) row('—', 'No civic address point falls on this parcel.');
                s.addresses.slice(0, 20).forEach(a => row(a.line + (a.unit ? ' ' + a.unit : ''),
                    [a.community, a.pid ? 'PID ' + a.pid : ''].filter(Boolean).join(' · ')));
            }

            heading('LiDAR elevation');
            elevationRows(s).forEach(([l, v]) => row(l, v));

            heading('Flood risk');
            s.flood.forEach(f => row(f.label,
                `At the spot: ${depthText(f)}` + (s.areaM2 > 0 ? `   Of the parcel: ${f.failed ? '—' : pct(f.share)}` : '')));
            if (s.oldFlood && s.oldFlood.length) row('Older local flood maps', s.oldFlood.join(', '));

            if (s.wetlands) {
                heading('Wetlands');
                wetlandRows(s.wetlands).forEach(([l, v]) => row(l.trim(), v));
            }

            const msgs = [...new Set(s.errors)].concat(s.notes);
            if (msgs.length) {
                heading('Notes');
                msgs.forEach(n => row('•', n));
            }

            ensure(60);
            y += 12;
            pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(148, 163, 184);
            const method = document.querySelector('.report-method').textContent
                + ' Unofficial; data from the Government of New Brunswick and Service New Brunswick.';
            pdf.text(pdf.splitTextToSize(method, W - M * 2), M, y);

            const name = (parcel && parcel.Pan ? 'PAN_' + parcel.Pan : 'spot').replace(/[^\w-]+/g, '_');
            pdf.save(`nbpropertymap_${name}.pdf`);
        } catch (e) {
            console.error('PDF export failed', e);
            U.showToast('The PDF could not be made. Please try again.');
        } finally {
            document.body.classList.remove('exporting');
            btn.disabled = false;
            btn.textContent = 'Export PDF';
        }
    }

    return { init, showLoading, setStep, showError, render, open, close, isOpen };
})();
