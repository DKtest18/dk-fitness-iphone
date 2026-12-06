(function () {
  "use strict";
  const U = window.NT;
  const memory = new Map();
  let active = 0;
  const waiters = [];
  async function slot() { if (active >= 2) await new Promise(r => waiters.push(r)); active++; }
  function release() { active--; const next = waiters.shift(); if (next) next(); }
  function keyFor(text, from, to) { return from + ":" + to + ":" + U.hash(text); }
  async function requestGoogle(text, from, to) {
    const params = new URLSearchParams({ client: "gtx", ie: "UTF-8", oe: "UTF-8", sl: from || "auto", tl: to, dt: "t", q: text });
    const response = await U.fetchWithTimeout("https://translate.googleapis.com/translate_a/single?" + params.toString(), {}, 20000);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error("Antwort ungültig");
    return data[0].map(part => part[0] || "").join("");
  }
  async function requestMyMemory(text, from, to) {
    if (!from || from === "auto" || text.length > 450) throw new Error("Backup nicht verfügbar");
    const url = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(text) + "&langpair=" + encodeURIComponent(from + "|" + to);
    const data = await U.fetchJSON(url, {}, 15000);
    if (data && data.responseData && data.responseData.translatedText && data.responseStatus === 200) {
      const el = document.createElement("textarea"); el.innerHTML = data.responseData.translatedText; return el.value;
    }
    throw new Error("Backup fehlgeschlagen");
  }
  async function translateText(text, from, to) {
    text = String(text || "");
    if (!text.trim() || from === to || !to) return text;
    from = from || "auto";
    const key = keyFor(text, from, to);
    if (memory.has(key)) return memory.get(key);
    const stored = await U.DB.get("translations", key);
    if (stored) { memory.set(key, stored); return stored; }
    await slot();
    try {
      let result;
      try { result = await requestGoogle(text, from, to); }
      catch (e) { result = await requestMyMemory(text, from === "auto" ? "" : from, to); }
      memory.set(key, result);
      U.DB.set("translations", key, result);
      return result;
    } finally { release(); }
  }
  function splitLong(text, max) {
    if (text.length <= max) return [text];
    const parts = [];
    const sentences = text.split(/(?<=[.!?。！？])\s+/);
    let current = "";
    for (const sentence of sentences) {
      if ((current + " " + sentence).length > max && current) { parts.push(current); current = sentence; }
      else current = current ? current + " " + sentence : sentence;
    }
    if (current) parts.push(current);
    return parts.flatMap(p => p.length > max ? p.match(/[\s\S]{1,1800}/g) : [p]);
  }
  async function translateLong(text, from, to) {
    const parts = splitLong(text, 2200);
    const out = [];
    for (const part of parts) out.push(await translateText(part, from, to));
    return out.join(" ");
  }
  async function translateJoined(texts, from, to) {
    if (!texts.length) return [];
    if (texts.length === 1) return [await translateLong(texts[0], from, to)];
    const joined = texts.join("\n\n");
    if (joined.length <= 3500) {
      try {
        const result = await translateText(joined, from, to);
        const parts = result.split(/\n\s*\n/);
        if (parts.length === texts.length) return parts;
      } catch (e) {}
    }
    const results = [];
    for (const text of texts) results.push(await translateLong(text, from, to));
    return results;
  }
  async function translateBlocks(blocks, from, to) {
    const output = blocks.map(b => Object.assign({}, b));
    const indexes = [];
    const texts = [];
    output.forEach((b, i) => { if ((b.t === "p" || b.t === "h2" || b.t === "h3" || b.t === "li") && b.x && from !== to) { indexes.push(i); texts.push(b.x); } });
    if (!texts.length) return output;
    const translated = [];
    for (let i = 0; i < texts.length; i += 12) {
      const part = await translateJoined(texts.slice(i, i + 12), from, to);
      part.forEach(x => translated.push(x));
    }
    indexes.forEach((blockIndex, i) => { if (translated[i]) output[blockIndex].x = translated[i]; });
    return output;
  }
  function detectLanguage(text) {
    if (/[&]/.test(text)) return "auto";
    if (/[äöüÄÖÜß]/.test(text)) return "de";
    if (/[一-鿿]/.test(text)) return "zh-CN";
    if (/[぀-ヿ]/.test(text)) return "ja";
    if (/[Ѐ-ӿ]/.test(text)) return "ru";
    if (/[؀-ۿ]/.test(text)) return "ar";
    if (/[Ͱ-Ͽ]/.test(text)) return "el";
    if (/[çÇëË]/.test(text)) return "sq";
    return "auto";
  }
  let tesseractLoading = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (tesseractLoading) return tesseractLoading;
    tesseractLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("OCR konnte nicht geladen werden"));
      document.head.appendChild(script);
    });
    return tesseractLoading;
  }
  async function imageToCanvas(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url; });
      const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.data.length; i += 4) {
        const gray = data.data[i] * 0.299 + data.data[i + 1] * 0.587 + data.data[i + 2] * 0.114;
        const contrast = Math.max(0, Math.min(255, (gray - 128) * 1.18 + 128));
        data.data[i] = data.data[i + 1] = data.data[i + 2] = contrast;
      }
      ctx.putImageData(data, 0, 0);
      return canvas;
    } finally { URL.revokeObjectURL(url); }
  }
  async function readPhoto(file, sourceLang, onProgress) {
    await loadTesseract();
    const lang = sourceLang && sourceLang !== "auto" ? (window.NT_LANG.tess[sourceLang] || "eng") : "eng";
    const canvas = await imageToCanvas(file);
    const result = await window.Tesseract.recognize(canvas, lang, { logger: message => {
      if (message.status === "recognizing text" && onProgress) onProgress(Math.round((message.progress || 0) * 100));
    } });
    return (result && result.data && result.data.text || "").trim();
  }
  function speak(text, lang) {
    if (!("speechSynthesis" in window)) return false;
    const map = { "zh-CN": "zh-CN", sq: "sq-AL", de: "de-DE", en: "en-US" };
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = map[lang] || lang || "sq-AL";
    const voices = speechSynthesis.getVoices();
    const voice = voices.find(v => v.lang.toLowerCase() === utterance.lang.toLowerCase()) || voices.find(v => v.lang.slice(0, 2) === utterance.lang.slice(0, 2));
    if (voice) utterance.voice = voice;
    speechSynthesis.cancel();
    speechSynthesis.speak(utterance);
    return true;
  }
  function fillLanguageSelects(sourceEl, targetEl) {
    const lang = window.NT_I18N.lang;
    sourceEl.innerHTML = '<option value="auto">' + U.escapeHtml(U.t("autoDetect")) + '</option>' + window.NT_LANG.codes.map(code => '<option value="' + code + '">' + U.escapeHtml(window.NT_LANG.name(code, lang)) + '</option>').join("");
    targetEl.innerHTML = window.NT_LANG.codes.map(code => '<option value="' + code + '">' + U.escapeHtml(window.NT_LANG.name(code, lang)) + '</option>').join("");
    sourceEl.value = "de";
    targetEl.value = "sq";
  }
  function historyAdd(entry) {
    const list = U.localGet("history", []);
    list.unshift(entry);
    U.localSet("history", list.slice(0, 60));
  }
  function renderHistory() {
    const list = U.localGet("history", []);
    const el = U.$("#history-list");
    if (!el) return;
    if (!list.length) { el.innerHTML = U.emptyState(U.t("noHistory")); return; }
    el.innerHTML = list.map((item, i) => '<div class="history-item"><div class="history-top"><span>' + U.escapeHtml(window.NT_LANG.name(item.from, window.NT_I18N.lang)) + ' → ' + U.escapeHtml(window.NT_LANG.name(item.to, window.NT_I18N.lang)) + '</span><span>' + U.escapeHtml(U.relativeDate(item.date)) + '</span></div><div class="history-source">' + U.escapeHtml(U.truncate(item.source, 110)) + '</div><p class="history-target">' + U.escapeHtml(U.truncate(item.target, 250)) + '</p><button data-history="' + i + '">' + U.escapeHtml(U.t("useTranslation")) + '</button></div>').join("");
  }
  function initUI() {
    const source = U.$("#translate-source"), target = U.$("#translate-target");
    fillLanguageSelects(source, target);
    U.$("#swap-languages").addEventListener("click", () => {
      const a = source.value, b = target.value;
      if (a === "auto") { source.value = b; target.value = "sq"; }
      else { source.value = b; target.value = a; }
      const translated = U.$("#translated-text").textContent;
      if (translated) { U.$("#source-text").value = translated; U.$("#translated-text").textContent = ""; U.$("#translation-result").hidden = true; }
    });
    async function run() {
      const text = U.$("#source-text").value.trim();
      const status = U.$("#translate-status");
      if (!text) { U.setStatus(status, U.t("enterTextFirst"), true); return; }
      const from = source.value, to = target.value;
      U.$("#translate-button").disabled = true;
      U.setStatus(status, U.t("translating"));
      try {
        const result = await translateLong(text, from, to);
        U.$("#translated-text").textContent = result;
        U.$("#translation-result").hidden = false;
        U.setStatus(status, "");
        historyAdd({ source: text, target: result, from: from === "auto" ? detectLanguage(text) : from, to, date: new Date().toISOString() });
        renderHistory();
      } catch (e) { U.setStatus(status, U.t("translationFailed"), true); }
      U.$("#translate-button").disabled = false;
    }
    U.$("#translate-button").addEventListener("click", run);
    U.$("#source-text").addEventListener("keydown", e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run(); });
    U.$("#photo-input").addEventListener("change", async e => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const preview = U.$("#photo-preview");
      preview.src = URL.createObjectURL(file); preview.hidden = false;
      const status = U.$("#translate-status");
      U.setStatus(status, U.t("detectingText"));
      try {
        const text = await readPhoto(file, source.value, pct => U.setStatus(status, U.t("detectingText") + " " + pct + " %"));
        if (!text) throw new Error("kein Text");
        U.$("#source-text").value = text;
        U.setStatus(status, "");
        await run();
      } catch (err) { U.setStatus(status, U.t("ocrFailed"), true); }
      e.target.value = "";
    });
    U.$("#copy-translation").addEventListener("click", async () => {
      const text = U.$("#translated-text").textContent;
      try { await navigator.clipboard.writeText(text); U.setStatus(U.$("#translate-status"), U.t("copied")); }
      catch (e) { U.setStatus(U.$("#translate-status"), U.t("copyFailed"), true); }
    });
    U.$("#speak-translation").addEventListener("click", () => speak(U.$("#translated-text").textContent, target.value));
    U.$("#clear-history").addEventListener("click", () => { U.localSet("history", []); renderHistory(); });
    U.$("#history-list").addEventListener("click", e => {
      const button = e.target.closest("[data-history]");
      if (!button) return;
      const item = U.localGet("history", [])[Number(button.dataset.history)];
      if (!item) return;
      U.$("#source-text").value = item.source;
      U.$("#translated-text").textContent = item.target;
      U.$("#translation-result").hidden = false;
      source.value = item.from; target.value = item.to;
    });
    renderHistory();
  }
  window.NT.translate = { translateText, translateLong, translateBlocks, detectLanguage, initUI, renderHistory, fillLanguageSelects };
})();