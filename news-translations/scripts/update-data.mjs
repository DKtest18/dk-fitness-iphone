import { load } from "cheerio";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(ROOT, "data");
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const SOURCES = [
  { id: "gazeta", name: "Gazeta Express", lang: "en", feed: "https://news.google.com/rss/search?q=site%3Agazetaexpress.com&hl=sq&gl=XK&ceid=XK%3Asq", skipArticle: true },
  { id: "botasot", name: "Bota Sot", lang: "sq", feed: "https://www.botasot.info/rss" },
  { id: "20min", name: "20 Minuten", lang: "de", feed: "https://partner-feeds.20min.ch/rss/20minuten" },
  { id: "bild", name: "BILD", lang: "de", feed: "https://www.bild.de/feed/alles.xml" },
  { id: "telegrafi", name: "Telegrafi", lang: "sq", feed: "https://telegrafi.com/feed/" },
  { id: "blick", name: "Blick", lang: "de", feed: "https://www.blick.ch/rss.xml", userAgent: "curl/8.0" }
];
const clean = value => String(value || "").replace(/\s+/g, " ").trim();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = value => { let h = 2166136261; for (const ch of String(value)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
const absolute = (value, base) => { try { return value ? new URL(value, base).href : ""; } catch { return ""; } };
const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; } };

async function fetchText(url, { timeout = 25000, userAgent = UA } = {}) {
  const response = await fetch(url, { headers: { "User-Agent": userAgent, "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" }, signal: AbortSignal.timeout(timeout), redirect: "follow" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}
async function fetchJson(url, options = {}) {
  const text = await fetchText(url, options);
  return JSON.parse(text);
}
async function fetchArticleHtml(url, source) {
  try { return await fetchText(url, { userAgent: source.userAgent || UA }); }
  catch (error) {
    const proxy = "https://api.allorigins.win/raw?url=" + encodeURIComponent(url);
    return fetchText(proxy, { timeout: 40000 });
  }
}
function blocksFromRoot($, root, baseUrl) {
  if (!root || !root.length) return [];
  root.find("script,style,noscript,svg,button,form,nav,footer,[class*='advert'],[class*='newsletter'],[data-ad]").remove();
  const blocks = [];
  const blocked = new Set();
  root.find("h2,h3,p,li,blockquote,figure,video,iframe,img").each((_, el) => {
    if (blocked.has(el)) return;
    let parent = el.parent;
    while (parent && parent !== root[0]) { if (blocked.has(parent)) return; parent = parent.parent; }
    const tag = (el.tagName || el.name || "").toLowerCase();
    if (tag === "figure") {
      const img = $(el).find("img").first();
      const src = absolute(img.attr("data-src") || img.attr("src") || (img.attr("srcset") || "").split(" ")[0], baseUrl);
      if (src) blocks.push({ t: "img", src, alt: clean(img.attr("alt") || $(el).find("figcaption").text()) });
      $(el).find("*").each((__, n) => blocked.add(n)); blocked.add(el); return;
    }
    if (tag === "img") {
      const src = absolute($(el).attr("data-src") || $(el).attr("data-original") || $(el).attr("src") || ($(el).attr("srcset") || "").split(" ")[0], baseUrl);
      if (src) blocks.push({ t: "img", src, alt: clean($(el).attr("alt")) });
      blocked.add(el); return;
    }
    if (tag === "video") {
      const src = absolute($(el).attr("src") || $(el).find("source").attr("src"), baseUrl);
      if (src) blocks.push({ t: "video", src });
      $(el).find("*").each((__, n) => blocked.add(n)); blocked.add(el); return;
    }
    if (tag === "iframe") {
      const src = $(el).attr("src") || "";
      if (/^https:\/\/(www\.)?(youtube(-nocookie)?\.com|player\.vimeo\.com)\//i.test(src)) blocks.push({ t: "iframe", src });
      blocked.add(el); return;
    }
    const text = clean($(el).text());
    if (text.length < 2) return;
    blocks.push({ t: tag === "h2" ? "h2" : tag === "h3" ? "h3" : tag === "li" ? "li" : "p", x: text });
    $(el).find("*").each((__, n) => blocked.add(n)); blocked.add(el);
  });
  const seen = new Set();
  return blocks.filter(block => {
    if (block.t === "img") return true;
    if (!block.x || seen.has(block.x)) return false;
    seen.add(block.x); return true;
  });
}
function contentBlocks(html, baseUrl) {
  if (!html) return [];
  const $ = load(`<div id="root">${html}</div>`, { decodeEntities: false });
  return blocksFromRoot($, $("#root"), baseUrl);
}
function extractArticle(html, url) {
  const $ = load(html);
  $("script,style,noscript,svg").remove();
  const title = clean($('meta[property="og:title"]').attr("content") || $("h1").first().text());
  const description = clean($('meta[property="og:description"]').attr("content"));
  const image = absolute($('meta[property="og:image"]').attr("content"), url);
  let best = null, bestScore = 0;
  for (const selector of ['[itemprop="articleBody"]', "article", ".article-body", ".article-content", ".story-content", ".entry-content", "main"]) {
    $(selector).each((_, el) => {
      const score = clean($(el).text()).length;
      if (score > bestScore && score > 250) { best = $(el); bestScore = score; }
    });
    if (best && selector !== "main") break;
  }
  if (!best) {
    $("div").each((_, el) => {
      const node = $(el);
      const paragraphs = node.children("p").filter((__, p) => clean($(p).text()).length > 60);
      if (paragraphs.length < 2) return;
      const score = paragraphs.toArray().reduce((sum, p) => sum + clean($(p).text()).length, 0) + clean(node.children("h2").text()).length;
      if (score > bestScore && score > 350) { best = node; bestScore = score; }
    });
  }
  return { title, description, image, blocks: best ? blocksFromRoot($, best, url) : [], textLength: bestScore };
}
function parseFeed(xml, source) {
  const $ = load(xml, { xmlMode: true });
  const items = [];
  $("item").each((_, el) => {
    const item = $(el);
    const title = clean(item.children("title").first().text());
    let link = clean(item.children("link").first().text()) || clean(item.children("guid").first().text());
    if (!title || !link) return;
    link = absolute(link, source.feed);
    let content = "";
    item.children().each((__, child) => { const tag = (child.tagName || child.name || "").toLowerCase(); if (tag === "content:encoded" || (tag === "content" && clean($(child).text()).length > 100)) content = $(child).text(); });
    const description = item.children("description").first().text() || item.children("summary").first().text();
    const blocks = contentBlocks(content, link);
    let image = item.children("media\\:content").attr("url") || item.children("enclosure").attr("url") || "";
    if (!image) { const block = blocks.find(b => b.t === "img"); image = block?.src || ""; }
    if (!image && description) { const $$ = load(description); image = absolute($("img").first().attr("src"), link); }
    if (image.startsWith("http://botasot.infohttp")) image = image.replace("http://botasot.info", "");
    const publishedRaw = clean(item.children("pubDate").first().text() || item.children("published").first().text() || item.children("updated").first().text());
    const date = publishedRaw ? new Date(publishedRaw) : new Date();
    const text = blocks.map(b => b.x || "").join(" ");
    items.push({
      id: `${source.id}-${hash(link)}`, sourceId: source.id, source: source.name, lang: source.lang,
      title: clean(load(`<x>${title}</x>`, { xmlMode: true })("x").text()),
      link, summary: clean(load(`<x>${description}</x>`, { xmlMode: true })("x").text()).slice(0, 360),
      image, published: isNaN(date) ? new Date().toISOString() : date.toISOString(),
      blocks: text.length > 250 ? blocks : undefined
    });
  });
  return items.sort((a, b) => new Date(b.published) - new Date(a.published)).slice(0, 22);
}

const GARTURLREQ_CTX = [["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0];
function googleArticleId(url) {
  try { const parsed = new URL(url); const parts = parsed.pathname.split("/"); if (parsed.hostname === "news.google.com" && ["articles", "read"].includes(parts.at(-2))) return parts.at(-1); } catch {}
  return null;
}
function parseGoogleRows(text) {
  let body = text;
  if (body.includes("\n\n")) body = body.split("\n\n", 2).slice(1).join("\n\n");
  body = body.trimStart();
  if (body.startsWith(")]}'")) body = body.includes("\n") ? body.slice(body.indexOf("\n") + 1) : body.slice(4);
  let rows = JSON.parse(body.trim());
  if (rows?.at(-1)?.[0] === "di" || rows?.at(-1)?.[0] === "e") rows = rows.slice(0, -1);
  const pairs = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) continue;
    let payload = row[2];
    if (row[0] === "wrb.fr" || row[1] === "Fbv4je") {
      if (typeof payload === "string") { try { payload = JSON.parse(payload); } catch { continue; } }
      if (Array.isArray(payload) && payload[0] === "garturlres") {
        const reqId = [...row.slice(3)].reverse().find(x => x != null);
        pairs.push([reqId == null ? null : String(reqId), payload[1]]);
      }
    }
  }
  return pairs;
}
async function decodeGoogleItems(items) {
  const pending = [];
  const results = items.map(() => ({ url: "", image: "" }));
  for (let i = 0; i < items.length; i++) {
    const id = googleArticleId(items[i].link);
    if (!id) continue;
    try {
      const pageUrl = `https://news.google.com/rss/articles/${id}?hl=sq&gl=XK&ceid=${encodeURIComponent("XK:sq")}`;
      const html = await fetchText(pageUrl, { timeout: 20000 });
      const sg = html.match(/data-n-a-sg="([^"]+)"/)?.[1];
      const ts = html.match(/data-n-a-ts="([^"]+)"/)?.[1];
      const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || "";
      if (image) results[i].image = image.replace(/&amp;/g, "&");
      if (sg && ts) pending.push({ index: i, id, ts, sg });
    } catch {}
    await sleep(60);
  }
  if (pending.length) {
    try {
      const envelopes = pending.map((p, i) => ["Fbv4je", JSON.stringify(["garturlreq", GARTURLREQ_CTX, p.id, Number(p.ts) || p.ts, p.sg], null, 0), null, String(i)]);
      const body = "f.req=" + encodeURIComponent(JSON.stringify([envelopes]));
      const response = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" }, body, signal: AbortSignal.timeout(30000) });
      const pairs = parseGoogleRows(await response.text());
      const byId = new Map(pairs.filter(([id]) => id != null).map(([id, url]) => [id, url]));
      pending.forEach((p, i) => { const url = byId.get(String(i)) || pairs[i]?.[1]; if (url) results[p.index].url = url; });
    } catch (error) { console.log("Google-News-Decoder:", error.message); }
  }
  return results;
}

const HOME_CENTERS = [
  { name: "Adligenswil", lat: 47.06521, lon: 8.36124, limit: 220 },
  { name: "Luzern", lat: 47.05017, lon: 8.30931, limit: 70 },
  { name: "Zürich", lat: 47.3769, lon: 8.5417, limit: 70 },
  { name: "Zug", lat: 47.1662, lon: 8.5155, limit: 60 },
  { name: "Bern", lat: 46.948, lon: 7.4474, limit: 60 },
  { name: "Basel", lat: 47.5596, lon: 7.5886, limit: 60 },
  { name: "St. Gallen", lat: 47.4245, lon: 9.3767, limit: 50 },
  { name: "Winterthur", lat: 47.4988, lon: 8.7237, limit: 50 },
  { name: "Aarau", lat: 47.3925, lon: 8.0444, limit: 45 },
  { name: "Thun", lat: 46.758, lon: 7.628, limit: 40 },
  { name: "Lausanne", lat: 46.5197, lon: 6.6323, limit: 50 },
  { name: "Genève", lat: 46.2044, lon: 6.1432, limit: 50 },
  { name: "Lugano", lat: 46.0037, lon: 8.9511, limit: 45 },
  { name: "Chur", lat: 46.8508, lon: 9.532, limit: 40 }
];
function distanceKm(aLat, aLon, bLat, bLon) {
  const rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
async function updateHomes() {
  console.log("Immobilien: Tageskatalog");
  const old = await readJson(path.join(DATA_DIR, "homes.json"), { homes: [] });
  try {
    const pins = new Map();
    for (const center of HOME_CENTERS) {
      const dLat = 0.28;
      const dLon = 0.28 / Math.cos(center.lat * Math.PI / 180);
      for (const offer of ["RENT", "SALE"]) {
        const params = new URLSearchParams({ east: center.lon + dLon, west: center.lon - dLon, north: center.lat + dLat, south: center.lat - dLat, max_count: 400, offer_type: offer });
        try {
          const list = await fetchJson("https://flatfox.ch/api/v1/pin/?" + params, { timeout: 30000 });
          list.map(pin => ({ ...pin, _distance: distanceKm(center.lat, center.lon, pin.latitude, pin.longitude) }))
            .sort((a, b) => a._distance - b._distance)
            .slice(0, center.limit)
            .forEach(pin => { if (!pins.has(pin.pk)) pins.set(pin.pk, pin); });
        } catch (error) { console.log("  ", center.name, offer, error.message); }
        await sleep(80);
      }
    }
    console.log("  ", pins.size, "Inserate werden geladen …");
    const homes = (await mapLimit([...pins.values()], 5, async pin => {
      const data = await fetchJson(`https://flatfox.ch/api/v1/public-listing/?pk=${pin.pk}&expand=images`, { timeout: 20000 });
      const item = data.results?.[0];
      if (!item) return null;
      return {
        pk: item.pk, latitude: item.latitude, longitude: item.longitude,
        offer_type: item.offer_type, object_category: item.object_category, object_type: item.object_type,
        price_display: item.price_display, rent_gross: item.rent_gross, rent_net: item.rent_net,
        number_of_rooms: item.number_of_rooms, surface_living: item.surface_living, surface_property: item.surface_property,
        floor: item.floor, year_built: item.year_built, public_title: item.public_title, pitch_title: item.pitch_title,
        short_title: item.short_title, description: item.description, description_title: item.description_title,
        city: item.city, zipcode: item.zipcode, street: item.street, public_address: item.public_address,
        attributes: item.attributes, agency: item.agency,
        images: (item.images || []).slice(0, 14).map(img => ({ url: img.url, url_thumb_m: img.url_thumb_m, url_listing_search: img.url_listing_search }))
      };
    })).filter(Boolean);
    if (!homes.length) throw new Error("keine Inserate");
    const result = { updated: new Date().toISOString(), centers: HOME_CENTERS.map(({ name, lat, lon }) => ({ name, lat, lon })), homes };
    await writeFile(path.join(DATA_DIR, "homes.json"), JSON.stringify(result));
    console.log("homes.json:", homes.length, "Inserate,", (JSON.stringify(result).length / 1024 / 1024).toFixed(2), "MB");
  } catch (error) {
    console.log("Immobilien-Fehler:", error.message);
    if (!old.homes?.length) await writeFile(path.join(DATA_DIR, "homes.json"), JSON.stringify({ updated: new Date().toISOString(), centers: [], homes: [] }));
  }
}

let translationCache = {};
function cacheKey(text, from, to) { return `${from}:${to}:${hash(text)}`; }
async function googleTranslate(text, from, to) {
  const cached = translationCache[cacheKey(text, from, to)];
  if (cached) return cached;
  const params = new URLSearchParams({ client: "gtx", ie: "UTF-8", oe: "UTF-8", sl: from || "auto", tl: to, dt: "t", q: text });
  let result;
  try {
    const response = await fetch("https://translate.googleapis.com/translate_a/single?" + params, { signal: AbortSignal.timeout(25000) });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!Array.isArray(data?.[0])) throw new Error("Antwort");
    result = data[0].map(part => part[0] || "").join("");
  } catch (error) {
    await sleep(600);
    const response = await fetch("https://translate.googleapis.com/translate_a/single?" + params, { signal: AbortSignal.timeout(25000) });
    const data = await response.json();
    result = data[0].map(part => part[0] || "").join("");
  }
  translationCache[cacheKey(text, from, to)] = result;
  return result;
}
async function translateJoined(texts, from, to) {
  if (!texts.length) return [];
  if (texts.length === 1) return [await googleTranslate(texts[0], from, to)];
  const joined = texts.join("\n\n");
  if (joined.length <= 3500) {
    try {
      const result = await googleTranslate(joined, from, to);
      const parts = result.split(/\n\s*\n/);
      if (parts.length === texts.length) return parts;
    } catch {}
  }
  const out = [];
  for (const text of texts) out.push(await googleTranslate(text, from, to));
  return out;
}
async function translateBlocks(blocks, from, to) {
  const output = blocks.map(block => ({ ...block }));
  const indexes = [], texts = [];
  output.forEach((block, index) => { if (["p", "h2", "h3", "li"].includes(block.t) && block.x) { indexes.push(index); texts.push(block.x); } });
  const translated = [];
  for (let i = 0; i < texts.length; i += 12) translated.push(...await translateJoined(texts.slice(i, i + 12), from, to));
  indexes.forEach((index, i) => { if (translated[i]) output[index].x = translated[i]; });
  return output;
}

async function updateNews() {
  const old = await readJson(path.join(DATA_DIR, "news.json"), { items: [] });
  const oldItems = old.items || [];
  const all = [];
  for (const source of SOURCES) {
    console.log("News:", source.name);
    let items = [];
    try {
      const xml = await fetchText(source.feed, { userAgent: source.userAgent || UA, timeout: 35000 });
      items = parseFeed(xml, source);
      console.log("  ", items.length, "Einträge");
      if (source.id === "gazeta" && items.length) {
        const decoded = await decodeGoogleItems(items);
        items.forEach((item, i) => {
          if (decoded[i].url) item.link = decoded[i].url;
          if (decoded[i].image) item.image = decoded[i].image;
        });
      }
    } catch (error) {
      console.log("  Feed-Fehler:", error.message);
      items = oldItems.filter(item => item.sourceId === source.id);
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.blocks && !source.skipArticle && i < 8) {
        try {
          const article = extractArticle(await fetchArticleHtml(item.link, source), item.link);
          if (article.blocks.length) {
            item.blocks = article.blocks;
            if (!item.image && article.image) item.image = article.image;
            if (!item.summary && article.description) item.summary = article.description.slice(0, 360);
          }
        } catch (error) { console.log("  Artikel:", error.message); }
      }
      all.push(item);
    }
    if (items.length < 4) {
      const fallback = oldItems.filter(item => item.sourceId === source.id && !items.some(x => x.id === item.id));
      all.push(...fallback);
    }
  }
  for (const item of all) {
    if (item.lang === "sq") continue;
    try {
      const [title, summary] = await translateJoined([item.title, item.summary || item.title], item.lang, "sq");
      item.titleSq = title;
      item.summarySq = summary;
      if (item.blocks && item.blocks.length) item.blocksSq = await translateBlocks(item.blocks, item.lang, "sq");
    } catch (error) { console.log("Übersetzung:", error.message); }
  }
  const unique = new Map();
  all.forEach(item => { if (!unique.has(item.id)) unique.set(item.id, item); });
  const items = [...unique.values()].sort((a, b) => new Date(b.published) - new Date(a.published));
  const result = { updated: new Date().toISOString(), sources: SOURCES.map(s => ({ id: s.id, name: s.name })), items };
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(path.join(DATA_DIR, "news.json"), JSON.stringify(result));
  console.log("news.json:", items.length, "Artikel,", (JSON.stringify(result).length / 1024 / 1024).toFixed(2), "MB");
}

async function mapLimit(list, limit, worker) {
  const results = new Array(list.length);
  let cursor = 0;
  async function run() {
    while (cursor < list.length) {
      const index = cursor++;
      try { results[index] = await worker(list[index], index); } catch { results[index] = null; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
  return results;
}
async function updateCars() {
  console.log("AutoScout24: Katalog");
  const old = await readJson(path.join(DATA_DIR, "cars.json"), { cars: [] });
  try {
    const makes = await fetchJson("https://api.autoscout24.ch/v1/makes?vehicleCategory=car");
    const popular = ["vw", "bmw", "mercedes-benz", "audi", "toyota", "skoda", "renault", "peugeot", "ford", "volvo"];
    const searches = [];
    for (let page = 0; page < 3; page++) searches.push({ page, body: { query: { vehicleCategories: ["car"] }, pagination: { page, size: 20 }, sort: [{ order: "DESC", type: "CREATED_DATE" }] } });
    for (const key of popular) {
      if (!makes.some(make => make.key === key)) continue;
      for (let page = 0; page < 2; page++) searches.push({ page, body: { query: { vehicleCategories: ["car"], makeModelVersions: [{ makeKey: key }] }, pagination: { page, size: 20 }, sort: [{ order: "DESC", type: "CREATED_DATE" }] } });
    }
    const pages = [];
    for (const search of searches) {
      try {
        const response = await fetch("https://api.autoscout24.ch/v1/listings/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(search.body), signal: AbortSignal.timeout(25000) });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const data = await response.json();
        pages.push(...(data.content || []));
      } catch (error) { console.log("  Seite:", error.message); }
      await sleep(80);
    }
    const unique = new Map();
    pages.forEach(car => unique.set(car.id, car));
    const summaries = [...unique.values()];
    console.log("  ", summaries.length, "Fahrzeuge, Details werden geladen …");
    const sellerCache = new Map();
    const cars = (await mapLimit(summaries, 4, async summary => {
      const detail = await fetchJson(`https://api.autoscout24.ch/v1/listings/${summary.id}`, { timeout: 20000 });
      const sellerId = summary.seller?.id || detail.sellerId;
      let seller = null;
      if (sellerId) {
        if (!sellerCache.has(sellerId)) {
          try { sellerCache.set(sellerId, await fetchJson(`https://api.autoscout24.ch/v1/sellers/${sellerId}`, { timeout: 15000 })); }
          catch { sellerCache.set(sellerId, null); }
        }
        const data = sellerCache.get(sellerId);
        if (data) seller = { name: data.name, city: data.city, zipCode: data.zipCode, phone: data.phone || data.phoneNumber || data.phones?.[0]?.number || null };
      }
      return {
        id: summary.id, make: summary.make, model: summary.model, versionFullName: summary.versionFullName,
        price: summary.price, previousPrice: summary.previousPrice, mileage: summary.mileage,
        firstRegistrationYear: summary.firstRegistrationYear, firstRegistrationDate: summary.firstRegistrationDate,
        fuelType: summary.fuelType, transmissionType: summary.transmissionType, horsePower: summary.horsePower,
        kiloWatts: summary.kiloWatts, bodyType: detail.bodyType, bodyColor: detail.bodyColor,
        doors: detail.doors, seats: detail.seats, conditionType: summary.conditionType,
        cubicCapacity: detail.cubicCapacity, driveType: detail.driveType, emissionStandard: detail.emissionStandard,
        consumption: detail.consumption, description: detail.description || summary.teaser || "",
        images: (detail.images || summary.images || []).slice(0, 16),
        seller: seller || summary.seller || null, createdDate: summary.createdDate, lastModifiedDate: summary.lastModifiedDate
      };
    })).filter(Boolean);
    if (!cars.length) throw new Error("keine Fahrzeuge");
    const result = { updated: new Date().toISOString(), makes: makes.map(m => ({ id: m.id, key: m.key, name: m.name })), cars };
    await writeFile(path.join(DATA_DIR, "cars.json"), JSON.stringify(result));
    console.log("cars.json:", cars.length, "Fahrzeuge,", (JSON.stringify(result).length / 1024 / 1024).toFixed(2), "MB");
  } catch (error) {
    console.log("AutoScout-Fehler:", error.message);
    if (!old.cars?.length) {
      await writeFile(path.join(DATA_DIR, "cars.json"), JSON.stringify({ updated: new Date().toISOString(), makes: [], cars: [] }));
    }
  }
}

await mkdir(DATA_DIR, { recursive: true });
translationCache = await readJson(path.join(DATA_DIR, "translation-cache.json"), {});
await updateNews();
await updateCars();
await updateHomes();
const entries = Object.entries(translationCache);
const trimmed = Object.fromEntries(entries.slice(Math.max(0, entries.length - 4000)));
await writeFile(path.join(DATA_DIR, "translation-cache.json"), JSON.stringify(trimmed));
console.log("Fertig.");