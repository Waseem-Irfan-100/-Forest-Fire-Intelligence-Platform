import { ECOREGION_FILES, ECOREGION_NAMES } from '../../utils/ecoregionsFiles';

function slugify(name) {
  return name.replace(/\s+/g, '_').toLowerCase();
}

function findChartFile(name) {
  const slug = slugify(name);
  return ECOREGION_FILES.find(f =>
    f.toLowerCase().replace(/-/g, '_').startsWith(slug)
  ) || null;
}

export default function EcoregionChart({ selectedName, onSelect }) {
  const match = selectedName ? findChartFile(selectedName) : null;

  return (
    <>
      <select
        id="ecoregion-select"
        aria-label="Select ecoregion"
        value={selectedName || ''}
        onChange={e => onSelect(e.target.value)}
      >
        <option value="">— Select ecoregion —</option>
        {ECOREGION_NAMES.map(name => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>

      <div className="chart-box">
        <p id="ecoregion-caption">
          {selectedName || 'Select an ecoregion'}
        </p>

        {match ? (
          <img
            id="ecoregion-chart"
            src={`/assets/ecoregions/${match}`}
            alt={`FWI vs FRP — ${selectedName}`}
            style={{ display: 'block', width: '100%', height: 'auto' }}
          />
        ) : (
          <div id="chart-placeholder">
            {selectedName
              ? `No chart file for "${selectedName}" in assets/ecoregions/`
              : 'Chart image loads from assets/ecoregions/ when available.'}
          </div>
        )}
      </div>
    </>
  );
}
