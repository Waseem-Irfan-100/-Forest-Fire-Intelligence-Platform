const LAYERS = [
  { key: 'labels',  label: 'Place labels' },
  { key: 'fires',   label: 'Active fire detections' },
  { key: 'fwiGrid', label: 'FWI forecast grid' },
  { key: 'heat',    label: 'Fire hotspot heatmap' },
];

export default function LayerToggles({ layers, onToggle }) {
  return (
    <>
      <p className="section-label">Map layers</p>
      <ul className="layer-list">
        {LAYERS.map(({ key, label }) => (
          <li key={key}>
            <label>
              <input
                type="checkbox"
                id={`layer-${key}`}
                checked={!!layers[key]}
                onChange={() => onToggle(key)}
              />
              {' '}{label}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}
