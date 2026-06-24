export default function FireDetail({ fire, onClose, onFlyTo }) {
  // fire = the properties object from the clicked MapLibre feature, or null
  if (!fire) return null;

  return (
    <aside
      id="fire-detail"
      aria-label="Fire detection details"
      style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid var(--border)' }}
    >
      <button
        type="button"
        className="btn btn-sm"
        onClick={onClose}
        style={{ float: 'right', margin: 0 }}
      >
        Close
      </button>

      <h3>Fire detection #{fire.id}</h3>
      <p className="detail-eco">{fire.ecoregion}</p>

      <dl className="detail-dl">
        <dt>Coordinates</dt>
        <dd>{(+fire.lat).toFixed(3)}°N, {(+fire.lon).toFixed(3)}°E</dd>

        <dt>FRP (satellite)</dt>
        <dd>{fire.frp} MW — {fire.source}</dd>

        <dt>FWI (CFFDRS)</dt>
        <dd>{(+fire.fwi).toFixed(1)}</dd>

        <dt>DSR</dt>
        <dd>{(+fire.dsr).toFixed(1)}</dd>

        <dt>Confidence</dt>
        <dd>{fire.confidence}</dd>
      </dl>

      <button
        type="button"
        className="btn btn-sm"
        id="fly-to-fire"
        onClick={() => onFlyTo(+fire.lat, +fire.lon)}
        style={{ marginTop: '10px' }}
      >
        Zoom to location
      </button>
    </aside>
  );
}
