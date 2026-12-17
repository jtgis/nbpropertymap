/* ==========================================================================
   utils.js - Shared helpers
   ========================================================================== */

const PropertyUtils = (function () {
    'use strict';

    // Make outside text safe to put inside an HTML string
    function escapeHtml(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    const nf = {};
    function fmt(n, decimals = 1) {
        if (n == null || !isFinite(n)) return '—';
        if (!nf[decimals]) {
            nf[decimals] = new Intl.NumberFormat('en-CA', {
                minimumFractionDigits: decimals, maximumFractionDigits: decimals
            });
        }
        return nf[decimals].format(n);
    }

    const money = new Intl.NumberFormat('en-CA', {
        style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: 2, maximumFractionDigits: 2
    });
    // Assessment fields come back as text, sometimes with "$" or commas
    function toNumber(v) {
        if (v == null || v === '') return null;
        if (typeof v === 'number') return isFinite(v) ? v : null;
        const n = Number(String(v).replace(/[$,\s]/g, ''));
        return isFinite(n) ? n : null;
    }

    function fmtMoney(n) {
        const v = toNumber(n);
        return v == null ? '—' : money.format(v);
    }

    /**
     * Format a date as "October 4, 2021". The PAN layer sends sale dates as
     * text, other layers as epoch milliseconds at UTC midnight. Everything is
     * read and shown in UTC so the day never slips back in Atlantic time.
     */
    function fmtDate(v) {
        if (v == null || v === '') return '—';
        let d = null;
        if (typeof v === 'number') d = new Date(v);
        else {
            const t = String(v).trim();
            let m;
            if ((m = t.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/))) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
            else if ((m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) d = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2]));
            else if (/^\d{10,13}$/.test(t)) d = new Date(Number(t));
            else d = new Date(t);
        }
        if (!d || isNaN(d)) return String(v);
        return d.toLocaleDateString('en-CA', {
            year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'
        });
    }

    function showToast(message, duration = 4000) {
        const el = document.getElementById('toast');
        if (!el) return;
        el.textContent = message;
        el.classList.remove('toast-hidden');
        clearTimeout(el._timer);
        el._timer = setTimeout(() => el.classList.add('toast-hidden'), duration);
    }

    function debounce(fn, ms) {
        let t;
        return function (...args) {
            clearTimeout(t);
            t = setTimeout(() => fn.apply(this, args), ms);
        };
    }

    // Run async jobs with at most `limit` running at once; keeps order
    async function mapLimit(items, limit, fn) {
        const out = new Array(items.length);
        let next = 0;
        async function worker() {
            while (next < items.length) {
                const i = next++;
                out[i] = await fn(items[i], i);
            }
        }
        const workers = [];
        for (let k = 0; k < Math.min(limit, items.length); k++) workers.push(worker());
        await Promise.all(workers);
        return out;
    }

    return { escapeHtml, fmt, toNumber, fmtMoney, fmtDate, showToast, debounce, mapLimit };
})();
