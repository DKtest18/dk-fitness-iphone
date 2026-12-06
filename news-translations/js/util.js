(function () {
  "use strict";
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const t = key => window.NT_I18N.t(key);
  function icon(name, cls) { return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true"><use href="#i-' + name + '"></use></svg>'; }
  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }
  function cleanText(value) { return String(value || "").replace(/\s+/g, " ").trim(); }
  function truncate(value, n) { const s = String(value || ""); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; }
  function hash(value) {
    let h = 2166136261;
    const s = String(value || "");
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function localGet(key, fallback) {
    try { const raw = localStorage.getItem("nt:" + key); return raw == null ? fallback : JSON.parse(raw); } catch (e) { return fallback; }
  }
  function localSet(key, value) {
    try { localStorage.setItem("nt:" + key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }
  function localRemove(key) { try { localStorage.removeItem("nt:" + key); } catch (e) {} }
  function formatTime(date, lang) {
    if (lang === "sq") return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0");
    try { return new Intl.DateTimeFormat(lang === "de" ? "de-CH" : "sq-AL", { hour: "2-digit", minute: "2-digit", hour12: false }).format(date); } catch (e) { return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  }
  function formatDate(date, lang, opts) {
    opts = opts || { weekday: "long", day: "numeric", month: "long" };
    if (lang === "sq") {
      const weekdays = ["e diel", "e hënë", "e martë", "e mërkurë", "e enjte", "e premte", "e shtunë"];
      const weekdaysShort = ["die", "hën", "mar", "mër", "enj", "pre", "sht"];
      const months = ["janar", "shkurt", "mars", "prill", "maj", "qershor", "korrik", "gusht", "shtator", "tetor", "nëntor", "dhjetor"];
      const monthsShort = ["jan", "shk", "mar", "pri", "maj", "qer", "kor", "gus", "sht", "tet", "nën", "dhj"];
      const parts = [];
      if (opts.weekday) parts.push((opts.weekday === "short" ? weekdaysShort : weekdays)[date.getDay()] + ",");
      if (opts.day && opts.month) parts.push(date.getDate() + " " + (opts.month === "short" ? monthsShort : months)[date.getMonth()]);
      else if (opts.day) parts.push(String(date.getDate()));
      if (opts.hour) parts.push(formatTime(date, lang));
      return parts.join(" ") || String(date.getDate());
    }
    try { return new Intl.DateTimeFormat(lang === "de" ? "de-CH" : "sq-AL", opts).format(date); } catch (e) { return date.toLocaleDateString(); }
  }
  function relativeDate(value) {
    const date = new Date(value);
    if (isNaN(date.getTime())) return "";
    const diff = Date.now() - date.getTime();
    const lang = window.NT_I18N.lang;
    if (diff < 60000 && diff > -3600000) return t("now");
    if (diff < 3600000 && diff > 0) return Math.max(1, Math.round(diff / 60000)) + " min";
    if (diff < 86400000 && diff > 0 && date.getDate() === new Date().getDate()) return formatTime(date, lang);
    return formatDate(date, lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function formatNumber(value, digits) {
    if (value == null || value === "" || isNaN(Number(value))) return "–";
    try { return new Intl.NumberFormat(window.NT_I18N.lang === "de" ? "de-CH" : "sq-AL", { maximumFractionDigits: digits == null ? 0 : digits }).format(Number(value)); } catch (e) { return String(value); }
  }
  function formatMoney(value) { return value == null || isNaN(Number(value)) ? t("notAvailable") : "CHF " + formatNumber(value); }
  function debounce(fn, wait) { let timer; return function () { clearTimeout(timer); const args = arguments; timer = setTimeout(() => fn.apply(null, args), wait); }; }
  async function fetchWithTimeout(url, options, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms || 15000);
    try { return await fetch(url, Object.assign({}, options, { signal: controller.signal })); }
    finally { clearTimeout(timer); }
  }
  async function fetchJSON(url, options, ms) {
    const response = await fetchWithTimeout(url, options, ms);
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }
  function setStatus(el, message, isError) {
    if (!el) return;
    el.textContent = message || "";
    el.classList.toggle("error", !!isError);
  }
  function emptyState(message) { return '<div class="empty-state">' + escapeHtml(message) + '</div>'; }
  function imageTag(src, alt, cls) {
    return '<img ' + (cls ? 'class="' + cls + '" ' : '') + 'src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt || "") + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
  }
  const DB = {
    db: null,
    async open() {
      if (this.db) return this.db;
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("news-translations", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          ["articles", "translations", "news", "kv", "images"].forEach(name => { if (!db.objectStoreNames.contains(name)) db.createObjectStore(name); });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.db;
    },
    async get(store, key) {
      try {
        const db = await this.open();
        return await new Promise((resolve, reject) => { const req = db.transaction(store).objectStore(store).get(key); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
      } catch (e) { return undefined; }
    },
    async set(store, key, value) {
      try { const db = await this.open(); return await new Promise((resolve, reject) => { const tx = db.transaction(store, "readwrite"); tx.objectStore(store).put(value, key); tx.oncomplete = () => resolve(true); tx.onerror = () => reject(tx.error); }); }
      catch (e) { return false; }
    },
    async delete(store, key) { try { const db = await this.open(); db.transaction(store, "readwrite").objectStore(store).delete(key); } catch (e) {} },
    async clear() { try { const db = await this.open(); ["articles", "translations", "news", "kv", "images"].forEach(s => db.transaction(s, "readwrite").objectStore(s).clear()); } catch (e) {} }
  };
  window.NT = { $, $$, t, icon, escapeHtml, cleanText, truncate, hash, localGet, localSet, localRemove, formatTime, formatDate, relativeDate, formatNumber, formatMoney, debounce, fetchWithTimeout, fetchJSON, setStatus, emptyState, imageTag, DB };
})();