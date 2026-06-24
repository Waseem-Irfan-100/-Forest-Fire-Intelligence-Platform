const BOUNDARIES = [
  { key: 'states',    label: 'State boundaries',      swatchStyle: { background: '#fb923c', height: '3px', borderRadius: '2px' } },
  { key: 'districts', label: 'District boundaries',   swatchStyle: { borderBottom: '2px dashed #facc15', background: 'none' } },
  { key: 'divisions', label: 'Division / sub-district', swatchStyle: { borderBottom: '2px dotted #818cf8', background: 'none' } },
];

export default function BoundaryToggles({ boundaries, onToggle }) {
  return (
    <>
      <p className="section-label">Administrative boundaries</p>
      <ul className="layer-list">
        {BOUNDARIES.map(({ key, label, swatchStyle }) => (
          <li key={key}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
              <input
                type="checkbox"
                id={`layer-${key}`}
                checked={!!boundaries[key]}
                onChange={() => onToggle(key)}
              />
              <span style={{ display: 'inline-block', width: '22px', flexShrink: 0, ...swatchStyle }} />
              {label}
            </label>
          </li>
        ))}
      </ul>
    </>
  );
}
