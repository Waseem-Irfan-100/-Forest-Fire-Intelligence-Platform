// Checks if a point [lng, lat] is inside a polygon ring
function raycastInPolygon(lngLat, ring) {
  const [lng, lat] = lngLat;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const crosses = ((yi > lat) !== (yj > lat)) &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

// Checks if a point is inside a GeoJSON Feature (Polygon or MultiPolygon)
export function isPointInFeature(lng, lat, feature) {
  const geom = feature.geometry;
  if (!geom) return false;
  const polygons = geom.type === 'Polygon'
    ? [geom.coordinates]
    : geom.coordinates;
  return polygons.some((poly) => raycastInPolygon([lng, lat], poly[0]));
}

// Main check: bounding box first (fast), then precise polygon
export function isPointInIndia(lng, lat, indiaStatesGeoJSON = null) {
  const inBBox = lat >= 6.5 && lat <= 37.6 && lng >= 68.0 && lng <= 97.5;
  if (!inBBox) return false;
  if (!indiaStatesGeoJSON) return true; // GeoJSON not loaded yet, allow it
  return indiaStatesGeoJSON.features.some(f => isPointInFeature(lng, lat, f));
}
