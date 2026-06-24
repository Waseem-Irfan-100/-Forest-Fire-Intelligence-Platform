export async function fetchFwiMeta(forecastHour) {
  try {
    const res = await fetch(`/api/fwi/meta/?forecast_hour=${forecastHour}`);
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
    return payload;
  } catch (err) {
    console.warn('[LSI] FWI meta failed:', err.message);
    return null;
  }
}

export async function fetchFwiGrid(forecastHour) {
  try {
    const res = await fetch(`/api/fwi/?forecast_hour=${forecastHour}`);
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.error || `HTTP ${res.status}`);
    return payload;
  } catch (err) {
    console.warn('[LSI] FWI grid failed:', err.message);
    return { type: 'FeatureCollection', features: [] };
  }
}

export async function fetchFIRMS() {
  try {
    const res = await fetch('/api/fires/');
    const payload = await res.json();
    if (!res.ok) {
      console.error('FIRMS proxy error:', payload?.error || `HTTP ${res.status}`);
      return [];
    }
    return Array.isArray(payload) ? payload : [];
  } catch (err) {
    console.error('FIRMS Fetch Failed:', err);
    return [];
  }
}

export async function fetchFwiPoint(lat, lon, forecastHour) {
  const res = await fetch(
    `/api/fwi-point/?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}&forecast_hour=${forecastHour}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
