(function () {
  "use strict";
  const U = window.NT;
  const ADLIGENSWIL = { name: "Adligenswil", latitude: 47.06521, longitude: 8.36124 };
  let currentLocation = U.localGet("weatherLocation", ADLIGENSWIL);
  function weatherInfo(code) {
    code = Number(code);
    let key = "unknownWeather", icon = "weather";
    if (code === 0) key = "clear";
    else if ([1, 2].includes(code)) key = "partlyCloudy";
    else if (code === 3) key = "cloudy";
    else if ([45, 48].includes(code)) key = "fog";
    else if ([51, 53, 55, 56, 57].includes(code)) key = "drizzle";
    else if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) key = "rain";
    else if ([71, 73, 75, 77, 85, 86].includes(code)) key = "snow";
    else if ([95, 96, 99].includes(code)) key = "storm";
    return { text: U.t(key), icon };
  }
  function weatherUrl(lat, lon, full) {
    const params = new URLSearchParams({ latitude: lat, longitude: lon, timezone: "auto", forecast_days: "7" });
    params.set("current", full ? "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m" : "temperature_2m,weather_code");
    if (full) {
      params.set("hourly", "temperature_2m,precipitation_probability,weather_code");
      params.set("daily", "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset");
    }
    return "https://api.open-meteo.com/v1/forecast?" + params.toString();
  }
  async function updateHeader() {
    try {
      const data = await U.fetchJSON(weatherUrl(ADLIGENSWIL.latitude, ADLIGENSWIL.longitude, false), {}, 12000);
      const temp = Math.round(data.current.temperature_2m);
      U.$("#header-temp").textContent = temp + "°";
      U.$("#header-weather").setAttribute("aria-label", ADLIGENSWIL.name + ": " + temp + "°C, " + weatherInfo(data.current.weather_code).text);
      U.localSet("headerWeather", { temp, code: data.current.weather_code, date: Date.now() });
    } catch (e) {
      const cached = U.localGet("headerWeather", null);
      if (cached) U.$("#header-temp").textContent = cached.temp + "°";
    }
  }
  function render(data) {
    const current = data.current;
    const info = weatherInfo(current.weather_code);
    const hourly = data.hourly;
    let start = hourly.time.findIndex(time => time >= current.time);
    if (start < 0) start = 0;
    const hours = hourly.time.slice(start, start + 24).map((time, i) => ({ time, temp: hourly.temperature_2m[start + i], rain: hourly.precipitation_probability?.[start + i], code: hourly.weather_code[start + i] }));
    const days = data.daily.time.map((date, i) => ({ date, code: data.daily.weather_code[i], max: Math.round(data.daily.temperature_2m_max[i]), min: Math.round(data.daily.temperature_2m_min[i]), rain: data.daily.precipitation_probability_max?.[i] }));
    const lang = window.NT_I18N.lang;
    U.$("#weather-content").innerHTML = '<div class="weather-hero"><div class="place">' + U.escapeHtml(currentLocation.name) + '</div><div class="big-temp">' + Math.round(current.temperature_2m) + '°</div><div class="description">' + U.escapeHtml(info.text) + '</div><div class="weather-stats"><span>' + U.icon("weather") + U.escapeHtml(U.t("feelsLike")) + ' ' + Math.round(current.apparent_temperature) + '°</span><span>' + U.icon("wind") + Math.round(current.wind_speed_10m) + ' km/h</span><span>' + U.icon("drop") + U.escapeHtml(U.t("humidity")) + ' ' + current.relative_humidity_2m + ' %</span></div></div>' +
      '<div class="section-title"><h2>' + U.escapeHtml(U.t("hourly")) + '</h2><span>' + U.escapeHtml(U.t("today")) + '</span></div><div class="hourly-scroll">' + hours.map((h, i) => '<div class="hour-card"><div class="hour">' + (i === 0 ? U.escapeHtml(U.t("now")) : U.escapeHtml(h.time.slice(11, 16))) + '</div>' + U.icon("weather") + '<b>' + Math.round(h.temp) + '°</b><small>' + (h.rain == null ? "" : h.rain + " %") + '</small></div>').join("") + '</div>' +
      '<div class="section-title"><h2>' + U.escapeHtml(U.t("week")) + '</h2></div><div class="day-list">' + days.map((d, i) => '<div class="day-row"><span class="day-name">' + (i === 0 ? U.escapeHtml(U.t("today")) : U.escapeHtml(U.formatDate(new Date(d.date + "T12:00:00"), lang, { weekday: "long", day: "numeric", month: "short" }))) + '</span>' + U.icon("weather") + '<span class="temps"><b>' + d.max + '°</b><span>' + d.min + '°</span></span></div>').join("") + '</div>';
  }
  async function loadWeather(location) {
    const status = U.$("#weather-status");
    U.setStatus(status, U.t("weatherLoading"));
    try {
      if (location) { currentLocation = location; U.localSet("weatherLocation", location); }
      const data = await U.fetchJSON(weatherUrl(currentLocation.latitude, currentLocation.longitude, true), {}, 15000);
      U.DB.set("kv", "weather", { location: currentLocation, data, saved: Date.now() });
      render(data);
      U.setStatus(status, "");
    } catch (e) {
      const cached = await U.DB.get("kv", "weather");
      if (cached && cached.data) { currentLocation = cached.location; render(cached.data); U.setStatus(status, U.t("newsOffline")); }
      else U.setStatus(status, U.t("weatherFailed"), true);
    }
  }
  async function searchPlace(query) {
    const data = await U.fetchJSON("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(query) + "&count=1&language=" + window.NT_I18N.lang + "&format=json", {}, 12000);
    if (!data.results || !data.results.length) throw new Error("Ort nicht gefunden");
    const place = data.results[0];
    return { name: place.name + (place.admin1 ? ", " + place.admin1 : ""), latitude: place.latitude, longitude: place.longitude };
  }
  function tick() {
    const now = new Date();
    const lang = window.NT_I18N.lang;
    U.$("#header-time").textContent = U.formatTime(now, lang);
    U.$("#header-date").textContent = U.formatDate(now, lang, { weekday: "long", day: "numeric", month: "long" });
    U.$("#header-place").textContent = "Adligenswil";
  }
  function initUI() {
    tick();
    setInterval(tick, 15000);
    updateHeader();
    setInterval(updateHeader, 3600000);
    loadWeather(null);
    U.$("#weather-search-form").addEventListener("submit", async e => {
      e.preventDefault();
      const query = U.$("#weather-location-input").value.trim();
      if (!query) return;
      U.setStatus(U.$("#weather-status"), U.t("weatherLoading"));
      try { const place = await searchPlace(query); await loadWeather(place); U.$("#weather-location-input").value = ""; }
      catch (err) { U.setStatus(U.$("#weather-status"), U.t("weatherFailed"), true); }
    });
    U.$("#refresh-weather").addEventListener("click", () => { loadWeather(null); updateHeader(); });
    U.$("#header-weather").addEventListener("click", () => { if (window.NT.app) window.NT.app.navigate("weather"); });
  }
  window.NT.weather = { initUI, updateHeader, loadWeather, tick, weatherInfo, searchPlace };
})();