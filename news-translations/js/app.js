(function () {
  "use strict";
  const U = window.NT;
  const app = {
    current: "news",
    navigate(page, push) {
      const section = U.$("#page-" + page);
      if (!section) return;
      U.$$(".page").forEach(p => p.classList.toggle("active", p === section));
      U.$$(".tab").forEach(tab => tab.classList.toggle("active", tab.dataset.page === page));
      this.current = page;
      window.scrollTo({ top: 0, behavior: "auto" });
      if (page === "news" && !U.news.state.items.length) U.news.loadInitial();
      if (page === "settings") renderSources();
      if (page === "homes") U.market.ensureHomes();
      if (page === "cars") U.market.loadCars();
    }
  };
  window.NT.app = app;

  function applyLanguage(lang) {
    window.NT_I18N.set(lang);
    U.localSet("language", lang);
    U.NT_I18N_APPLY();
    U.news.renderSources();
    U.news.renderList();
    U.news.translateNewItems();
    U.weather.tick();
    U.weather.loadWeather(null);
    U.translate.renderHistory();
    const source = U.$("#translate-source"), target = U.$("#translate-target");
    const from = source.value, to = target.value;
    U.translate.fillLanguageSelects(source, target);
    if (from) source.value = from;
    if (to) target.value = to;
    U.market.renderCars();
    renderSources();
    U.$$("#language-switch button").forEach(b => b.classList.toggle("selected", b.dataset.lang === lang));
  }
  U.NT_I18N_APPLY = function () {
    window.NT_I18N.apply(document);
    document.title = "News & Translations";
  };
  function renderSources() {
    const container = U.$("#settings-sources");
    if (!container) return;
    container.innerHTML = U.api.allSources().map(source => {
      const enabled = U.api.sourceEnabled(source.id);
      const type = source.type === "rss" ? (source.custom ? U.t("customSource") : "RSS") : source.type === "scores" ? U.t("livescore") : source.type === "homes" ? U.t("newHome") : U.t("autoScout");
      return '<div class="source-setting"><div class="source-name"><b>' + U.escapeHtml(source.name) + '</b><small>' + U.escapeHtml(type) + '</small></div>' + (source.custom ? '<button class="remove-source" data-remove-source="' + U.escapeHtml(source.id) + '" aria-label="' + U.escapeHtml(U.t("delete")) + '">' + U.icon("trash") + '</button>' : '') + '<label class="switch"><input type="checkbox" data-source-toggle="' + U.escapeHtml(source.id) + '" ' + (enabled ? "checked" : "") + ' aria-label="' + U.escapeHtml(source.name) + '"><span></span></label></div>';
    }).join("");
  }
  function initSettings() {
    const lang = U.localGet("language", "sq");
    U.$$("#language-switch button").forEach(button => {
      button.classList.toggle("selected", button.dataset.lang === lang);
      button.addEventListener("click", () => applyLanguage(button.dataset.lang));
    });
    U.$("#settings-sources").addEventListener("change", e => {
      const input = e.target.closest("[data-source-toggle]");
      if (!input) return;
      U.api.setSourceEnabled(input.dataset.sourceToggle, input.checked);
      U.news.renderSources();
      U.news.renderList();
      U.news.renderScores();
    });
    U.$("#settings-sources").addEventListener("click", e => {
      const button = e.target.closest("[data-remove-source]");
      if (!button) return;
      U.api.removeCustomSource(button.dataset.removeSource);
      renderSources();
      U.news.renderSources();
      U.news.renderList();
      U.news.renderScores();
    });
    U.$("#add-source-form").addEventListener("submit", async e => {
      e.preventDefault();
      const name = U.$("#new-source-name").value;
      const url = U.$("#new-source-url").value.trim();
      const status = U.$("#add-source-status");
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new Error("URL");
        U.setStatus(status, U.t("loading"));
        const source = U.api.addCustomSource(name, parsed.href);
        if (!source) throw new Error("doppelt");
        U.api.setSourceEnabled(source.id, true);
        U.setStatus(status, U.t("sourceAdded"));
        U.$("#new-source-name").value = ""; U.$("#new-source-url").value = "";
        renderSources(); U.news.renderSources();
        U.api.fetchSource(source).then(items => {
          if (items.length) { U.news.state.items = U.news.state.items.concat(items); U.news.state.items.sort((a, b) => new Date(b.published) - new Date(a.published)); U.news.renderList(); U.news.translateNewItems(); }
        }).catch(() => {});
      } catch (err) { U.setStatus(status, U.t("sourceInvalid"), true); }
    });
    U.$("#update-app").addEventListener("click", async () => {
      const status = U.$("#update-status");
      U.setStatus(status, U.t("updateStarted"));
      await Promise.allSettled([U.news.refreshNews(true), U.market.loadCars(), U.weather.loadWeather(null), U.weather.updateHeader()]);
      U.setStatus(status, navigator.onLine ? U.t("updateDone") : U.t("newsOffline"), !navigator.onLine);
    });
    U.$("#clear-cache").addEventListener("click", async () => {
      await U.DB.clear();
      U.localRemove("history");
      U.translate.renderHistory();
      U.setStatus(U.$("#update-status"), U.t("cacheCleared"));
    });
    renderSources();
  }
  function initNavigation() {
    U.$$(".tab").forEach(tab => tab.addEventListener("click", () => app.navigate(tab.dataset.page)));
    window.addEventListener("online", () => { U.$("#news-status").textContent = ""; });
    window.addEventListener("offline", () => { U.setStatus(U.$("#news-status"), U.t("newsOffline"), true); });
  }
  async function init() {
    const lang = U.localGet("language", "sq");
    window.NT_I18N.set(lang);
    U.NT_I18N_APPLY();
    initNavigation();
    U.translate.initUI();
    U.news.initUI();
    U.weather.initUI();
    U.market.initUI();
    initSettings();
    U.NT_I18N_APPLY();
    await U.news.loadInitial();
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      try { await navigator.serviceWorker.register("sw.js"); } catch (e) {}
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();