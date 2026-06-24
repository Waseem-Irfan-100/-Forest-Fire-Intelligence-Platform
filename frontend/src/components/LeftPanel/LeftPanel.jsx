import { useState, useEffect } from 'react';
import FwiIndexGrid     from './FwiIndexGrid';
import ForecastSelector from './ForecastSelector';
import LayerToggles     from './LayerToggles';
import BoundaryToggles  from './BoundaryToggles';
import LocationInfo     from './LocationInfo';
import CffdrsFlow       from './CffdrsFlow';

export default function LeftPanel({
  indices,
  forecastHour,
  onForecastChange,
  validTime,
  layers,
  onLayerToggle,
  boundaries,
  onBoundaryToggle,
  location,
  onSourceChange,   // callback(source) so App.jsx can react
}) {
  const [collapsed,  setCollapsed]  = useState(false);
  const [dataSource, setDataSource] = useState('ecmwf');   // 'ecmwf' | 'era5'
  const [era5Start,  setEra5Start]  = useState('');
  const [era5End,    setEra5End]    = useState('');
  const [era5Hour,   setEra5Hour]   = useState(0);         // 0–23
  const [era5EndHour, setEra5EndHour] = useState(23);      // 0–23, default end of day

  const isEra5 = dataSource === 'era5';

  // Tell App.jsx whenever source changes so it can reset indices + clear map
  useEffect(() => {
    onSourceChange?.(dataSource);
  }, [dataSource]);

  return (
    <>
      {/* Floating toggle tab */}
      <button
        className={`panel-tab left-tab${collapsed ? ' panel-collapsed' : ''}`}
        id="left-toggle"
        aria-label="Toggle left panel"
        onClick={() => setCollapsed(c => !c)}
      >
        {collapsed ? '›' : '‹'}
      </button>

      {/* Sidebar itself */}
      <aside className={`sidebar${collapsed ? ' collapsed' : ''}`} id="left-panel">
        <h2>Fire weather indices</h2>
        <p style={{ fontSize: '12px', color: 'var(--muted)', lineHeight: 1.5 }}>
          National mean · {isEra5 ? 'ERA5 0.25° · NG_FWI' : 'ECMWF 0.25° · NG_FWI'}
        </p>

        {/* ── Source toggle switch ── */}
        <div className="source-toggle-wrap">
          <span className={`source-toggle-label ${isEra5 ? 'active' : ''}`}>ERA5</span>
          <button
            id="source-toggle-switch"
            className={`source-toggle-track ${isEra5 ? 'track-era5' : 'track-ecmwf'}`}
            onClick={() => setDataSource(s => s === 'ecmwf' ? 'era5' : 'ecmwf')}
            aria-label="Toggle data source"
            role="switch"
            aria-checked={isEra5}
          >
            <span className={`source-toggle-thumb ${isEra5 ? 'thumb-left' : 'thumb-right'}`} />
          </button>
          <span className={`source-toggle-label ${!isEra5 ? 'active' : ''}`}>ECMWF</span>
        </div>

        {/* ── ERA5 date range picker (only when ERA5 is active) ── */}
        {isEra5 && (
          <div className="era5-date-section">
            <p className="section-label" style={{ marginTop: 0 }}>ERA5 Analysis Period</p>

            {/* ── Start date + Start hour ── */}
            <div className="era5-date-row">
              <label className="era5-date-label">
                <span>Start date</span>
                <input
                  id="era5-start-date"
                  type="date"
                  className="era5-date-input"
                  value={era5Start}
                  max={era5End || undefined}
                  onChange={e => {
                    setEra5Start(e.target.value);
                    // If end is same day and end hour ≤ new start hour, push end hour forward
                    if (e.target.value === era5End && era5EndHour <= era5Hour) {
                      setEra5EndHour(Math.min(23, era5Hour + 1));
                    }
                  }}
                />
              </label>
              <label className="era5-date-label">
                <span>Start hour (UTC)</span>
                <select
                  id="era5-start-hour"
                  className="era5-date-input"
                  value={era5Hour}
                  onChange={e => {
                    const h = Number(e.target.value);
                    setEra5Hour(h);
                    // Keep end hour valid on same day
                    if (era5Start === era5End && era5EndHour <= h) {
                      setEra5EndHour(Math.min(23, h + 1));
                    }
                  }}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>{String(h).padStart(2, '0')}:00 UTC</option>
                  ))}
                </select>
              </label>
            </div>

            {/* ── End date + End hour ── */}
            <div className="era5-date-row" style={{ marginTop: '8px' }}>
              <label className="era5-date-label">
                <span>End date</span>
                <input
                  id="era5-end-date"
                  type="date"
                  className="era5-date-input"
                  value={era5End}
                  min={era5Start || undefined}
                  onChange={e => {
                    setEra5End(e.target.value);
                    // Same day: ensure end hour > start hour
                    if (e.target.value === era5Start && era5EndHour <= era5Hour) {
                      setEra5EndHour(Math.min(23, era5Hour + 1));
                    }
                  }}
                />
              </label>
              <label className="era5-date-label">
                <span>End hour (UTC)</span>
                <select
                  id="era5-end-hour"
                  className="era5-date-input"
                  value={era5EndHour}
                  onChange={e => setEra5EndHour(Number(e.target.value))}
                >
                  {Array.from({ length: 24 }, (_, h) => {
                    const sameDay = era5Start === era5End;
                    const disabled = sameDay && h <= era5Hour;
                    return (
                      <option key={h} value={h} disabled={disabled}>
                        {String(h).padStart(2, '0')}:00 UTC{disabled ? ' ✕' : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>

            {/* ── Submit ── */}
            <button
              id="era5-submit-btn"
              className="btn btn-primary btn-sm"
              disabled={
                !era5Start || !era5End ||
                (era5Start === era5End && era5EndHour <= era5Hour)
              }
              style={{ width: '100%', justifyContent: 'center', marginTop: '10px' }}
            >
              <i className="ti ti-player-play" aria-hidden="true" />
              Load ERA5 Playback
            </button>
          </div>
        )}

        {/* ── Live ECMWF controls (hidden in ERA5 mode) ── */}
        {!isEra5 && (
          <ForecastSelector
            forecastHour={forecastHour}
            onForecastChange={onForecastChange}
            validTime={validTime}
          />
        )}

        <FwiIndexGrid indices={indices} />

        <LocationInfo location={location} />

        <p className="section-label">CFFDRS pipeline</p>
        <CffdrsFlow />

        <LayerToggles layers={layers} onToggle={onLayerToggle} />

        <BoundaryToggles boundaries={boundaries} onToggle={onBoundaryToggle} />
      </aside>
    </>
  );
}
