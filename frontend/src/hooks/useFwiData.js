import { useState, useEffect, useCallback } from 'react';
import { fetchFwiMeta, fetchFwiGrid } from '../api/fire';

export function useFwiData() {
  const [forecastHour, setForecastHour]     = useState(0);
  const [indices, setIndices]               = useState(null);   // { fwi, ffmc, dmc, dc, isi, bui, dsr }
  const [grid, setGrid]                     = useState(null);   // GeoJSON FeatureCollection
  const [validTime, setValidTime]           = useState(null);   // human readable time string
  const [availableHours, setAvailableHours] = useState([]);    // which forecast hours exist
  const [loading, setLoading]               = useState(false);
  const [updatedAt, setUpdatedAt]           = useState(null);

  const loadForecast = useCallback(async (hour) => {
    setLoading(true);
    try {
      // Fetch meta (indices + available hours) and grid in parallel
      const [meta, gridData] = await Promise.all([
        fetchFwiMeta(hour),
        fetchFwiGrid(hour),
      ]);

      if (meta) {
        setIndices(meta.indices || null);
        setUpdatedAt(meta.updated || null);
        setAvailableHours(meta.available || []);

        // Find the valid time for this specific forecast hour
        const match = (meta.available || []).find(a => a.forecast_hour === hour);
        setValidTime(
          match?.valid_time
            ? `Valid time: ${match.valid_time}`
            : meta.updated
              ? `Updated: ${meta.updated}`
              : null
        );
      }

      setGrid(gridData);
      setForecastHour(hour);

    } catch (err) {
      console.warn('[LSI] FWI load failed:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load forecast hour 0 (Today) on first mount
  useEffect(() => {
    loadForecast(0);
  }, [loadForecast]);

  return {
    forecastHour,
    indices,
    grid,
    validTime,
    availableHours,
    loading,
    updatedAt,
    loadForecast,   // call this when user changes the dropdown
  };
}
