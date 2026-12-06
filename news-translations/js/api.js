(function () {
  "use strict";
  const U = window.NT;
  const DEFAULT_SOURCES = [
    { id: "gazeta", name: "Gazeta Express", lang: "en", type: "rss", feed: "https://news.google.com/rss/search?q=site%3Agazetaexpress.com&hl=sq&gl=XK&ceid=XK%3Asq", note: "Gazeta Express" },
    { id: "botasot", name: "Bota Sot", lang: "sq", type: "rss", feed: "https://www.botasot.info/rss" },
    { id: "20min", name: "20 Minuten", lang: "de", type: "rss", feed: "https://partner-feeds.20min.ch/rss/20minuten" },
    { id: "bild", name: "BILD", lang: "de", type: "rss", feed: "https://www.bild.de/feed/alles.xml" },
    { id: "telegrafi", name: "Telegrafi", lang: "sq", type: "rss", feed: "https://telegrafi.com/feed/" },
    { id: "blick", name: "Blick", lang: "de", type: "rss", feed: "https://www.blick.ch/rss.xml" },
    { id: "livescore", name: "Livescore", lang: "en", type: "scores" },
    { id: "newhome", name: "Newhome · Immobilien", lang: "de", type: "homes" },
    { id: "autoscout", name: "AutoScout24", lang: "de", type: "cars" }
  ];
  function customSources() { return U.localGet("customSources", []); }
  function sourceEnabled(id) {
    const prefs = U.localGet("sourcePrefs", {});
    return prefs[id] !== false;
  }
  function setSourceEnabled(id, enabled) {
    const prefs = U.localGet("sourcePrefs", {});
    prefs[id] = !!enabled;
    U.localSet("sourcePrefs", prefs);
  }
  function addCustomSource(name, feed) {
    const list = customSources();
    const id = "custom-" + U.hash(feed);
    if (list.some(s => s.id === id)) return null;
    const source = { id, name: U.cleanText(name).slice(0, 40), lang: "auto", type: "rss", feed, custom: true };
    list.push(source);
    U.localSet("customSources", list);
    return source;
  }
  function removeCustomSource(id) { U.localSet("customSources", customSources().filter(s => s.id !== id)); }
  function allSources() { return DEFAULT_SOURCES.concat(customSources()); }
  function enabledSources() { return allSources().filter(s => sourceEnabled(s.id)); }
  function sourceById(id) { return allSources().find(s => s.id === id); }

  async function fetchTextDirect(url, ms) {
    const response = await U.fetchWithTimeout(url, { headers: { "Accept": "application/rss+xml, application/xml, text/xml, text/html, */*" } }, ms || 12000);
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.text();
  }
  async function fetchTextProxy(url, ms) {
    const proxy = "https://api.allorigins.win/raw?url=" + encodeURIComponent(url);
    const response = await U.fetchWithTimeout(proxy, {}, ms || 30000);
    if (!response.ok) throw new Error("Proxy HTTP " + response.status);
    return response.text();
  }
  async function fetchFeedText(url) {
    const errors = [];
    try {
      const text = await fetchTextDirect(url, 10000);
      if (/<rss|<feed|<channel/i.test(text)) return text;
      errors.push("Kein RSS");
    } catch (e) { errors.push(e.message); }
    try { return await fetchTextProxy(url, 30000); }
    catch (e) { errors.push(e.message); throw new Error(errors.join(" · ")); }
  }
  function localName(el) { return (el.localName || el.nodeName || "").toLowerCase().replace(/^.*:/, ""); }
  function child(el, name) {
    name = name.toLowerCase();
    for (let i = 0; i < el.children.length; i++) if (localName(el.children[i]) === name) return el.children[i];
    return null;
  }
  function childText(el, names) {
    for (const name of names) { const node = child(el, name); if (node) { const text = U.cleanText(node.textContent); if (text) return text; } }
    return "";
  }
  function absoluteUrl(value, base) {
    if (!value) return "";
    try { return new URL(value, base).href; } catch (e) { return value; }
  }
  function stripHtml(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    return U.cleanText(doc.body.textContent || "");
  }
  function blocksFromHtml(html, baseUrl) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    return blocksFromNode(doc.body, baseUrl);
  }
  function blocksFromNode(root, baseUrl) {
    if (!root) return [];
    const blocks = [];
    const blocked = new Set();
    root.querySelectorAll("script,style,noscript,svg,button,form,nav,footer,[class*='advert'],[class*='newsletter'],[data-ad]").forEach(el => el.remove());
    const nodes = Array.from(root.querySelectorAll("h2,h3,p,li,blockquote,figure,video,iframe,img"));
    for (const el of nodes) {
      if (blocked.has(el)) continue;
      let ancestor = el.parentElement;
      let skip = false;
      while (ancestor && ancestor !== root) { if (blocked.has(ancestor)) { skip = true; break; } ancestor = ancestor.parentElement; }
      if (skip) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === "figure") {
        const img = el.querySelector("img");
        if (img) {
          const src = imageSource(img, baseUrl);
          if (src) blocks.push({ t: "img", src, alt: U.cleanText(img.getAttribute("alt") || el.querySelector("figcaption")?.textContent || "") });
        }
        el.querySelectorAll("*").forEach(n => blocked.add(n)); blocked.add(el); continue;
      }
      if (tag === "img") {
        const src = imageSource(el, baseUrl);
        if (src) blocks.push({ t: "img", src, alt: U.cleanText(el.getAttribute("alt") || "") });
        blocked.add(el); continue;
      }
      if (tag === "video") {
        const src = el.getAttribute("src") || el.querySelector("source")?.getAttribute("src");
        if (src && /^https?:/.test(absoluteUrl(src, baseUrl))) blocks.push({ t: "video", src: absoluteUrl(src, baseUrl) });
        el.querySelectorAll("*").forEach(n => blocked.add(n)); blocked.add(el); continue;
      }
      if (tag === "iframe") {
        const src = el.getAttribute("src") || "";
        if (/^https:\/\/(www\.)?(youtube(-nocookie)?\.com|player\.vimeo\.com)\//i.test(src)) blocks.push({ t: "iframe", src });
        blocked.add(el); continue;
      }
      const text = U.cleanText(el.textContent);
      if (!text || text.length < 2) continue;
      const type = tag === "h2" ? "h2" : tag === "h3" ? "h3" : tag === "li" ? "li" : "p";
      blocks.push({ t: type, x: text });
      el.querySelectorAll("*").forEach(n => blocked.add(n)); blocked.add(el);
    }
    if (!blocks.length) {
      const text = U.cleanText(root.textContent);
      if (text) text.split(/\n+/).map(U.cleanText).filter(s => s.length > 1).forEach(x => blocks.push({ t: "p", x }));
    }
    const seenText = new Set();
    return blocks.filter(b => {
      if (b.t === "img") return true;
      if (!b.x || seenText.has(b.x)) return false;
      seenText.add(b.x); return true;
    });
  }
  function imageSource(img, base) {
    const raw = img.getAttribute("data-src") || img.getAttribute("data-original") || img.getAttribute("data-lazy-src") || img.getAttribute("src") || (img.getAttribute("srcset") || "").split(" ")[0];
    if (!raw || /^data:/.test(raw)) return "";
    return absoluteUrl(raw, base);
  }
  function parseFeed(xml, source) {
    const doc = new DOMParser().parseFromString(xml, "text/xml");
    let entries = Array.from(doc.getElementsByTagName("item"));
    if (!entries.length) entries = Array.from(doc.getElementsByTagName("entry"));
    const items = [];
    for (const entry of entries) {
      const title = childText(entry, ["title"]);
      let link = childText(entry, ["link", "guid"]);
      const linkNode = child(entry, "link");
      if (linkNode && linkNode.getAttribute("href")) link = linkNode.getAttribute("href");
      if (!title || !link) continue;
      link = absoluteUrl(link, source.feed);
      const descriptionHtml = childText(entry, ["description", "summary", "subtitle"]);
      let contentHtml = "";
      for (let i = 0; i < entry.children.length; i++) {
        const el = entry.children[i];
        if (localName(el) === "encoded" || (localName(el) === "content" && (el.textContent || "").length > 100)) contentHtml = el.textContent;
      }
      const blocks = contentHtml ? blocksFromHtml(contentHtml, link) : [];
      let image = "";
      const media = entry.getElementsByTagName("media:content")[0] || entry.getElementsByTagName("content")[0];
      const enclosure = entry.getElementsByTagName("enclosure")[0];
      if (media && media.getAttribute("url")) image = media.getAttribute("url");
      else if (enclosure && (enclosure.getAttribute("type") || "").startsWith("image")) image = enclosure.getAttribute("url");
      if (!image) { const first = blocks.find(b => b.t === "img"); if (first) image = first.src; }
      if (!image) {
        const tmp = new DOMParser().parseFromString(descriptionHtml, "text/html");
        const img = tmp.querySelector("img");
        if (img) image = absoluteUrl(img.getAttribute("src") || "", link);
      }
      if (image.startsWith("http://botasot.infohttp")) image = image.replace("http://botasot.info", "");
      const published = childText(entry, ["pubdate", "published", "updated", "date"]);
      const date = published ? new Date(published) : new Date();
      items.push({
        id: source.id + "-" + U.hash(link),
        sourceId: source.id,
        source: source.name,
        lang: source.lang,
        title: stripHtml(title),
        link,
        summary: U.truncate(stripHtml(descriptionHtml), 360),
        image: image || "",
        published: isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
        blocks: blocks.length && blocks.map(b => b.x || "").join(" ").length > 250 ? blocks : undefined
      });
    }
    return items.sort((a, b) => new Date(b.published) - new Date(a.published));
  }
  async function fetchSource(source) {
    if (source.type !== "rss") return [];
    const xml = await fetchFeedText(source.feed);
    return parseFeed(xml, source);
  }
  function extractArticle(html, url) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("script,style,noscript,svg").forEach(el => el.remove());
    const title = doc.querySelector('meta[property="og:title"]')?.getAttribute("content") || doc.querySelector("h1")?.textContent || "";
    const description = doc.querySelector('meta[property="og:description"]')?.getAttribute("content") || "";
    const image = absoluteUrl(doc.querySelector('meta[property="og:image"]')?.getAttribute("content") || "", url);
    const selectors = ["[itemprop='articleBody']", "article", ".article-body", ".article-content", ".story-content", ".entry-content", "main"];
    let best = null, bestScore = 0;
    for (const selector of selectors) {
      doc.querySelectorAll(selector).forEach(el => {
        const score = U.cleanText(el.textContent).length;
        if (score > bestScore && score > 250) { best = el; bestScore = score; }
      });
      if (best && selector !== "main") break;
    }
    if (!best) {
      doc.querySelectorAll("div").forEach(el => {
        const paragraphs = Array.from(el.children).filter(child => child.tagName === "P" && U.cleanText(child.textContent).length > 60);
        if (paragraphs.length < 2) return;
        const score = paragraphs.reduce((sum, p) => sum + U.cleanText(p.textContent).length, 0);
        if (score > bestScore && score > 350) { best = el; bestScore = score; }
      });
    }
    const blocks = best ? blocksFromNode(best, url) : [];
    return { title: U.cleanText(title), description: U.cleanText(description), image, blocks, textLength: bestScore };
  }
  async function fetchArticle(url) {
    let html = "";
    try { html = await fetchTextDirect(url, 12000); }
    catch (e) { html = await fetchTextProxy(url, 30000); }
    return extractArticle(html, url);
  }
  async function getDailyNews() {
    try { return await U.fetchJSON("data/news.json", {}, 12000); }
    catch (e) { return { items: [], updated: null }; }
  }
  async function getCarData() {
    try { return await U.fetchJSON("data/cars.json", {}, 15000); }
    catch (e) { return { cars: [], makes: [], updated: null }; }
  }
  window.NT.api = { DEFAULT_SOURCES, allSources, enabledSources, sourceById, sourceEnabled, setSourceEnabled, addCustomSource, removeCustomSource, fetchSource, fetchArticle, getDailyNews, getCarData, fetchTextDirect, fetchTextProxy, blocksFromHtml, stripHtml, absoluteUrl };
})();