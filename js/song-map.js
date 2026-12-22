(function () {
  var mount = document.getElementById("song-map");
  var dataEl = document.getElementById("song-map-data");
  if (!mount || !dataEl) return;

  var started = false;
  var leafletCss = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
  var leafletJs = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
  var leafletIntegrityCss = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
  var leafletIntegrityJs = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";
  var STATUS = {
    "in-video": "In the video",
    "visited": "Visited, coming to the video",
    "not-visited": "Not visited yet"
  };

  function loadCss(href, integrity) {
    return new Promise(function (resolve, reject) {
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      link.crossOrigin = "";
      link.integrity = integrity;
      link.onload = function () { resolve(); };
      link.onerror = reject;
      document.head.appendChild(link);
    });
  }

  function loadJs(src, integrity) {
    return new Promise(function (resolve, reject) {
      if (window.L) { resolve(); return; }
      var script = document.createElement("script");
      script.src = src;
      script.crossOrigin = "";
      script.integrity = integrity;
      script.onload = function () { resolve(); };
      script.onerror = reject;
      document.head.appendChild(script);
    });
  }

  // Pins are at least 24px so they are easy to tap (Argus M1). Pins stay at
  // their true spots; overlapping pins zoom in until they separate (no spiderfy).
  function markerSizeForZoom(z) {
    if (z < 6) return 24;
    if (z < 8) return 28;
    if (z < 10) return 32;
    return 36;
  }

  function markerIcon(town, size) {
    var fs = size >= 26 ? "0.68rem" : "0.55rem";
    return window.L.divIcon({
      className: "trip-marker song-marker is-" + town.status,
      html: '<span class="trip-marker-num" style="width:' + size + "px;height:" + size +
        "px;font-size:" + fs + '">' + town.number + "</span>",
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -Math.round(size / 2) - 2]
    });
  }

  function popupFor(town) {
    var el = document.createElement("div");
    el.className = "song-popup";
    var h = document.createElement("p");
    h.className = "song-popup-name";
    h.textContent = town.number + ". " + town.name;
    el.appendChild(h);
    var s = document.createElement("p");
    s.className = "song-status is-" + town.status;
    s.textContent = STATUS[town.status] || "";
    el.appendChild(s);
    var a = document.createElement("a");
    a.href = "#town-" + town.id;
    a.textContent = "Read about " + town.name;
    el.appendChild(a);
    return el;
  }

  function init() {
    if (started) return;
    started = true;
    var data;
    try { data = JSON.parse(dataEl.textContent); } catch (err) { return; }
    // A static first-view poster is the LCP image. Keep it on screen until the
    // live tiles are ready, then swap (same pattern as restaurants/hotels).
    var hasPoster = !!mount.querySelector(".trip-map-poster");
    if (!hasPoster) {
      mount.innerHTML = "";
    }
    var mapDiv = document.createElement("div");
    mapDiv.className = "trip-map-canvas";
    if (hasPoster) mapDiv.style.opacity = "0";
    mount.appendChild(mapDiv);

    var revealed = false;
    function revealLive() {
      if (revealed) return;
      revealed = true;
      mapDiv.style.opacity = "1";
      mount.classList.add("is-live");
      mount.classList.remove("has-poster");
      mount.removeAttribute("tabindex");
      mount.removeAttribute("aria-describedby");
    }

    Promise.all([loadCss(leafletCss, leafletIntegrityCss), loadJs(leafletJs, leafletIntegrityJs)]).then(function () {
      var L = window.L;
      var map = L.map(mapDiv, { scrollWheelZoom: false, zoomSnap: 0.5 });
      var tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);

      function revealWhenTilesReady() {
        if (tiles.isLoading && tiles.isLoading()) {
          tiles.once("load", function () {
            map.invalidateSize({ animate: false });
            revealLive();
          });
          // Don't leave the poster up forever if a tile stalls.
          window.setTimeout(function () {
            map.invalidateSize({ animate: false });
            revealLive();
          }, 4000);
        } else {
          map.invalidateSize({ animate: false });
          revealLive();
        }
      }
      if (!hasPoster) {
        revealed = true;
      } else if (window.requestAnimationFrame) {
        requestAnimationFrame(revealWhenTilesReady);
      } else {
        setTimeout(revealWhenTilesReady, 0);
      }

      var markers = {};
      var towns = data.towns.filter(function (t) { return t.lat != null && t.lng != null; });
      map.fitBounds(towns.map(function (t) { return [t.lat, t.lng]; }), { padding: [24, 24] });
      towns.forEach(function (town) {
        var m = L.marker([town.lat, town.lng], {
          icon: markerIcon(town, markerSizeForZoom(map.getZoom())),
          title: town.name,
          alt: town.name,
          keyboard: true
        }).addTo(map);
        m.bindPopup(popupFor(town), { maxWidth: 240 });
        m.on("click", function () {
          var hits = overlapping(town);
          if (hits.length > 1 && canSeparate(hits)) {
            map.closePopup();
            zoomToSeparate(hits);
          }
        });
        markers[town.id] = m;
      });

      function overlapping(town) {
        var size = markerSizeForZoom(map.getZoom());
        var pt = map.latLngToLayerPoint(markers[town.id].getLatLng());
        return towns.filter(function (t) {
          var p = map.latLngToLayerPoint(markers[t.id].getLatLng());
          var dx = p.x - pt.x, dy = p.y - pt.y;
          return Math.sqrt(dx * dx + dy * dy) < size;
        });
      }
      function minSeparation(hits, z) {
        var min = Infinity, i, j;
        for (i = 0; i < hits.length; i++) {
          for (j = i + 1; j < hits.length; j++) {
            var d = map.project(markers[hits[i].id].getLatLng(), z)
              .distanceTo(map.project(markers[hits[j].id].getLatLng(), z));
            if (d < min) min = d;
          }
        }
        return min;
      }
      function canSeparate(hits) {
        return minSeparation(hits, 18) >= markerSizeForZoom(18) + 6;
      }
      function zoomToSeparate(hits) {
        var z = map.getZoom(), target = z + 1;
        for (target = z + 1; target <= 18; target++) {
          if (minSeparation(hits, target) >= markerSizeForZoom(target) + 6) break;
        }
        var area = L.latLngBounds(hits.map(function (t) { return markers[t.id].getLatLng(); }));
        map.setView(area.getCenter(), Math.min(target, 18), { animate: true });
      }
      var applied = 0;
      function updateSizes() {
        var size = markerSizeForZoom(map.getZoom());
        if (size === applied) return;
        applied = size;
        towns.forEach(function (t) { markers[t.id].setIcon(markerIcon(t, size)); });
      }
      map.on("zoomend", updateSizes);
      updateSizes();
      window.__songMap = { map: map, markers: markers };
    }).catch(function () {
      if (mapDiv.parentNode) mapDiv.parentNode.removeChild(mapDiv);
      // Keep the static first-view if Leaflet fails to load.
      if (!mount.querySelector(".trip-map-poster")) {
        mount.innerHTML = '<p class="trip-map-fallback">The map could not be loaded. The towns are listed below.</p>';
      }
    });
  }

  // With the poster in place, the live map (Leaflet + OSM tiles) waits for a
  // tap/click or keyboard activation on the map, or the visitor's first scroll,
  // so tiles never compete with the first paint. Without a poster, load on view.
  if (mount.querySelector(".trip-map-poster")) {
    mount.setAttribute("tabindex", "0");
    var hint = document.createElement("p");
    hint.className = "trip-map-placeholder";
    hint.id = "song-map-hint";
    hint.textContent = "Tap the map to open the interactive map.";
    mount.appendChild(hint);
    mount.setAttribute("aria-describedby", "song-map-hint");

    var start = function () {
      window.removeEventListener("scroll", onScroll);
      init();
    };
    var onScroll = function () {
      if (window.scrollY > 0) start();
    };
    mount.addEventListener("click", function (ev) {
      // The attribution link on the poster stays a normal link.
      if (ev.target.closest && ev.target.closest("a")) return;
      start();
    });
    mount.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        start();
      }
    });
    window.addEventListener("scroll", onScroll, { passive: true });
    // A link straight to the map or a town should still open the live map.
    if (location.hash && location.hash !== "#content") start();
  } else if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { io.disconnect(); init(); }
      });
    }, { rootMargin: "200px" });
    io.observe(mount);
  } else {
    init();
  }
})();
