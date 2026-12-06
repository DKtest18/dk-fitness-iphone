(function () {
  "use strict";
  const U = window.NT;
  const homes = { offer: "RENT", pins: [], details: [], cursor: 0, center: null, loading: false };
  const carsState = { cars: [], makes: [], filtered: [], visible: 18, updated: null };

  function haversine(aLat, aLon, bLat, bLon) {
    const rad = Math.PI / 180;
    const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }
  function homeImage(item, thumb) {
    const image = (item.images || []).find(img => img.pk === item.cover_image) || (item.images || [])[0];
    if (!image) return "";
    const path = thumb ? (image.url_listing_search || image.url_thumb_m || image.url) : (image.url_thumb_m || image.url);
    return path ? "https://flatfox.ch" + path : "";
  }
  function homeTitle(item) { return U.cleanText(item.public_title || item.pitch_title || item.short_title || item.city || "Immobilie"); }
  function homePrice(item) {
    const value = item.price_display || item.rent_gross || item.rent_net;
    return U.formatMoney(value) + (item.offer_type === "RENT" ? " / " + U.t("month") : "");
  }
  function homeCard(item) {
    const image = homeImage(item, true);
    return '<button class="listing-card" data-home="' + item.pk + '">' + (image ? '<div class="card-image-wrap">' + U.imageTag(image, homeTitle(item), "card-image") + '</div>' : '<div class="card-image-wrap"><div class="card-image-placeholder">' + U.icon("home") + '</div></div>') + '<div class="card-body"><h3>' + U.escapeHtml(homeTitle(item)) + '</h3><div class="price">' + U.escapeHtml(homePrice(item)) + '</div><div class="facts"><span>' + U.escapeHtml(item.number_of_rooms || "–") + ' ' + U.escapeHtml(U.t("rooms")) + '</span>' + (item.surface_living ? '<span>' + U.escapeHtml(item.surface_living) + ' m²</span>' : "") + '</div><div class="location">' + U.escapeHtml(item.public_address || ((item.zipcode || "") + " " + (item.city || ""))) + (item._distance ? ' · ' + item._distance.toFixed(1) + ' km' : "") + '</div></div></button>';
  }
  function renderHomes() {
    const list = U.$("#homes-list");
    U.$("#homes-count").textContent = homes.details.length ? "(" + homes.details.length + ")" : "";
    list.innerHTML = homes.details.length ? homes.details.map(homeCard).join("") : U.emptyState(U.t("noHomes"));
    list.querySelectorAll("img").forEach(img => img.addEventListener("error", () => { img.closest(".card-image-wrap").innerHTML = '<div class="card-image-placeholder">' + U.icon("home") + '</div>'; }));
    U.$("#homes-more").hidden = homes.cursor >= homes.pins.length;
  }
  async function fetchHome(pin) {
    const cached = await U.DB.get("kv", "home:" + pin.pk);
    if (cached) return cached;
    const data = await U.fetchJSON("https://flatfox.ch/api/v1/public-listing/?pk=" + pin.pk + "&expand=images", {}, 15000);
    const item = (data.results || [])[0];
    if (!item) throw new Error("nicht gefunden");
    item._distance = pin._distance;
    U.DB.set("kv", "home:" + pin.pk, item);
    return item;
  }
  async function loadHomeBatch() {
    if (homes.loading || homes.cursor >= homes.pins.length) return;
    homes.loading = true;
    const status = U.$("#homes-status");
    U.setStatus(status, U.t("homesLoading"));
    const batch = homes.pins.slice(homes.cursor, homes.cursor + 24);
    homes.cursor += batch.length;
    const results = await Promise.allSettled(batch.map(fetchHome));
    const minRooms = Number(U.$("#home-rooms-min").value) || 0;
    const maxPrice = Number(U.$("#home-price-max").value) || Infinity;
    results.forEach(result => {
      if (result.status !== "fulfilled") return;
      const item = result.value;
      const rooms = Number(item.number_of_rooms) || 0;
      const price = Number(item.price_display || item.rent_gross || item.rent_net) || 0;
      if (rooms < minRooms) return;
      if (price && price > maxPrice) return;
      homes.details.push(item);
    });
    homes.details.sort((a, b) => (a._distance || 0) - (b._distance || 0));
    renderHomes();
    U.setStatus(status, homes.details.length ? "" : U.t("noHomes"));
    homes.loading = false;
  }
  async function searchHomes() {
    const status = U.$("#homes-status");
    homes.details = []; homes.pins = []; homes.cursor = 0;
    renderHomes();
    U.setStatus(status, U.t("homesLoading"));
    U.$("#home-detail").hidden = true;
    U.$("#page-homes").classList.remove("reading");
    try {
      const region = U.$("#home-region").value.trim() || "Adligenswil";
      const place = await U.weather.searchPlace ? await U.weather.searchPlace(region) : { latitude: 47.06521, longitude: 8.36124, name: region };
      homes.center = place;
      const radius = Math.max(1, Math.min(100, Number(U.$("#home-radius").value) || 15));
      const dLat = radius / 111;
      const dLon = radius / (111 * Math.cos(place.latitude * Math.PI / 180));
      const params = new URLSearchParams({
        east: place.longitude + dLon, west: place.longitude - dLon,
        north: place.latitude + dLat, south: place.latitude - dLat,
        max_count: 400, offer_type: homes.offer
      });
      const maxPrice = Number(U.$("#home-price-max").value) || 0;
      if (maxPrice) params.set("max_price", maxPrice);
      const pins = await U.fetchJSON("https://flatfox.ch/api/v1/pin/?" + params.toString(), {}, 20000);
      homes.pins = pins.map(pin => Object.assign(pin, { _distance: haversine(place.latitude, place.longitude, pin.latitude, pin.longitude) }))
        .filter(pin => pin._distance <= radius * 1.12)
        .sort((a, b) => a._distance - b._distance);
      if (!homes.pins.length) { U.setStatus(status, U.t("noHomes")); renderHomes(); return; }
      await loadHomeBatch();
    } catch (e) { U.setStatus(status, U.t("homesFailed"), true); }
  }
  async function openHome(pk) {
    const item = homes.details.find(h => String(h.pk) === String(pk));
    if (!item) return;
    U.$("#page-homes").classList.add("reading");
    const view = U.$("#home-detail");
    view.hidden = false;
    const images = (item.images || []).slice(0, 20).map(img => "https://flatfox.ch" + (img.url_thumb_m || img.url));
    const title = homeTitle(item);
    view.innerHTML = '<button class="back-button" data-close-home>' + U.icon("back") + '<span>' + U.escapeHtml(U.t("back")) + '</span></button>' + (images.length ? '<div class="detail-gallery">' + images.map(src => U.imageTag(src, title)).join("") + '</div>' : "") + '<h1 class="detail-title"></h1><p class="detail-price">' + U.escapeHtml(homePrice(item)) + '</p><div class="detail-facts">' +
      [[U.t("rooms"), item.number_of_rooms], [U.t("livingArea"), item.surface_living ? item.surface_living + " m²" : null], [U.t("propertyArea"), item.surface_property ? item.surface_property + " m²" : null], [U.t("floor"), item.floor], [U.t("yearBuilt"), item.year_built], [U.t("distance"), item._distance ? item._distance.toFixed(1) + " km" : null]].filter(x => x[1] != null && x[1] !== "").map(x => '<div class="fact"><small>' + U.escapeHtml(x[0]) + '</small><b>' + U.escapeHtml(String(x[1])) + '</b></div>').join("") + '</div>' +
      '<div class="contact-card"><h3>' + U.escapeHtml(U.t("contact")) + '</h3><p>' + U.escapeHtml(item.agency?.name || U.t("agency")) + (item.agency?.street ? '<br>' + U.escapeHtml(item.agency.street + ", " + (item.agency.zipcode || "") + " " + (item.agency.city || "")) : "") + '</p><p>' + U.escapeHtml(U.t("noPhone")) + '</p></div>' +
      '<div class="section-title"><h2>' + U.escapeHtml(U.t("description")) + '</h2></div><div class="detail-description" id="home-description"></div><p class="source-note">' + U.escapeHtml(U.t("source")) + ': Flatfox · Newhome/Immobilien</p>';
    view.querySelector(".detail-title").textContent = title;
    U.$("#home-description").textContent = item.description || item.pitch_title || U.t("notAvailable");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (window.NT_I18N.lang === "sq") {
      try {
        const translated = await window.NT.translate.translateLong(item.description || item.pitch_title || "", "auto", "sq");
        if (translated && U.$("#home-description")) U.$("#home-description").textContent = translated;
      } catch (e) {}
    }
  }
  function closeHome() { U.$("#page-homes").classList.remove("reading"); U.$("#home-detail").hidden = true; }

  function carImage(car, large) {
    const img = (car.images || [])[0];
    return img ? "https://listing-images.autoscout24.ch/" + img.key + "?w=" + (large ? 1000 : 480) : "";
  }
  function carTitle(car) { return U.cleanText([car.make?.name, car.model?.name, car.versionFullName].filter(Boolean).join(" ")); }
  function carPrice(car) { return U.formatMoney(car.price); }
  function carCard(car) {
    const image = carImage(car, false);
    return '<button class="listing-card" data-car="' + car.id + '">' + (image ? '<div class="card-image-wrap">' + U.imageTag(image, carTitle(car), "card-image") + '</div>' : '<div class="card-image-wrap"><div class="card-image-placeholder">' + U.icon("car") + '</div></div>') + '<div class="card-body"><h3>' + U.escapeHtml(carTitle(car)) + '</h3><div class="price">' + U.escapeHtml(carPrice(car)) + '</div><div class="facts"><span>' + U.escapeHtml(car.firstRegistrationYear || "–") + '</span><span>' + U.escapeHtml(U.formatNumber(car.mileage)) + ' km</span>' + (car.horsePower ? '<span>' + car.horsePower + ' PS</span>' : "") + '</div><div class="location">' + U.escapeHtml(car.seller?.city || car.fuelType || "") + '</div></div></button>';
  }
  function filteredCars() {
    const make = U.$("#car-make").value;
    const query = U.$("#car-query").value.trim().toLowerCase();
    const year = Number(U.$("#car-year-min").value) || 0;
    const price = Number(U.$("#car-price-max").value) || Infinity;
    const km = Number(U.$("#car-km-max").value) || Infinity;
    const fuel = U.$("#car-fuel").value;
    return carsState.cars.filter(car => {
      if (make && car.make?.key !== make) return false;
      if (query && !carTitle(car).toLowerCase().includes(query) && !(car.description || "").toLowerCase().includes(query)) return false;
      if (year && (car.firstRegistrationYear || 0) < year) return false;
      if (price !== Infinity && car.price != null && Number(car.price) > price) return false;
      if (km !== Infinity && (car.mileage || 0) > km) return false;
      if (fuel && !(car.fuelType || "").toLowerCase().includes(fuel)) return false;
      return true;
    });
  }
  function renderCars() {
    carsState.filtered = filteredCars();
    const list = U.$("#cars-list");
    U.$("#cars-count").textContent = "(" + carsState.filtered.length + ")";
    U.$("#cars-updated").textContent = carsState.updated ? U.t("updated") + ": " + U.formatDate(new Date(carsState.updated), window.NT_I18N.lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const shown = carsState.filtered.slice(0, carsState.visible);
    list.innerHTML = shown.length ? shown.map(carCard).join("") : U.emptyState(U.t("noCars"));
    list.querySelectorAll("img").forEach(img => img.addEventListener("error", () => { img.closest(".card-image-wrap").innerHTML = '<div class="card-image-placeholder">' + U.icon("car") + '</div>'; }));
    U.$("#cars-more").hidden = carsState.filtered.length <= carsState.visible;
  }
  async function loadCars() {
    U.setStatus(U.$("#cars-status"), U.t("carsLoading"));
    const data = await U.api.getCarData();
    carsState.cars = data.cars || [];
    carsState.makes = data.makes || [];
    carsState.updated = data.updated;
    const select = U.$("#car-make");
    const current = select.value;
    select.innerHTML = '<option value="">' + U.escapeHtml(U.t("all")) + '</option>' + carsState.makes.map(m => '<option value="' + U.escapeHtml(m.key) + '">' + U.escapeHtml(m.name) + '</option>').join("");
    select.value = current;
    renderCars();
    U.setStatus(U.$("#cars-status"), carsState.cars.length ? "" : U.t("noCars"));
  }
  async function openCar(id) {
    const car = carsState.cars.find(c => String(c.id) === String(id));
    if (!car) return;
    U.$("#page-cars").classList.add("reading");
    const view = U.$("#car-detail");
    view.hidden = false;
    const title = carTitle(car);
    const images = (car.images || []).slice(0, 20).map(img => "https://listing-images.autoscout24.ch/" + img.key + "?w=900");
    const facts = [
      [U.t("price"), carPrice(car)], [U.t("firstRegistration"), car.firstRegistrationYear], [U.t("mileage"), car.mileage != null ? U.formatNumber(car.mileage) + " km" : null],
      [U.t("fuel"), car.fuelType], [U.t("transmission"), car.transmissionType], [U.t("power"), car.horsePower ? car.horsePower + " PS" : null],
      [U.t("body"), car.bodyType], [U.t("color"), car.bodyColor], [U.t("doors"), car.doors], [U.t("seats"), car.seats], [U.t("condition"), car.conditionType]
    ].filter(x => x[1] != null && x[1] !== "");
    view.innerHTML = '<button class="back-button" data-close-car>' + U.icon("back") + '<span>' + U.escapeHtml(U.t("back")) + '</span></button>' + (images.length ? '<div class="detail-gallery">' + images.map(src => U.imageTag(src, title)).join("") + '</div>' : "") + '<h1 class="detail-title"></h1><p class="detail-price">' + U.escapeHtml(carPrice(car)) + '</p><div class="detail-facts">' + facts.map(x => '<div class="fact"><small>' + U.escapeHtml(x[0]) + '</small><b>' + U.escapeHtml(String(x[1])) + '</b></div>').join("") + '</div>' +
      '<div class="contact-card"><h3>' + U.escapeHtml(U.t("contact")) + '</h3><p>' + U.escapeHtml(car.seller?.name || U.t("seller")) + (car.seller?.zipCode || car.seller?.city ? '<br>' + U.escapeHtml((car.seller.zipCode || "") + " " + (car.seller.city || "")) : "") + '</p>' + (car.seller?.phone ? '<a href="tel:' + U.escapeHtml(car.seller.phone) + '">' + U.icon("phone") + U.escapeHtml(car.seller.phone) + '</a>' : '<p>' + U.escapeHtml(U.t("noPhone")) + '</p>') + '</div>' +
      '<div class="section-title"><h2>' + U.escapeHtml(U.t("description")) + '</h2></div><div class="detail-description" id="car-description"></div><p class="source-note">' + U.escapeHtml(U.t("source")) + ': AutoScout24 · ' + U.escapeHtml(U.t("carsCatalogNote")) + '</p>';
    view.querySelector(".detail-title").textContent = title;
    U.$("#car-description").textContent = car.description || U.t("notAvailable");
    window.scrollTo({ top: 0, behavior: "smooth" });
    const sourceLang = window.NT.translate.detectLanguage(car.description || "");
    const target = window.NT_I18N.lang;
    if (car.description && sourceLang !== target) {
      try {
        const key = "carDescription:" + car.id + ":" + target;
        let translated = await U.DB.get("translations", key);
        if (!translated) { translated = await window.NT.translate.translateLong(car.description, sourceLang === "auto" ? "auto" : sourceLang, target); U.DB.set("translations", key, translated); }
        if (translated && U.$("#car-description")) U.$("#car-description").textContent = translated;
      } catch (e) {}
    }
  }
  function closeCar() { U.$("#page-cars").classList.remove("reading"); U.$("#car-detail").hidden = true; }
  function initUI() {
    U.$("#home-offer").addEventListener("click", e => { const button = e.target.closest("button"); if (!button) return; homes.offer = button.dataset.value; U.$$("#home-offer button").forEach(b => b.classList.toggle("selected", b === button)); });
    U.$("#homes-form").addEventListener("submit", e => { e.preventDefault(); searchHomes(); });
    U.$("#homes-more").addEventListener("click", loadHomeBatch);
    U.$("#homes-list").addEventListener("click", e => { const card = e.target.closest("[data-home]"); if (card) openHome(card.dataset.home); });
    U.$("#home-detail").addEventListener("click", e => { if (e.target.closest("[data-close-home]")) closeHome(); });
    U.$("#cars-form").addEventListener("submit", e => { e.preventDefault(); carsState.visible = 18; renderCars(); });
    U.$("#car-query").addEventListener("input", U.debounce(() => { carsState.visible = 18; renderCars(); }, 200));
    U.$("#cars-list").addEventListener("click", e => { const card = e.target.closest("[data-car]"); if (card) openCar(card.dataset.car); });
    U.$("#cars-more").addEventListener("click", () => { carsState.visible += 18; renderCars(); });
    U.$("#car-detail").addEventListener("click", e => { if (e.target.closest("[data-close-car]")) closeCar(); });
    setTimeout(() => { if (!homes.pins.length) searchHomes(); loadCars(); }, 1200);
  }
  window.NT.market = { initUI, searchHomes, loadCars, renderCars };
})();