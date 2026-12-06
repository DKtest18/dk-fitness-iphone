(function () {
  "use strict";
  const U = window.NT;
  const state = { items: [], visible: 18, selected: "all", query: "", refreshing: false, scores: [] };
  let translationRun = 0;

  function displayTitle(item) {
    if (window.NT_I18N.lang === "sq" && item.titleSq) return item.titleSq;
    if (window.NT_I18N.lang === "de" && item.titleDe) return item.titleDe;
    return item.title;
  }
  function displaySummary(item) {
    if (window.NT_I18N.lang === "sq" && item.summarySq) return item.summarySq;
    if (window.NT_I18N.lang === "de" && item.summaryDe) return item.summaryDe;
    return item.summary;
  }
  function mergeItems(current, incoming) {
    const map = new Map();
    current.forEach(item => { map.set(item.id, item); map.set("link:" + item.link, item); });
    const merged = incoming.map(item => {
      const old = map.get(item.id) || map.get("link:" + item.link);
      return old ? Object.assign({}, old, item, {
        titleSq: item.titleSq || old.titleSq, titleDe: item.titleDe || old.titleDe,
        summarySq: item.summarySq || old.summarySq, summaryDe: item.summaryDe || old.summaryDe,
        blocks: item.blocks || old.blocks, blocksSq: item.blocksSq || old.blocksSq, blocksDe: item.blocksDe || old.blocksDe,
        image: item.image || old.image, summary: item.summary || old.summary
      }) : item;
    });
    const seen = new Set();
    return merged.filter(item => { if (seen.has(item.id)) return false; seen.add(item.id); return true; })
      .sort((a, b) => new Date(b.published) - new Date(a.published));
  }
  function saveCache() {
    U.DB.set("kv", "dailyNews", { updated: new Date().toISOString(), items: state.items.slice(0, 500) });
  }
  async function translateNewItems() {
    const run = ++translationRun;
    const lang = window.NT_I18N.lang === "sq" ? "sq" : "de";
    const targets = state.items.filter(item => item.lang !== lang && !(lang === "sq" ? item.titleSq : item.titleDe)).slice(0, 80);
    for (let i = 0; i < targets.length; i += 8) {
      if (run !== translationRun) return;
      const batch = targets.slice(i, i + 8);
      const texts = [];
      batch.forEach(item => { texts.push(item.title); texts.push(item.summary || item.title); });
      try {
        const results = await window.NT.translate.translateJoined(texts, batch[0].lang === "auto" ? "auto" : batch[0].lang, lang);
        batch.forEach((item, j) => {
          if (lang === "sq") { item.titleSq = results[j * 2] || item.title; item.summarySq = results[j * 2 + 1] || item.summary; }
          else { item.titleDe = results[j * 2] || item.title; item.summaryDe = results[j * 2 + 1] || item.summary; }
        });
        if (run === translationRun && !U.$("#page-news").classList.contains("reading")) renderList();
        saveCache();
      } catch (e) {}
    }
  }
  async function loadInitial() {
    let data = await U.DB.get("kv", "dailyNews");
    let daily = null;
    try { daily = await U.api.getDailyNews(); } catch (e) {}
    if (daily && daily.items && daily.items.length && (!data || !data.updated || new Date(daily.updated) >= new Date(data.updated))) data = daily;
    if (data && data.items) {
      state.items = data.items;
      U.DB.set("kv", "dailyNews", { updated: data.updated || new Date().toISOString(), items: state.items });
    }
    renderSources();
    renderList();
    renderScores();
    fetchScores();
    const updated = data && data.updated ? new Date(data.updated).getTime() : 0;
    const fresh = updated && (Date.now() - updated) < 12 * 3600000;
    if (navigator.onLine && !fresh) refreshNews(true);
  }
  async function refreshNews(silent) {
    if (state.refreshing) return;
    state.refreshing = true;
    const status = U.$("#news-status");
    if (!silent) U.setStatus(status, U.t("newsLoading"));
    const sources = U.api.enabledSources().filter(s => s.type === "rss");
    const results = await Promise.allSettled(sources.map(s => U.api.fetchSource(s)));
    let fresh = [];
    let failed = 0;
    const successful = new Set();
    results.forEach((result, i) => { if (result.status === "fulfilled") { fresh = fresh.concat(result.value); successful.add(sources[i].id); } else failed++; });
    if (fresh.length) {
      const before = state.items;
      state.items = mergeItems(before, fresh);
      const ids = new Set(state.items.map(item => item.id));
      const retained = before.filter(item => item.sourceId && !successful.has(item.sourceId) && U.api.sourceById(item.sourceId)?.type === "rss" && !ids.has(item.id));
      if (retained.length) state.items = state.items.concat(retained).sort((a, b) => new Date(b.published) - new Date(a.published));
      state.visible = Math.max(state.visible, 18);
      saveCache();
      renderSources();
      renderList();
      translateNewItems();
    }
    if (!silent) U.setStatus(status, navigator.onLine ? U.t("newsUpdated") : U.t("newsOffline"), failed === sources.length && !fresh.length);
    else if (failed === sources.length && !state.items.length) U.setStatus(status, U.t("newsOffline"), true);
    state.refreshing = false;
    return fresh.length;
  }
  function renderSources() {
    const el = U.$("#news-sources");
    const sources = U.api.enabledSources();
    el.innerHTML = '<button class="chip ' + (state.selected === "all" ? "selected" : "") + '" data-source="all">' + U.escapeHtml(U.t("latestNews")) + '</button>' +
      sources.map(s => '<button class="chip ' + (state.selected === s.id ? "selected" : "") + '" data-source="' + U.escapeHtml(s.id) + '">' + U.escapeHtml(s.name) + '</button>').join("");
  }
  function filteredItems() {
    const q = state.query.toLowerCase().trim();
    return state.items.filter(item => {
      if (!U.api.sourceById(item.sourceId) || !U.api.sourceEnabled(item.sourceId)) return false;
      if (state.selected !== "all" && item.sourceId !== state.selected) return false;
      if (!q) return true;
      return (displayTitle(item) + " " + displaySummary(item) + " " + item.source).toLowerCase().includes(q);
    });
  }
  function renderList() {
    const list = U.$("#news-list");
    const items = filteredItems();
    U.$("#news-count").textContent = items.length ? String(items.length) : "";
    if (!items.length) { list.innerHTML = U.emptyState(U.t("noNews")); U.$("#news-more").hidden = true; return; }
    const shown = items.slice(0, state.visible);
    list.innerHTML = shown.map(item => {
      const image = item.image ? '<div class="card-image-wrap">' + U.imageTag(item.image, "", "card-image") + '<span class="source-badge">' + U.escapeHtml(item.source) + '</span></div>' : '<div class="card-image-wrap"><div class="card-image-placeholder">' + U.icon("news") + '</div><span class="source-badge">' + U.escapeHtml(item.source) + '</span></div>';
      return '<button class="news-card" data-article="' + U.escapeHtml(item.id) + '">' + image + '<div class="card-body"><div class="card-meta">' + U.icon("clock") + '<span>' + U.escapeHtml(U.relativeDate(item.published)) + '</span><span>·</span><span>' + U.escapeHtml(window.NT_LANG.name(item.lang, window.NT_I18N.lang)) + '</span></div><h3>' + U.escapeHtml(displayTitle(item)) + '</h3><p>' + U.escapeHtml(displaySummary(item)) + '</p></div></button>';
    }).join("");
    list.querySelectorAll("img").forEach(img => img.addEventListener("error", () => { const wrap = img.closest(".card-image-wrap"); if (wrap) { img.remove(); if (!wrap.querySelector(".card-image-placeholder")) wrap.insertAdjacentHTML("afterbegin", '<div class="card-image-placeholder">' + U.icon("image") + '</div>'); } }));
    const more = U.$("#news-more");
    more.hidden = items.length <= state.visible;
    more.textContent = U.t("loadMore") + " (" + Math.min(20, items.length - state.visible) + ")";
  }
  function renderBlocks(container, blocks) {
    container.textContent = "";
    let list = null;
    blocks.forEach(block => {
      if (block.t !== "li" && list) { container.appendChild(list); list = null; }
      if (block.t === "li") {
        if (!list) list = document.createElement("ul");
        const li = document.createElement("li"); li.textContent = block.x; list.appendChild(li);
      } else if (block.t === "img") {
        const figure = document.createElement("figure");
        const img = document.createElement("img");
        img.src = block.src; img.alt = block.alt || ""; img.loading = "lazy"; img.referrerPolicy = "no-referrer";
        img.addEventListener("error", () => { figure.remove(); });
        figure.appendChild(img);
        if (block.alt) { const cap = document.createElement("figcaption"); cap.textContent = block.alt; figure.appendChild(cap); }
        container.appendChild(figure);
      } else if (block.t === "video") {
        const video = document.createElement("video");
        video.controls = true; video.playsInline = true; video.preload = "metadata"; video.src = block.src;
        container.appendChild(video);
      } else if (block.t === "iframe") {
        const iframe = document.createElement("iframe");
        iframe.src = block.src; iframe.loading = "lazy"; iframe.allow = "accelerometer; autoplay; encrypted-media; picture-in-picture"; iframe.allowFullscreen = true;
        container.appendChild(iframe);
      } else {
        const tag = block.t === "h2" ? "h2" : block.t === "h3" ? "h3" : "p";
        const el = document.createElement(tag); el.textContent = block.x; container.appendChild(el);
      }
    });
    if (list) container.appendChild(list);
  }
  function articleText(blocks, summary) {
    return (blocks || []).filter(b => b.x).map(b => b.x).join(" ") || summary || "";
  }
  function shellForDetail(titleText) {
    U.$("#page-news").classList.add("reading");
    const view = U.$("#article-view");
    view.hidden = false;
    view.innerHTML = '<button class="back-button" data-close-article>' + U.icon("back") + '<span>' + U.escapeHtml(U.t("backToNews")) + '</span></button><div class="article-header"><div class="source-line" id="detail-source"></div><h1></h1><div class="lead"></div></div><div id="article-status" class="inline-status" role="status"></div><div id="detail-hero"></div><div class="article-content" id="detail-content"></div><p class="source-note" id="detail-note"></p>';
    view.querySelector("h1").textContent = titleText;
    window.scrollTo({ top: 0, behavior: "smooth" });
    return view;
  }
  async function openArticle(id) {
    const item = state.items.find(x => x.id === id);
    if (!item) return;
    const view = shellForDetail(displayTitle(item));
    const lang = window.NT_I18N.lang;
    U.$("#detail-source").textContent = item.source + " · " + U.relativeDate(item.published);
    view.querySelector(".lead").textContent = displaySummary(item);
    if (item.image) U.$("#detail-hero").innerHTML = U.imageTag(item.image, displayTitle(item), "article-hero");
    const status = U.$("#article-status");
    let blocks = item.blocks;
    if (!blocks || articleText(blocks).length < 250) {
      U.setStatus(status, U.t("articleLoading"));
      try {
        const cached = await U.DB.get("articles", item.id);
        if (cached && cached.blocks && articleText(cached.blocks).length > articleText(blocks).length) blocks = cached.blocks;
        else {
          const result = await U.api.fetchArticle(item.link);
          if (!result.blocks.length || result.textLength < 250 || /google news/i.test(result.title) && result.textLength < 600) throw new Error("Artikel nicht lesbar");
          blocks = result.blocks;
          if (result.image && !item.image) { item.image = result.image; U.$("#detail-hero").innerHTML = U.imageTag(item.image, displayTitle(item), "article-hero"); }
          item.blocks = blocks;
          U.DB.set("articles", item.id, { blocks, saved: new Date().toISOString() });
          saveCache();
        }
      } catch (e) {
        if (!blocks || !blocks.length) { blocks = [{ t: "p", x: item.summary }]; U.setStatus(status, U.t("articleFailed"), true); }
      }
    }
    const target = lang;
    const sourceLang = item.lang || "auto";
    let output = blocks;
    if (sourceLang !== target) {
      const titleField = target === "sq" ? "titleSq" : "titleDe";
      const summaryField = target === "sq" ? "summarySq" : "summaryDe";
      if (!item[titleField]) {
        try {
          const translated = await window.NT.translate.translateJoined([item.title, item.summary || item.title], sourceLang, target);
          item[titleField] = translated[0]; item[summaryField] = translated[1];
        } catch (e) {}
      }
      if (item[titleField]) view.querySelector("h1").textContent = item[titleField];
      if (item[summaryField]) view.querySelector(".lead").textContent = item[summaryField];
    }
    if (sourceLang !== target && !(sourceLang === "sq" && target === "sq")) {
      const field = target === "sq" ? "blocksSq" : "blocksDe";
      if (item[field]) output = item[field];
      else {
        U.setStatus(status, U.t("translating"));
        try {
          output = await window.NT.translate.translateBlocks(blocks, sourceLang, target);
          item[field] = output;
          U.DB.set("articles", item.id, { blocks, [field]: output, saved: new Date().toISOString() });
        } catch (e) { if (status.textContent) U.setStatus(status, U.t("articleFailed"), true); }
      }
    }
    const words = articleText(output).split(/\s+/).filter(Boolean).length;
    U.$("#detail-note").textContent = U.t("source") + ": " + item.source + " · " + Math.max(1, Math.ceil(words / 220)) + " " + U.t("readTime") + (sourceLang !== target ? " · " + U.t("translatedAutomatically") : "");
    renderBlocks(U.$("#detail-content"), output);
    if (status.textContent === U.t("translating") || status.textContent === U.t("articleLoading")) U.setStatus(status, "");
  }
  function closeDetail() {
    U.$("#page-news").classList.remove("reading");
    U.$("#article-view").hidden = true;
  }
  async function fetchScores() {
    try {
      const now = new Date();
      const date = now.getFullYear() + String(now.getMonth() + 1).padStart(2, "0") + String(now.getDate()).padStart(2, "0");
      const data = await U.fetchJSON("https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard?dates=" + date, {}, 15000);
      state.scores = (data.events || []).map(event => {
        const competition = (event.competitions || [])[0] || {};
        const competitors = competition.competitors || [];
        const home = competitors.find(c => c.homeAway === "home") || competitors[0] || {};
        const away = competitors.find(c => c.homeAway === "away") || competitors[1] || {};
        const status = competition.status || event.status || {};
        return {
          id: event.id,
          league: (event.league && event.league.name) || event.name || "",
          home: home.team?.displayName || home.team?.name || "–",
          away: away.team?.displayName || away.team?.name || "–",
          homeScore: home.score ?? "–",
          awayScore: away.score ?? "–",
          state: status.type?.state || "pre",
          statusText: status.type?.shortDetail || status.type?.detail || "",
          date: event.date
        };
      }).sort((a, b) => (a.state === "in" ? -1 : 0) - (b.state === "in" ? -1 : 0) || new Date(a.date) - new Date(b.date));
      U.DB.set("kv", "scores", { date: Date.now(), scores: state.scores });
    } catch (e) {
      const cached = await U.DB.get("kv", "scores");
      if (cached && cached.scores) state.scores = cached.scores;
    }
    renderScores();
  }
  function renderScores() {
    const panel = U.$("#scores-panel");
    const enabled = U.api.sourceEnabled("livescore");
    panel.hidden = !enabled || (state.selected !== "all" && state.selected !== "livescore");
    if (panel.hidden) return;
    const list = state.scores.slice(0, 14);
    U.$("#scores-updated").textContent = state.scores.length ? U.t("now") : "";
    U.$("#scores-list").innerHTML = list.length ? list.map(s => '<button class="score-card" data-score="' + U.escapeHtml(s.id) + '"><div class="league">' + U.escapeHtml(U.truncate(s.league, 28)) + '</div><div class="teams"><span>' + U.escapeHtml(U.truncate(s.home, 17)) + '</span><b class="score">' + U.escapeHtml(s.homeScore) + ' : ' + U.escapeHtml(s.awayScore) + '</b><span>' + U.escapeHtml(U.truncate(s.away, 17)) + '</span></div><div class="status"><span class="live-dot ' + (s.state === "in" ? "is-live" : "") + '"></span>' + U.escapeHtml(s.statusText) + '</div></button>').join("") : U.emptyState(U.t("loading"));
  }
  async function openScore(id) {
    const score = state.scores.find(s => s.id === id);
    if (!score) return;
    const view = shellForDetail(score.home + " – " + score.away);
    U.$("#detail-source").textContent = score.league;
    view.querySelector(".lead").textContent = score.homeScore + " : " + score.awayScore + " · " + score.statusText;
    const content = U.$("#detail-content");
    content.textContent = "";
    const facts = document.createElement("div"); facts.className = "detail-facts";
    [[U.t("result"), score.homeScore + " : " + score.awayScore], [U.t("source"), "Livescore"], [U.t("status"), score.statusText], [U.t("time"), U.formatTime(new Date(score.date), window.NT_I18N.lang)]].forEach(pair => {
      const div = document.createElement("div"); div.className = "fact"; const small = document.createElement("small"); small.textContent = pair[0]; const b = document.createElement("b"); b.textContent = pair[1]; div.append(small, b); facts.appendChild(div);
    });
    content.appendChild(facts);
    U.$("#detail-note").textContent = U.t("source") + ": Livescore";
    try {
      const data = await U.fetchJSON("https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/summary?event=" + encodeURIComponent(id), {}, 12000);
      const events = data.keyEvents || [];
      if (events.length) {
        const h = document.createElement("h2"); h.textContent = U.t("liveScores"); content.appendChild(h);
        events.slice(0, 30).forEach(event => { const p = document.createElement("p"); p.textContent = (event.clock?.displayValue ? event.clock.displayValue + " · " : "") + (event.text || ""); content.appendChild(p); });
      }
    } catch (e) {}
  }
  function initUI() {
    U.$("#news-sources").addEventListener("click", e => {
      const chip = e.target.closest("[data-source]");
      if (!chip) return;
      const id = chip.dataset.source;
      const source = U.api.sourceById(id);
      if (source && source.type === "homes") { window.NT.app.navigate("homes"); return; }
      if (source && source.type === "cars") { window.NT.app.navigate("cars"); return; }
      state.selected = id; state.visible = 18;
      renderSources(); renderList(); renderScores();
    });
    U.$("#news-search").addEventListener("input", U.debounce(e => { state.query = e.target.value; state.visible = 18; renderList(); }, 180));
    U.$("#news-list").addEventListener("click", e => { const card = e.target.closest("[data-article]"); if (card) openArticle(card.dataset.article); });
    U.$("#news-more").addEventListener("click", () => { state.visible += 20; renderList(); });
    U.$("#refresh-news").addEventListener("click", () => refreshNews(false));
    U.$("#article-view").addEventListener("click", e => { if (e.target.closest("[data-close-article]")) closeDetail(); });
    U.$("#scores-list").addEventListener("click", e => { const card = e.target.closest("[data-score]"); if (card) openScore(card.dataset.score); });
    setInterval(() => { if (U.$("#page-news").classList.contains("active")) fetchScores(); }, 60000);
  }
  window.NT.news = { initUI, loadInitial, refreshNews, renderSources, renderScores, renderList, translateNewItems, state, displayTitle };
})();