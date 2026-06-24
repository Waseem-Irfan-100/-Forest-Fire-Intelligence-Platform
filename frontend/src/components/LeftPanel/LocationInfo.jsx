export default function LocationInfo({ location }) {
  // location = { coords, state, district, subdiv } or null
  if (!location) return null;

  return (
    <div id="loc-section">
      <p className="section-label">Selected location</p>
      <div className="loc-coords">{location.coords || '—'}</div>
      <div className="loc-rows">
        <div className="loc-row">
          <span className="loc-key">State</span>
          <span className="loc-val">{location.state || '—'}</span>
        </div>
        <div className="loc-row">
          <span className="loc-key">District</span>
          <span className="loc-val">{location.district || '—'}</span>
        </div>
        <div className="loc-row">
          <span className="loc-key">Sub-division</span>
          <span className="loc-val">{location.subdiv || '—'}</span>
        </div>
      </div>
    </div>
  );
}
