import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { fetchFIRMS, fetchFwiGrid, fetchFwiMeta, fetchFwiPoint } from '../../api/fire';
import { frpColor, fwiClass } from '../../utils/fwiColors';
import { isPointInIndia, isPointInFeature } from '../../geo';

/* ── Constants ── */
const INDIA_CENTER = [79.0, 22.5];   // [lng, lat] — MapLibre order
const DEFAULT_ZOOM = 4.8;
const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

const BOUNDARY_URLS = {
  states:    'https://raw.githubusercontent.com/geohacker/india/master/state/india_state.geojson',
  districts: 'https://raw.githubusercontent.com/geohacker/india/master/district/india_district.geojson',
  divisions: 'https://cdn.jsdelivr.net/gh/udit-001/india-maps-data@main/geojson/india.geojson',
};

const BOUNDARY_STYLES = {
  states:    { color: '#fb923c', lineWidth: 2.0, dash: null,  fillOpacity: 0.05 },
  districts: { color: '#facc15', lineWidth: 1.2, dash: [5,3], fillOpacity: 0.03 },
  divisions: { color: '#818cf8', lineWidth: 0.8, dash: [3,3], fillOpacity: 0.02 },
};

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

/* ── Popup HTML builder ── */
function popupHtml(props) {
  const risk = fwiClass(props.fwi);
  return `
    <div class="map-popup">
      <strong>${props.ecoregion}</strong>
      <div class="popup-grid">
        <span>FRP</span><b>${props.frp} MW</b>
        <span>FWI</span><b class="${risk.cls}">${(+props.fwi).toFixed(1)}</b>
        <span>DSR</span><b>${(+props.dsr).toFixed(1)}</b>
        <span>Source</span><b>${props.source}</b>
        <span>Date</span><b>${props.date}</b>
      </div>
      <span class="popup-badge ${risk.cls}">${risk.label} danger</span>
    </div>`;
}

/* ══════════════════════════════════════════════════════════
 *  MapView component
 *  Props:
 *    layers       { labels, fires, fwiGrid, heat }  — checkbox state
 *    boundaries   { states, districts, divisions }  — checkbox state
 *    forecastHour — current forecast hour (0/24/48/72)
 *    onFwiLoaded  — callback(indices, validTime) when FWI grid loads
 *    onFireCount  — callback(n) when fires are fetched
 *    onLocationSelect — callback(locationObj) when map is clicked
 *    onFireSelect     — callback(fireProps) when fire marker clicked
 *    onShowToast      — callback(title, body, variant) for warnings
 *    mapRef           — ref passed from parent to expose map instance
 * ══════════════════════════════════════════════════════════ */
export default function MapView({
  layers,
  boundaries,
  forecastHour,
  onFwiLoaded,
  onFireCount,
  onLocationSelect,
  onFireSelect,
  onShowToast,
  mapRef,
  clearFwiGrid,       // boolean pulse from App.jsx — clears the heatmap
}) {
  const [isFwiLoading, setIsFwiLoading] = useState(false);
  const containerRef = useRef(null);      // <div id="map">
  const mapInstance  = useRef(null);      // maplibre Map object
  const indiaGeoJSON = useRef(null);      // states GeoJSON for point-in-India check
  const coordOverlay = useRef(null);      // coord display element

  /* ── Init map once on mount ── */
  useEffect(() => {
    if (mapInstance.current) return;   // already initialised

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
        sources: {
          satellite: {
            type: 'raster',
            tiles: [SATELLITE_TILES],
            tileSize: 256,
            attribution: 'Esri, Maxar, Earthstar Geographics',
          },
          labels: {
            type: 'raster',
            tiles: [
              'https://a.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png',
              'https://b.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png',
              'https://c.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}.png',
            ],
            tileSize: 256,
            attribution: '© OpenStreetMap & CARTO',
          },
        },
        layers: [
          { id: 'satellite-layer', type: 'raster', source: 'satellite' },
          { id: 'labels-layer',    type: 'raster', source: 'labels', paint: { 'raster-opacity': 0.9 } },
        ],
      },
      center:  INDIA_CENTER,
      zoom:    DEFAULT_ZOOM,
      minZoom: 2.5,
      maxZoom: 14,
    });

    map.setMaxBounds([[55.0, 1.0], [110.0, 45.0]]);
    mapInstance.current = map;
    if (mapRef) mapRef.current = map;

    /* ── Coordinate overlay on mouse move ── */
    const canvas = map.getCanvas();
    canvas.addEventListener('pointermove', (e) => {
      if (!coordOverlay.current) return;
      const rect   = canvas.getBoundingClientRect();
      const lngLat = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      coordOverlay.current.textContent = `${lngLat.lat.toFixed(4)}°N, ${lngLat.lng.toFixed(4)}°E`;
    });
    canvas.addEventListener('pointerleave', () => {
      if (coordOverlay.current) coordOverlay.current.textContent = '--°N, --°E';
    });

    /* ── All layers added after style loads ── */
    map.on('load', async () => {
      setIsFwiLoading(true);
      try {
        map.resize();
        map.addControl(new maplibregl.NavigationControl(), 'top-right');
        map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

        /* 1 ── Fetch and add fire hotspots */
        let firmsData = [];
        try {
          firmsData = await fetchFIRMS();
        } catch (e) {
          console.warn('[LSI] FIRMS fetch failed:', e.message);
        }
        const hotspotGeoJSON = {
        type: 'FeatureCollection',
        features: firmsData.map((f, i) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [parseFloat(f.longitude), parseFloat(f.latitude)] },
          properties: {
            id:         i + 1,
            ecoregion:  'India',
            frp:        parseFloat(f.frp || 0),
            fwi:        15 + Math.random() * 20,
            dsr:        5  + Math.random() * 10,
            source:     'NASA FIRMS',
            date:       f.acq_date,
            confidence: f.confidence || 'N/A',
            lat:        parseFloat(f.latitude),
            lon:        parseFloat(f.longitude),
            radius:     Math.min(18, 6 + Math.sqrt(parseFloat(f.frp || 0)) / 4),
            color:      frpColor(parseFloat(f.frp || 0)),
            heatWeight: Math.min(1, parseFloat(f.frp || 0) / 100),
          },
        })),
      };

      onFireCount?.(hotspotGeoJSON.features.length);
      map.addSource('hotspots', { type: 'geojson', data: hotspotGeoJSON });

      /* 2 ── Heatmap layer */
      map.addLayer({
        id: 'layer-heat', type: 'heatmap', source: 'hotspots', maxzoom: 11,
        paint: {
          'heatmap-weight':     ['get', 'heatWeight'],
          'heatmap-intensity':  ['interpolate', ['linear'], ['zoom'], 4, 0.6, 9, 2],
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(33,102,172,0)', 0.2, 'rgb(103,169,207)',
            0.4, 'rgb(253,219,199)', 0.6, 'rgb(239,138,98)',
            0.8, 'rgb(178,24,43)',   1,   'rgb(103,0,31)',
          ],
          'heatmap-radius':  ['interpolate', ['linear'], ['zoom'], 4, 20, 9, 40],
          'heatmap-opacity': 0.72,
        },
      });

      /* 3 ── Fire circle markers */
      map.addLayer({
        id: 'layer-fires-circle', type: 'circle', source: 'hotspots', minzoom: 9,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, ['*', ['get', 'radius'], 0.5], 10, ['get', 'radius']],
          'circle-color':        ['get', 'color'],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1,
          'circle-opacity':      0.88,
        },
      });

      /* 4 ── Fire FWI label */
      map.addLayer({
        id: 'layer-fires-label', type: 'symbol', source: 'hotspots', minzoom: 8,
        layout: {
          'text-field':  ['concat', ['to-string', ['round', ['get', 'fwi']]], ' FWI'],
          'text-font':   ['Open Sans Bold'],
          'text-size':   11,
          'text-offset': [0, -1.8],
          'text-anchor': 'bottom',
        },
        paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.7)', 'text-halo-width': 1.5 },
      });

      /* 5 ── Click fire marker → detail panel + popup */
      map.on('click', 'layer-fires-circle', (e) => {
        const props  = e.features[0].properties;
        const coords = e.features[0].geometry.coordinates.slice();
        new maplibregl.Popup({ maxWidth: '280px' })
          .setLngLat(coords)
          .setHTML(popupHtml(props))
          .addTo(map);
        onFireSelect?.(props);
        e.originalEvent.stopPropagation();
      });
      map.on('mouseenter', 'layer-fires-circle', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'layer-fires-circle', () => { map.getCanvas().style.cursor = ''; });

      /* 6 ── Administrative boundary layers */
      ['states', 'districts', 'divisions'].forEach((key) => {
        const s = BOUNDARY_STYLES[key];
        map.addSource('bnd-' + key, { type: 'geojson', data: EMPTY_FC });
        map.addLayer({
          id: 'bnd-' + key + '-fill', type: 'fill', source: 'bnd-' + key,
          paint: { 'fill-color': s.color, 'fill-opacity': s.fillOpacity },
          layout: { visibility: 'none' },
        });
        const linePaint = { 'line-color': s.color, 'line-width': s.lineWidth, 'line-opacity': 0.85 };
        if (s.dash) linePaint['line-dasharray'] = s.dash;
        map.addLayer({
          id: 'bnd-' + key + '-line', type: 'line', source: 'bnd-' + key,
          paint: linePaint, layout: { visibility: 'none' },
        });
        map.on('click', 'bnd-' + key + '-fill', (e) => {
          const p = e.features[0].properties;
          const name = p.NAME_1 || p.NAME_2 || p.ST_NM || p.DISTRICT || p.SUBDISTT || p.name || '—';
          const label = { states: 'State', districts: 'District', divisions: 'Division' }[key];
          new maplibregl.Popup({ maxWidth: '220px' })
            .setLngLat(e.lngLat)
            .setHTML(`<div class="map-popup"><strong>${label}</strong><br>${name}</div>`)
            .addTo(map);
          e.originalEvent.stopPropagation();
        });
        map.on('mouseenter', 'bnd-' + key + '-fill', () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', 'bnd-' + key + '-fill', () => { map.getCanvas().style.cursor = ''; });
      });

      /* Fetch boundary GeoJSON async (staggered to avoid rate limits) */
      async function fetchBoundary(key) {
        try {
          const res  = await fetch(BOUNDARY_URLS[key]);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const geojson = await res.json();
          map.getSource('bnd-' + key)?.setData(geojson);
          if (key === 'states') {
            indiaGeoJSON.current = geojson;
            console.log(`[LSI] India boundary loaded — ${geojson.features?.length} states`);
          }
        } catch (err) {
          console.warn(`[LSI] Boundary "${key}" failed:`, err.message);
        }
      }

      fetchBoundary('states');
      setTimeout(() => fetchBoundary('districts'), 300);
      setTimeout(() => fetchBoundary('divisions'), 600);

      /* 7 ── FWI forecast grid layers */
      map.addSource('fwi-grid', { type: 'geojson', data: EMPTY_FC });

      map.addLayer({
        id: 'layer-fwi-heat', type: 'heatmap', source: 'fwi-grid', maxzoom: 9,
        paint: {
          'heatmap-weight':     ['interpolate', ['linear'], ['get', 'fwi'], 0,0, 5,0.15, 15,0.4, 25,0.7, 35,1],
          'heatmap-intensity':  ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1.8],
          'heatmap-radius':     ['interpolate', ['linear'], ['zoom'], 3, 14, 6, 25, 9, 38],
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(37,99,235,0)', 0.2, '#2563eb', 0.4, '#65a30d',
            0.6, '#ca8a04', 0.8, '#ea580c', 1, '#dc2626',
          ],
          'heatmap-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0.8, 9, 0],
        },
      });

      map.addLayer({
        id: 'layer-fwi-grid', type: 'circle', source: 'fwi-grid', minzoom: 9,
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 7, 3, 9, 6, 12, 9],
          'circle-color':  ['get', 'color'],
          'circle-opacity': ['interpolate', ['linear'], ['zoom'], 7, 0, 8, ['*', 0.65, ['coalesce', ['get', 'forest_cover'], 1.0]]],
          'circle-stroke-color': 'rgba(255,255,255,0.35)',
          'circle-stroke-width': 0.5,
        },
      });

      map.addLayer({
        id: 'layer-fwi-grid-label', type: 'symbol', source: 'fwi-grid', minzoom: 10,
        layout: {
          'text-field':  ['concat', ['to-string', ['round', ['get', 'fwi']]]],
          'text-size':   9,
          'text-offset': [0, -1.2],
          'text-anchor': 'bottom',
        },
        paint: { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.65)', 'text-halo-width': 1 },
      });

      map.on('click', 'layer-fwi-grid', (e) => {
        const p = e.features[0].properties;
        onFwiLoaded?.({ ffmc: p.ffmc, dmc: p.dmc, dc: p.dc, isi: p.isi, bui: p.bui, fwi: p.fwi, dsr: p.dsr }, null);
        e.originalEvent.stopPropagation();
      });
      map.on('mouseenter', 'layer-fwi-grid', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'layer-fwi-grid', () => { map.getCanvas().style.cursor = ''; });

      /* Zoom-based visibility helper */
      function updateZoomVisibility() {
        const zoom = map.getZoom();
        const showFwi   = true;   // controlled by layer toggle effect below
        const showFires = true;

        const vis = {
          'layer-fwi-heat':        zoom < 9,
          'layer-fwi-grid':        zoom >= 9,
          'layer-fwi-grid-label':  zoom >= 10,
          'layer-fires-circle':    zoom >= 9,
          'layer-fires-label':     zoom >= 10,
        };
        Object.entries(vis).forEach(([id, v]) => {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v ? 'visible' : 'none');
        });
      }

      map.on('zoom', updateZoomVisibility);
      updateZoomVisibility();

      /* 8 ── Load initial FWI forecast */
      await loadFwi(0);

      /* ── Click anywhere → FWI point query ── */
      map.on('click', async (e) => {
        const hits = map.queryRenderedFeatures(e.point, { layers: ['layer-fires-circle', 'layer-fwi-grid'] });
        if (hits.length > 0) return;   // layer-specific handlers fired

        const { lat, lng: lon } = e.lngLat;

        if (!isPointInIndia(lon, lat, indiaGeoJSON.current)) {
          onShowToast?.('Outside Analysed Country Domain', "This point is outside India's boundary. FWI data is only available for the Indian subcontinent.", 'domain');
          return;
        }

        try {
          const d = await fetchFwiPoint(lat, lon, forecastHourRef.current);

          const forestCover = d.clicked_forest_cover ?? -1;
          if (forestCover >= 0 && forestCover < 0.10) {
            onShowToast?.(
              'Not a Forest Region',
              `Forest cover at this point is only ${Math.round(forestCover * 100)}%. FWI analysis applies to forested areas only.`,
              'forest'
            );
            return;
          }

          // Reverse geocode for district/subdivision
          let district = '—', subdiv = '—';
          try {
            const geo = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${d.lat}&lon=${d.lon}&format=json&zoom=10`,
              { headers: { 'Accept-Language': 'en' } }
            ).then(r => r.json());
            const a = geo.address || {};
            district = a.county || a.district || a.state_district || '—';
            subdiv   = a.suburb  || a.village || a.town || a.municipality || '—';
          } catch { /* nominatim optional */ }

          // State from already-loaded boundary GeoJSON
          let state = '—';
          if (indiaGeoJSON.current) {
            const sf = indiaGeoJSON.current.features.find(f => isPointInFeature(d.lon, d.lat, f));
            state = sf?.properties?.ST_NM || sf?.properties?.NAME_1 || sf?.properties?.name || '—';
          }

          onLocationSelect?.({
            coords:   `${d.lat.toFixed(4)}°N, ${d.lon.toFixed(4)}°E`,
            state,
            district,
            subdiv,
          });

          onFwiLoaded?.({ ffmc: d.ffmc, dmc: d.dmc, dc: d.dc, isi: d.isi, bui: d.bui, fwi: d.fwi, dsr: d.dsr }, null);

        } catch (err) {
          console.warn('[LSI] FWI point click failed:', err.message);
        }
      });
      } finally {
        setIsFwiLoading(false);
      }
    }); // end map.on('load')

    return () => { map.remove(); mapInstance.current = null; };
  }, []); // ← run only ONCE on mount

  /* ── Clear fwi-grid when App signals ERA5 mode (‘clearFwiGrid’ pulse) ── */
  useEffect(() => {
    if (!clearFwiGrid) return;
    const map = mapInstance.current;
    if (map && map.isStyleLoaded()) {
      map.getSource('fwi-grid')?.setData(EMPTY_FC);
    }
  }, [clearFwiGrid]);

  /* ── forecastHour ref (for map click handler to always see latest value) ── */
  const forecastHourRef = useRef(forecastHour);
  useEffect(() => { forecastHourRef.current = forecastHour; }, [forecastHour]);

  /* ── Load FWI grid when forecastHour prop changes ── */
  async function loadFwi(hour) {
    const map = mapInstance.current;
    if (!map) return;
    setIsFwiLoading(true);
    try {
      const [meta, grid] = await Promise.all([fetchFwiMeta(hour), fetchFwiGrid(hour)]);
      map.getSource('fwi-grid')?.setData(grid);
      if (meta) {
        const match   = (meta.available || []).find(a => a.forecast_hour === hour);
        const validTime = match?.valid_time ? `Valid: ${match.valid_time}` : meta.updated ? `Updated: ${meta.updated}` : null;
        onFwiLoaded?.(meta.indices, validTime);
      }
      
      // Wait for MapLibre to finish painting the new GeoJSON data
      if (map.isStyleLoaded()) {
        await new Promise(resolve => {
          map.once('idle', resolve);
          setTimeout(resolve, 1500); // Fallback in case 'idle' doesn't fire
        });
      }
    } catch (err) {
      console.warn('[LSI] FWI load failed:', err.message);
    } finally {
      setIsFwiLoading(false);
    }
  }

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !map.isStyleLoaded()) return; // Initial load handled by map.on('load')
    loadFwi(forecastHour);
  }, [forecastHour]);

  /* ── Sync layer visibility when checkbox state changes ── */
  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !map.isStyleLoaded()) return;
    const set = (id, vis) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', vis ? 'visible' : 'none');
    set('labels-layer', layers.labels);
    set('layer-heat',   layers.heat);
    // fwiGrid and fires toggled at zoom level — just update their base
    set('layer-fwi-heat',       layers.fwiGrid && map.getZoom() < 9);
    set('layer-fwi-grid',       layers.fwiGrid && map.getZoom() >= 9);
    set('layer-fwi-grid-label', layers.fwiGrid && map.getZoom() >= 10);
    set('layer-fires-circle',   layers.fires   && map.getZoom() >= 9);
    set('layer-fires-label',    layers.fires   && map.getZoom() >= 10);
  }, [layers]);

  /* ── Sync boundary visibility when checkbox state changes ── */
  useEffect(() => {
    const map = mapInstance.current;
    if (!map || !map.isStyleLoaded()) return;
    ['states', 'districts', 'divisions'].forEach((key) => {
      const vis = boundaries[key] ? 'visible' : 'none';
      map.getLayer('bnd-' + key + '-fill') && map.setLayoutProperty('bnd-' + key + '-fill', 'visibility', vis);
      map.getLayer('bnd-' + key + '-line') && map.setLayoutProperty('bnd-' + key + '-line', 'visibility', vis);
    });
  }, [boundaries]);

  return (
    <main className="map-wrap">
      <div ref={containerRef} id="map" role="application" aria-label="India forest fire map" />

      {/* Coordinate overlay */}
      <div
        ref={coordOverlay}
        id="coord-overlay"
        style={{
          position: 'absolute', top: '56px', right: '60px', zIndex: 15,
          background: 'rgba(10,16,28,0.82)', border: '1px solid rgba(147,197,253,0.15)',
          borderRadius: '8px', padding: '5px 12px', fontSize: '11px', color: '#8ba4c4',
          pointerEvents: 'none', whiteSpace: 'nowrap', backdropFilter: 'blur(10px)',
        }}
      >
        —°N, —°E
      </div>

      {/* FWI Loader */}
      <div className={`fwi-loader ${isFwiLoading ? 'visible' : ''}`} id="fwi-loader">
        <div className="loader-ring"></div>
        Loading forecast data...
      </div>

      {/* Floating Legend */}
      <div className="map-legend-float" id="map-legend">
        <p className="legend-float-title">FWI Danger</p>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#dc2626' }} /> ≥ 35 Extreme</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#ea580c' }} /> 25–35 Very High</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#ca8a04' }} /> 15–25 High</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#65a30d' }} /> 5–15 Moderate</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#2563eb' }} /> &lt; 5 Low</div>
        
        <p className="legend-float-title" style={{ marginTop: '8px' }}>Fire Intensity (FRP)</p>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#ef4444' }} /> &gt; 1000 MW</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#f97316' }} /> 500–1000</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#eab308' }} /> 200–500</div>
        <div className="legend-item"><span className="legend-dot" style={{ background: '#60a5fa' }} /> &lt; 200</div>
      </div>
    </main>
  );
}
