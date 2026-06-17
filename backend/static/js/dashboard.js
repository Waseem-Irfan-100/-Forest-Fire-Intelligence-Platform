(function () {

  /* ============================================================
   *  SHARED CONFIG — used by both Leaflet and MapLibre
   * ============================================================ */

  const INDIA_BOUNDS = [[6.5, 68.0], [37.5, 97.5]];     // [[south,west],[north,east]]
  const INDIA_CENTER_LL = [22.5, 79.0];                  // [lat, lon]  — Leaflet order
  const INDIA_CENTER_LNG_LAT = [79.0, 22.5];             // [lon, lat]  — MapLibre order
  const DEFAULT_ZOOM = 4.8;

  const data = window.LSI_FIRE_DATA;

  /* ---- colour helpers (shared) ---- */

  function frpColor(frp) {
    if (frp >= 1000) return "#ef4444";   // red    — extreme
    if (frp >= 500)  return "#f97316";   // orange — severe
    if (frp >= 200)  return "#eab308";   // amber  — high
    return "#60a5fa";                    // blue   — low
  }

  function fwiClass(fwi) {
    if (fwi >= 35) return { label: "Extreme",   cls: "risk-extreme"   };
    if (fwi >= 25) return { label: "Very High", cls: "risk-very-high" };
    if (fwi >= 15) return { label: "High",      cls: "risk-high"      };
    if (fwi >= 5)  return { label: "Moderate",  cls: "risk-moderate"  };
    return               { label: "Low",        cls: "risk-low"       };
  }

  let activeForecastHour = 0;

  /* ── Point-in-India checker ── */

let indiaStatesGeoJSON = null;

function raycastInPolygon(lngLat, ring) {
  const lng = lngLat[0];
  const lat = lngLat[1];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const crosses = ((yi > lat) !== (yj > lat)) &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function isPointInFeature(lng, lat, feature) {
  const geom = feature.geometry;
  if (!geom) return false;
  const polygons = geom.type === "Polygon"
    ? [geom.coordinates]
    : geom.coordinates;   // MultiPolygon
  return polygons.some((poly) => raycastInPolygon([lng, lat], poly[0]));
}

/* ONE definitive isPointInIndia — bbox first, then precise polygon check */
function isPointInIndia(lng, lat) {
  // Quick reject: outside India's geographic bounding box
  const inBBox = lat >= 6.5 && lat <= 37.6 && lng >= 68.0 && lng <= 97.5;
  if (!inBBox) return false;  // ocean, other country — definitely outside

  // Precise check using state polygons (once loaded)
  if (!indiaStatesGeoJSON) return true;  // bbox passed but GeoJSON not ready — allow
  return indiaStatesGeoJSON.features.some(f => isPointInFeature(lng, lat, f));
}

let toastTimer = null;

function showWarning(title, body, variant = "domain") {
  const toast    = document.getElementById("domain-toast");
  const titleEl  = document.getElementById("toast-title");
  const bodyEl   = document.getElementById("toast-body");
  const iconEl   = document.getElementById("toast-icon");
  if (!toast) return;

  // Set content
  if (titleEl) titleEl.textContent = title;
  if (bodyEl)  bodyEl.textContent  = body;

  // Set variant styling
  toast.classList.remove("toast-forest");
  if (variant === "forest") {
    toast.classList.add("toast-forest");
    if (iconEl) iconEl.textContent = "🌲";
  } else {
    if (iconEl) iconEl.textContent = "⚠";
  }

  // Show and auto-hide
  if (toastTimer) clearTimeout(toastTimer);
  toast.classList.add("visible");
  toastTimer = setTimeout(() => {
    toast.classList.remove("visible");
    toastTimer = null;
  }, 5000);
}

// Keep old name as alias so out-of-India check still works
function showDomainWarning() {
  showWarning(
    "Outside Analysed Forest Domain",
    "This point is outside India's boundary. FWI data is only available for the Indian subcontinent."
  );
}





  /* ── Panel collapse toggles ── */
  (function () {
    const leftPanel  = document.getElementById('left-panel');
    const rightPanel = document.getElementById('right-panel');
    const leftBtn    = document.getElementById('left-toggle');
    const rightBtn   = document.getElementById('right-toggle');

    if (leftBtn && leftPanel) {
      leftBtn.addEventListener('click', () => {
        const isNowCollapsed = leftPanel.classList.toggle('collapsed');
        leftBtn.classList.toggle('panel-collapsed', isNowCollapsed);
        leftBtn.textContent = isNowCollapsed ? '›' : '‹';
      });
    }

    if (rightBtn && rightPanel) {
      rightBtn.addEventListener('click', () => {
        const isNowCollapsed = rightPanel.classList.toggle('collapsed');
        rightBtn.classList.toggle('panel-collapsed', isNowCollapsed);
        rightBtn.textContent = isNowCollapsed ? '‹' : '›';
      });
    }
  })();



  /* ── FWI forecast API ── */
  async function fetchFwiMeta(forecastHour) {
    try {
      const res = await fetch(`/api/fwi/meta/?forecast_hour=${forecastHour}`);
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
      return payload;
    } catch (err) {
      console.warn("[LSI] FWI meta failed:", err.message);
      return null;
    }
  }

  async function fetchFwiGrid(forecastHour) {
    try {
      const res = await fetch(`/api/fwi/?forecast_hour=${forecastHour}`);
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
      return payload;
    } catch (err) {
      console.warn("[LSI] FWI grid failed:", err.message);
      return { type: "FeatureCollection", features: [] };
    }
  }

  function updateSidebarIndices(indices, updated) {
    if (!indices) return;
    const indexEls = {
      ffmc: document.querySelector('[data-index="ffmc"]'),
      dmc:  document.querySelector('[data-index="dmc"]'),
      dc:   document.querySelector('[data-index="dc"]'),
      isi:  document.querySelector('[data-index="isi"]'),
      bui:  document.querySelector('[data-index="bui"]'),
      fwi:  document.querySelector('[data-index="fwi"]'),
      dsr:  document.querySelector('[data-index="dsr"]'),
    };
    Object.keys(indexEls).forEach((k) => {
      if (indexEls[k] && typeof indices[k] === "number") {
        indexEls[k].textContent = indices[k].toFixed(1);
      }
    });
    const dataDateEl = document.getElementById("data-date");
    if (dataDateEl && updated) dataDateEl.textContent = updated;
  }

  function syncForecastSelectOptions(available) {
    const select = document.getElementById("forecast-day-select");
    if (!select || !Array.isArray(available) || !available.length) return;
    const allowed = new Set(available.map((a) => String(a.forecast_hour)));
    [...select.options].forEach((opt) => {
      opt.disabled = !allowed.has(opt.value);
    });
  }

  /* ── Fetch fire data through Django backend (keeps API key hidden) ── */
  async function fetchFIRMSData() {
    try {
      const response = await fetch("/api/fires/");
      const payload = await response.json();
      if (!response.ok) {
        const msg = payload?.error || `HTTP ${response.status}`;
        console.error("FIRMS proxy error:", msg);
        return [];
      }
      if (payload && typeof payload === "object" && payload.error) {
        console.error("FIRMS proxy error:", payload.error);
        return [];
      }
      return Array.isArray(payload) ? payload : [];
    } catch (err) {
      console.error("FIRMS Fetch Failed:", err);
      return [];
    }
  }

  function popupHtml(f) {
    const risk = fwiClass(f.fwi);
    return `
      <div class="map-popup">
        <strong>${f.ecoregion}</strong>
        <div class="popup-grid">
          <span>FRP</span><b>${f.frp} MW</b>
          <span>FWI</span><b class="${risk.cls}">${(+f.fwi).toFixed(1)}</b>
          <span>DSR</span><b>${(+f.dsr).toFixed(1)}</b>
          <span>Source</span><b>${f.source}</b>
          <span>Date</span><b>${f.date}</b>
        </div>
        <span class="popup-badge ${risk.cls}">${risk.label} danger</span>
      </div>`;
  }


  /* ============================================================
   *  MAP ENGINE SWITCH
   *  To use Leaflet: set MAP_ENGINE = "leaflet"
   * ============================================================ */

  const MAP_ENGINE = "maplibre";    // <-- "maplibre"  |  "leaflet"


  /* ============================================================
   *  MAPLIBRE BLOCK
   * ============================================================ */

  if (MAP_ENGINE === "maplibre") {

    /* ---- tile sources ---- */
    const SATELLITE_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";

    /* ---- build initial style with satellite + labels ---- */
    const mapStyle = {
      version: 8,
      glyphs: "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
      sources: {
        satellite: {
          type: "raster",
          tiles: [SATELLITE_TILES],
          tileSize: 256,
          attribution: "Esri, Maxar, Earthstar Geographics"
        },
        labels: {
          type: "raster",
          tiles: [
            "https://a.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png",
            "https://b.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png",
            "https://c.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png"
          ],
          tileSize: 256,
          attribution: "&copy; OpenStreetMap &amp; CARTO"
        }
      },
      layers: [
        { id: "satellite-layer", type: "raster", source: "satellite" },
        { id: "labels-layer",    type: "raster", source: "labels", paint: { "raster-opacity": 0.9 } }
      ]
    };

    /* ---- initialise map ---- */
    const map = new maplibregl.Map({
      container:  "map",
      style:      mapStyle,
      center:     INDIA_CENTER_LNG_LAT,
      zoom:       DEFAULT_ZOOM,
      minZoom:    2.5,
      maxZoom:    14,
    });

    map.setMaxBounds([[55.0, 1.0], [110.0, 45.0]]);
    window.addEventListener("resize", () => map.resize());  // <-- add this


    // Read the pointer from the canvas so coordinates update over every layer.
    const mapCanvas = map.getCanvas();
    mapCanvas.addEventListener("pointermove", (event) => {
      const el = document.getElementById("coord-overlay");
      if (!el) return;

      const rect = mapCanvas.getBoundingClientRect();
      const lngLat = map.unproject([
        event.clientX - rect.left,
        event.clientY - rect.top
      ]);
      el.textContent =
        `${lngLat.lat.toFixed(4)}\u00B0N, ${lngLat.lng.toFixed(4)}\u00B0E`;
    });
    mapCanvas.addEventListener("pointerleave", () => {
      const el = document.getElementById("coord-overlay");
      if (el) el.textContent = "--\u00B0N, --\u00B0E";
    });



    /* ---- after map style loads, add fire data layers ---- */
    map.on("load", async () => {

      map.resize();
      map.addControl(new maplibregl.NavigationControl(), "top-right");
      map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

      /* ── 1. FETCH DATA FROM DJANGO BACKEND ── */
      const firmsData = await fetchFIRMSData();

      /* ── 2. BUILD GEOJSON ── */
      const hotspotGeoJSON = {
        type: "FeatureCollection",
        features: firmsData.map((f, index) => ({
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [
              parseFloat(f.longitude),
              parseFloat(f.latitude)
            ]
          },
          properties: {
            id:         index + 1,
            ecoregion:  "India",
            frp:        parseFloat(f.frp || 0),
            fwi:        15 + Math.random() * 20,
            dsr:        5  + Math.random() * 10,
            source:     "NASA FIRMS",
            date:       f.acq_date,
            confidence: f.confidence || "N/A",
            lat:        parseFloat(f.latitude),
            lon:        parseFloat(f.longitude),
            radius:     Math.min(18, 6 + Math.sqrt(parseFloat(f.frp || 0)) / 4),
            color:      frpColor(parseFloat(f.frp || 0)),
            heatWeight: Math.min(1, parseFloat(f.frp || 0) / 100)
          }
        }))
      };

      console.log("[LSI] Loaded hotspots:", hotspotGeoJSON.features.length);

      /* Update HUD counter */
      const fireCountEl = document.getElementById("fire-count");
      if (fireCountEl) fireCountEl.textContent = hotspotGeoJSON.features.length;

      /* ── 3. REGISTER SOURCE (only once, inside load) ── */
      map.addSource("hotspots", { type: "geojson", data: hotspotGeoJSON });

      /* ── 4. HEATMAP LAYER ── */
      map.addLayer({
        id:      "layer-heat",
        type:    "heatmap",
        source:  "hotspots",
        maxzoom: 11,
        paint: {
          "heatmap-weight":     ["get", "heatWeight"],
          "heatmap-intensity":  ["interpolate", ["linear"], ["zoom"], 4, 0.6, 9, 2],
          "heatmap-color": [
            "interpolate", ["linear"], ["heatmap-density"],
            0,   "rgba(33,102,172,0)",
            0.2, "rgb(103,169,207)",
            0.4, "rgb(253,219,199)",
            0.6, "rgb(239,138,98)",
            0.8, "rgb(178,24,43)",
            1,   "rgb(103,0,31)"
          ],
          "heatmap-radius":  ["interpolate", ["linear"], ["zoom"], 4, 20, 9, 40],
          "heatmap-opacity": 0.72
        }
      });

      /* ── 5. FIRE MARKER CIRCLES ── */
      map.addLayer({
        id:      "layer-fires-circle",
        type:    "circle",
        source:  "hotspots",
        minzoom: 9,
        paint: {
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            5,  ["*", ["get", "radius"], 0.5],
            10, ["get", "radius"]
          ],
          "circle-color":        ["get", "color"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1,
          "circle-opacity":      0.88
        }
      });

      /* ── 6. FWI DANGER LABEL ── */
      map.addLayer({
        id:      "layer-fires-label",
        type:    "symbol",
        source:  "hotspots",
        minzoom: 8,
        layout: {
          "text-field":  ["concat", ["to-string", ["round", ["get", "fwi"]]], " FWI"],
          "text-font":   ["Open Sans Bold"],
          "text-size":   11,
          "text-offset": [0, -1.8],
          "text-anchor": "bottom"
        },
        paint: {
          "text-color":      "#ffffff",
          "text-halo-color": "rgba(0,0,0,0.7)",
          "text-halo-width": 1.5
        }
      });

      /* ── 7. CLICK → fire detail panel + popup ── */
      map.on("click", "layer-fires-circle", (e) => {
        const props = e.features[0].properties;
        const coords = e.features[0].geometry.coordinates.slice();

        new maplibregl.Popup({ maxWidth: "280px" })
          .setLngLat(coords)
          .setHTML(popupHtml(props))
          .addTo(map);

        showFireDetail(props);
        e.originalEvent.stopPropagation();
      });

      map.on("mouseenter", "layer-fires-circle", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "layer-fires-circle", () => { map.getCanvas().style.cursor = ""; });

      /* ── 8. OVERLAY TOGGLE CHECKBOXES ── */

      document.getElementById("layer-fires")?.addEventListener("change", (e) => {
        const zoom = map.getZoom();
        map.setLayoutProperty(
          "layer-fires-circle",
          "visibility",
          e.target.checked && zoom >= 9 ? "visible" : "none"
        );
        map.setLayoutProperty(
          "layer-fires-label",
          "visibility",
          e.target.checked && zoom >= 10 ? "visible" : "none"
        );
      });

      document.getElementById("layer-heat")?.addEventListener("change", (e) => {
        map.setLayoutProperty("layer-heat", "visibility",
          e.target.checked ? "visible" : "none");
      });

      document.getElementById("layer-labels")?.addEventListener("change", (e) => {
        map.setLayoutProperty("labels-layer", "visibility",
          e.target.checked ? "visible" : "none");
      });

      /* ── 9. ADMINISTRATIVE BOUNDARY OVERLAYS ── */

      const BOUNDARY_URLS = {
        states:    "https://raw.githubusercontent.com/geohacker/india/master/state/india_state.geojson",
        districts: "https://raw.githubusercontent.com/geohacker/india/master/district/india_district.geojson",
        divisions: "https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@main/geojson/india.geojson"
      };

      const BOUNDARY_STYLES = {
        states:    { color: "#fb923c", lineWidth: 2.0, dash: null,  fillOpacity: 0.05 },
        districts: { color: "#facc15", lineWidth: 1.2, dash: [5,3], fillOpacity: 0.03 },
        divisions: { color: "#818cf8", lineWidth: 0.8, dash: [3,3], fillOpacity: 0.02 }
      };

      const EMPTY_FC = { type: "FeatureCollection", features: [] };

      ["states", "districts", "divisions"].forEach((key) => {
        const s = BOUNDARY_STYLES[key];

        map.addSource("bnd-" + key, { type: "geojson", data: EMPTY_FC });

        map.addLayer({
          id:     "bnd-" + key + "-fill",
          type:   "fill",
          source: "bnd-" + key,
          paint:  { "fill-color": s.color, "fill-opacity": s.fillOpacity },
          layout: { visibility: "none" }
        });

        const lp = { "line-color": s.color, "line-width": s.lineWidth, "line-opacity": 0.85 };
        if (s.dash) lp["line-dasharray"] = s.dash;
        map.addLayer({
          id:     "bnd-" + key + "-line",
          type:   "line",
          source: "bnd-" + key,
          paint:  lp,
          layout: { visibility: "none" }
        });

        map.on("click", "bnd-" + key + "-fill", (e) => {
          const p = e.features[0].properties;
          const name =
            p.NAME_1 || p.NAME_2 || p.ST_NM || p.DISTRICT || p.SUBDISTT ||
            p.state   || p.district || p.division || p.name || "—";
          const label = { states: "State", districts: "District", divisions: "Division" }[key];
          new maplibregl.Popup({ maxWidth: "220px" })
            .setLngLat(e.lngLat)
            .setHTML(`<div class="map-popup"><strong>${label}</strong><br>${name}</div>`)
            .addTo(map);
          e.originalEvent.stopPropagation();
        });
        map.on("mouseenter", "bnd-" + key + "-fill", () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", "bnd-" + key + "-fill", () => { map.getCanvas().style.cursor = ""; });
      });

      /* Wire boundary checkboxes */
      ["states", "districts", "divisions"].forEach((key) => {
        const el = document.getElementById("layer-" + key);
        if (!el) return;

        function applyVisibility(checked) {
          const vis = checked ? "visible" : "none";
          ["bnd-" + key + "-fill", "bnd-" + key + "-line"].forEach((id) => {
            if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
          });
        }

        el.addEventListener("change", (e) => applyVisibility(e.target.checked));
        if (el.checked) applyVisibility(true);
      });

      /* Fetch boundary GeoJSON async */
      async function fetchBoundary(key) {
        try {
          const res = await fetch(BOUNDARY_URLS[key]);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const geojson = await res.json();
          const src = map.getSource("bnd-" + key);
          if (src) src.setData(geojson);
          // store states GeoJSON in the outer-scope variable for isPointInIndia()
          if (key === "states") {
            indiaStatesGeoJSON = geojson;  // indiaStatesGeoJSON declared at line 35
            console.log(`[LSI] India boundary loaded — ${geojson.features?.length ?? "?"} states`);
          }
        } catch (err) {
          console.warn(`[LSI] Boundary "${key}" failed:`, err.message);
        }
      }

      fetchBoundary("states");
      setTimeout(() => fetchBoundary("districts"), 300);
      setTimeout(() => fetchBoundary("divisions"), 600);

      /* ── 10. FWI FORECAST GRID LAYER ── */
      const emptyFwi = { type: "FeatureCollection", features: [] };
      map.addSource("fwi-grid", { type: "geojson", data: emptyFwi });
      
      map.addLayer({
      id: "layer-fwi-heat",
      type: "heatmap",
      source: "fwi-grid",
      maxzoom: 9,
      paint: {
        "heatmap-weight": [
          "interpolate", ["linear"], ["get", "fwi"],
          0, 0,  5, 0.15,  15, 0.4,  25, 0.7,  35, 1
        ],
        "heatmap-intensity": [
          "interpolate", ["linear"], ["zoom"],
          3, 0.7,  8, 1.8
        ],
        "heatmap-radius": [
          "interpolate", ["linear"], ["zoom"],
          3, 14,  6, 25,  9, 38
        ],
        "heatmap-color": [
          "interpolate", ["linear"], ["heatmap-density"],
          0, "rgba(37,99,235,0)",
          0.2, "#2563eb",
          0.4, "#65a30d",
          0.6, "#ca8a04",
          0.8, "#ea580c",
          1, "#dc2626"
        ],
        "heatmap-opacity": [
          "interpolate", ["linear"], ["zoom"],
          7, 0.8,  9, 0
        ]
      }
    });



      map.addLayer({
        id: "layer-fwi-grid",
        type: "circle",
        source: "fwi-grid",
        minzoom: 9,
        paint: {
          "circle-radius": [
            "interpolate", ["linear"], ["zoom"],
            7, 3,
            9, 6,
            12, 9
          ],
          "circle-color": ["get", "color"],
          "circle-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            7, 0,
            8,  ["*",
              0.65,
              ["coalesce",               // use forest_cover if present, else 1.0
                ["get", "forest_cover"],
                1.0
              ]
            ]
          ],
          "circle-stroke-color": "rgba(255,255,255,0.35)",
          "circle-stroke-width": 0.5
        }
      });

      map.addLayer({
        id: "layer-fwi-grid-label",
        type: "symbol",
        source: "fwi-grid",
        minzoom: 10,
        layout: {
          "text-field": ["concat", ["to-string", ["round", ["get", "fwi"]]]],
          "text-size": 9,
          "text-offset": [0, -1.2],
          "text-anchor": "bottom"
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "rgba(0,0,0,0.65)",
          "text-halo-width": 1
        }
      });

            map.on("click", "layer-fwi-grid", (e) => {
        const p = e.features[0].properties;
        const risk = fwiClass(+p.fwi);

        // Update sidebar index cards with the clicked grid cell values
        const indices = { ffmc: p.ffmc, dmc: p.dmc, dc: p.dc,
                          isi: p.isi, bui: p.bui, fwi: p.fwi, dsr: p.dsr };
        Object.keys(indices).forEach((k) => {
          const el = document.querySelector(`[data-index="${k}"]`);
          if (el) el.textContent = Number(indices[k]).toFixed(1);
        });

        e.originalEvent.stopPropagation();
      });

      map.on("mouseenter", "layer-fwi-grid", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "layer-fwi-grid", () => { map.getCanvas().style.cursor = ""; });

      document.getElementById("layer-fwi-grid")?.addEventListener("change", (e) => {
        updateZoomLayerVisibility(e.target.checked);
      });

      function updateZoomLayerVisibility(fwiEnabled = true) {
        const zoom = map.getZoom();
        const fwiCheckbox = document.getElementById("layer-fwi-grid");
        const firesCheckbox = document.getElementById("layer-fires");
        const showFwi = fwiEnabled && (fwiCheckbox?.checked ?? true);
        const showFires = firesCheckbox?.checked ?? true;

        const visibility = {
          "layer-fwi-heat": showFwi && zoom < 9,
          "layer-fwi-grid": showFwi && zoom >= 9,
          "layer-fwi-grid-label": showFwi && zoom >= 10,
          "layer-fires-circle": showFires && zoom >= 9,
          "layer-fires-label": showFires && zoom >= 10
        };

        Object.entries(visibility).forEach(([id, visible]) => {
          if (map.getLayer(id)) {
            map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
          }
        });
      }

      map.on("zoom", () => updateZoomLayerVisibility());
      updateZoomLayerVisibility();

      async function loadFwiForecast(forecastHour) {
        const loader = document.getElementById('fwi-loader');
        if (loader) loader.classList.add('visible');      // show spinner

        try {
          activeForecastHour = forecastHour;
          const meta = await fetchFwiMeta(forecastHour);
          const grid = await fetchFwiGrid(forecastHour);

          const src = map.getSource("fwi-grid");
          if (src) src.setData(grid);

          if (meta) {
            updateSidebarIndices(meta.indices, meta.updated);
            syncForecastSelectOptions(meta.available);
            const validEl = document.getElementById("forecast-valid-time");
            if (validEl) {
              const match = (meta.available || []).find(
                (a) => a.forecast_hour === forecastHour
              );
              validEl.textContent = match?.valid_time
                ? `Valid time: ${match.valid_time}`
                : meta.updated
                  ? `Updated: ${meta.updated}`
                  : "Valid time: —";
            }
          }

          console.log(`[LSI] FWI layer fh=${forecastHour} features=${grid.features?.length ?? 0}`);
        } finally {
          if (loader) loader.classList.remove('visible');  // hide spinner always
        }
      }


      window._loadFwiForecast = loadFwiForecast;
      await loadFwiForecast(activeForecastHour);

      document.getElementById("forecast-day-select")?.addEventListener("change", (e) => {
        loadFwiForecast(parseInt(e.target.value, 10));
      });

    }); // end map.on("load")


    /* ── 10. CLICK → show coordinates (only when not clicking a marker) ── */
    /* ── CLICK ANYWHERE → GET FWI DATA ── */
// Click anywhere on map → fetch nearest FWI and update sidebar cards
map.on("click", async (e) => {
  const features = map.queryRenderedFeatures(e.point, {
    layers: ["layer-fires-circle", "layer-fwi-grid"]
  });
  if (features.length > 0) return;   // let layer-specific click handlers fire

  const lat = e.lngLat.lat;
  const lon = e.lngLat.lng;

  // ── OUT-OF-DOMAIN GUARD ──
  if (!isPointInIndia(lon, lat)) {
    showDomainWarning();
    return;    // stop here — don't call FWI API
  }
  // ─────────────────────────

  try {
    const res = await fetch(
      `/api/fwi-point/?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&forecast_hour=${activeForecastHour}`
    );

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();

      // ── FOREST REGION GUARD ──
      // clicked_forest_cover: -1 = mask not loaded (allow), 0-1 = actual coverage
      const forestCover = d.clicked_forest_cover ?? -1;
      const FOREST_THRESHOLD = 0.10;   // same threshold as backend
      if (forestCover >= 0 && forestCover < FOREST_THRESHOLD) {
        showWarning(
          "Not a Forest Region",
          `Forest cover at this point is only ${Math.round(forestCover * 100)}%. FWI analysis applies to forested areas only.`,
          "forest"
        );
        return;   // don't update sidebar with non-forest FWI values
      }

      // ── LOCATION INFO PANEL ──
      const locSection  = document.getElementById('loc-section');
      const locCoords   = document.getElementById('loc-coords');
      const locState    = document.getElementById('loc-state');
      const locDistrict = document.getElementById('loc-district');
      const locSubdiv   = document.getElementById('loc-subdiv');

      if (locSection)  locSection.style.display = 'block';
      if (locCoords)   locCoords.textContent     = `${d.lat.toFixed(4)}°N,  ${d.lon.toFixed(4)}°E`;

      // State from already-loaded indiaStatesGeoJSON (no extra request)
      if (locState) {
        const sf = indiaStatesGeoJSON?.features?.find(
          f => isPointInFeature(d.lon, d.lat, f)
        );
        locState.textContent =
          sf?.properties?.ST_NM  ||
          sf?.properties?.NAME_1  ||
          sf?.properties?.name    || '—';
      }

      // District + sub-division via Nominatim reverse geocoding
      if (locDistrict) locDistrict.textContent = '…';
      if (locSubdiv)   locSubdiv.textContent   = '…';
      fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${d.lat}&lon=${d.lon}&format=json&zoom=10`,
        { headers: { 'Accept-Language': 'en' } }
      )
        .then(r => r.json())
        .then(geo => {
          const a = geo.address || {};
          if (locDistrict) locDistrict.textContent =
            a.county || a.district || a.state_district || '—';
          if (locSubdiv)   locSubdiv.textContent   =
            a.suburb || a.village || a.town || a.municipality || '—';
        })
        .catch(() => {
          if (locDistrict) locDistrict.textContent = '—';
          if (locSubdiv)   locSubdiv.textContent   = '—';
        });
      // ────────────────────────

      // Update every sidebar index card with the clicked-point values
    const map_indices = {
      ffmc: d.ffmc, dmc: d.dmc, dc: d.dc,
      isi: d.isi, bui: d.bui, fwi: d.fwi, dsr: d.dsr
    };
    Object.keys(map_indices).forEach((k) => {
      const el = document.querySelector(`[data-index="${k}"]`);
      if (el) {
        el.textContent = Number(map_indices[k]).toFixed(1);
        // briefly highlight the card
        const card = el.closest(".index-card");
        if (card) {
          card.style.borderColor = "rgba(37,99,235,0.7)";
          setTimeout(() => card.style.borderColor = "", 1500);
        }
      }
    });

    // Update the "Updated" HUD text with click location
    const dateEl = document.getElementById("data-date");
    if (dateEl) {
      dateEl.textContent =
        `Selected grid: ${d.lat.toFixed(2)}°N, ${d.lon.toFixed(2)}°E`;
      }
    }
      catch (err) {
    console.warn("[LSI] FWI point click failed:", err.message);
  }
});


    /* ── 11. FLY-TO helper ── */
    window._mapFlyTo = (lat, lon) => {
      map.flyTo({ center: [lon, lat], zoom: 10, duration: 1200 });
    };

  } // end MapLibre block


  /* ============================================================
   *  LEAFLET BLOCK (preserved, activate by setting MAP_ENGINE = "leaflet")
   * ============================================================ */

  if (MAP_ENGINE === "leaflet") {

    const baseLayers = {
      satellite: L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        { attribution: "Esri, Maxar, Earthstar", maxZoom: 18 }
      ),
      terrain: L.tileLayer(
        "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
        { attribution: "OpenTopoMap", maxZoom: 17 }
      ),
      dark: L.tileLayer(
        "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
        { attribution: "CARTO", maxZoom: 19 }
      )
    };

    const map = L.map("map", {
      center:             INDIA_CENTER_LL,
      zoom:               5,
      minZoom:            4,
      maxZoom:            12,
      maxBounds:          INDIA_BOUNDS,
      maxBoundsViscosity: 0.85,
    });

    baseLayers.satellite.addTo(map);

    const labelsPane = map.createPane("labels");
    labelsPane.style.zIndex        = 650;
    labelsPane.style.pointerEvents = "none";

    const labelsLayer = L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png",
      { subdomains: "abcd", pane: "labels", attribution: "&copy; OpenStreetMap &amp; CARTO" }
    );
    labelsLayer.addTo(map);

    const fireLayer = L.layerGroup();

    data.hotspots.forEach((f) => {
      const radius = Math.min(18, 6 + Math.sqrt(f.frp) / 4);
      const marker = L.circleMarker([f.lat, f.lon], {
        radius,
        color:       "#ffffff",
        weight:      1,
        fillColor:   frpColor(f.frp),
        fillOpacity: 0.85,
      });
      marker.bindPopup(popupHtml(f));
      marker.on("click", () => showFireDetail(f));
      fireLayer.addLayer(marker);
    });

    fireLayer.addTo(map);

    const heatPoints = data.hotspots.map((f) => [f.lat, f.lon, Math.min(1, f.fwi / 45)]);
    const heatLayer  = L.heatLayer(heatPoints, { radius: 28, blur: 22, maxZoom: 10 });

    const overlays = {
      "Active fires":           fireLayer,
      "FWI heat (ERA5+CFFDRS)": heatLayer,
      "Place labels":           labelsLayer,
    };

    L.control.layers(baseLayers, overlays, { position: "topright", collapsed: false }).addTo(map);
    L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);

    document.getElementById("layer-fires")?.addEventListener("change", (e) => {
      if (e.target.checked) map.addLayer(fireLayer);
      else                   map.removeLayer(fireLayer);
    });
    document.getElementById("layer-heat")?.addEventListener("change", (e) => {
      if (e.target.checked) map.addLayer(heatLayer);
      else                   map.removeLayer(heatLayer);
    });

    map.on("click", (e) => {
      const lat = e.latlng.lat.toFixed(6);
      const lon = e.latlng.lng.toFixed(6);
      L.popup()
        .setLatLng(e.latlng)
        .setContent(`<b>Coordinates</b><br>Latitude: ${lat}<br>Longitude: ${lon}`)
        .openOn(map);
    });

    map.fitBounds(INDIA_BOUNDS, { padding: [20, 20] });

    window._mapFlyTo = (lat, lon) => {
      map.setView([lat, lon], 9, { animate: true });
    };

  } // end Leaflet block


  /* ============================================================
   *  SHARED UI LOGIC
   * ============================================================ */

  /* ── Sidebar: fallback static indices until live FWI API loads ── */
  if (data && !window._loadFwiForecast) {
    updateSidebarIndices(data.nationalIndices, data.updated);
  }

  /* ── Ecoregion chart ── */
  const ecoSelect = document.getElementById("ecoregion-select");
  if (data && ecoSelect) {
    data.ecoregions.forEach((name) => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      ecoSelect.appendChild(opt);
    });
  }

  function slugify(name) {
    return name.replace(/\s+/g, "_");
  }

  function loadEcoregionChart(name) {
    const img         = document.getElementById("ecoregion-chart");
    const caption     = document.getElementById("ecoregion-caption");
    const placeholder = document.getElementById("chart-placeholder");
    if (!img || !caption || !placeholder) return;
    caption.textContent = name;
    const slug  = slugify(name).toLowerCase();
    const files = window.LSI_ECOREGION_FILES || [];
    const match = files.find((f) =>
      f.toLowerCase().replace(/-/g, "_").startsWith(slug)
    );
    img.alt = `FWI vs FRP — ${name}`;
    if (match) {
      img.src                   = "/assets/ecoregions/" + match;
      img.style.display         = "block";
      placeholder.style.display = "none";
    } else {
      img.src                   = "";
      img.style.display         = "none";
      placeholder.style.display = "flex";
      placeholder.textContent   = `No chart file for "${name}" in assets/ecoregions/`;
    }
  }

  if (ecoSelect) {
    ecoSelect.addEventListener("change", () => loadEcoregionChart(ecoSelect.value));
    loadEcoregionChart(ecoSelect.value);
  }

  /* ── Fire detail panel ── */
  const detailPanel = document.getElementById("fire-detail");

  function showFireDetail(f) {
    if (!detailPanel) return;
    detailPanel.hidden = false;
    detailPanel.innerHTML = `
      <button type="button" class="btn btn-sm" id="close-detail" style="float:right;margin:0">Close</button>
      <h3>Fire detection #${f.id}</h3>
      <p class="detail-eco">${f.ecoregion}</p>
      <dl class="detail-dl">
        <dt>Coordinates</dt>
        <dd>${(+f.lat).toFixed(3)}°N, ${(+f.lon).toFixed(3)}°E</dd>
        <dt>FRP (satellite)</dt>
        <dd>${f.frp} MW — ${f.source}</dd>
        <dt>FWI (CFFDRS)</dt>
        <dd>${(+f.fwi).toFixed(1)}</dd>
        <dt>DSR</dt>
        <dd>${(+f.dsr).toFixed(1)}</dd>
        <dt>Confidence</dt>
        <dd>${f.confidence}</dd>
      </dl>
      <button type="button" class="btn btn-sm" id="fly-to-fire">Zoom to location</button>
    `;
    document.getElementById("fly-to-fire")?.addEventListener("click", () => {
      window._mapFlyTo(+f.lat, +f.lon);
    });
    document.getElementById("close-detail")?.addEventListener("click", () => {
      detailPanel.hidden = true;
    });
    if (ecoSelect && [...ecoSelect.options].some((o) => o.value === f.ecoregion)) {
      ecoSelect.value = f.ecoregion;
    }
    loadEcoregionChart(f.ecoregion);
  }

  /* ── Sidebar collapse ── */
  document.getElementById("sidebar-toggle")?.addEventListener("click", () => {
    document.body.classList.toggle("sidebar-collapsed");
  });

  /* ── Auth UI (optional sign-in; dashboard stays public) ── */
  const btnSignIn = document.getElementById("btn-signin");
  const btnLogout = document.getElementById("btn-logout");

  async function refreshAuthUI() {
    try {
      const res = await fetch("/api/auth/status/");
      const auth = await res.json();
      if (auth.authenticated) {
        if (btnSignIn) btnSignIn.hidden = true;
        if (btnLogout) btnLogout.hidden = false;
      } else {
        if (btnSignIn) btnSignIn.hidden = false;
        if (btnLogout) btnLogout.hidden = true;
      }
    } catch {
      if (btnSignIn) btnSignIn.hidden = false;
      if (btnLogout) btnLogout.hidden = true;
    }
  }

  refreshAuthUI();

  btnLogout?.addEventListener("click", async () => {
    try {
      await fetch("/api/auth/logout/", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CSRFToken": getCsrfToken() },
        credentials: "same-origin",
      });
    } catch { /* ignore */ }
    window.location.href = "/login/";
  });

  function getCsrfToken() {
    const match = document.cookie.match(/csrftoken=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }

})();
