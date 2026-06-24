const CARDS = [
  { key: 'fwi',  abbr: 'FWI',  name: 'Fire Weather Index',  highlight: true },
  { key: 'ffmc', abbr: 'FFMC', name: 'Fine Fuel Moisture',   highlight: false },
  { key: 'dmc',  abbr: 'DMC',  name: 'Duff Moisture',        highlight: false },
  { key: 'dc',   abbr: 'DC',   name: 'Drought Code',         highlight: false },
  { key: 'isi',  abbr: 'ISI',  name: 'Initial Spread',       highlight: false },
  { key: 'bui',  abbr: 'BUI',  name: 'Build-up Index',       highlight: false },
  { key: 'dsr',  abbr: 'DSR',  name: 'Daily Severity',       highlight: false },
];

export default function FwiIndexGrid({ indices }) {
  return (
    <div className="index-grid">
      {CARDS.map(({ key, abbr, name, highlight }) => (
        <div
          key={key}
          className={`index-card${highlight ? ' fwi-highlight' : ''}`}
        >
          <div className="abbr">{abbr}</div>
          <div className="val">
            {indices?.[key] != null ? Number(indices[key]).toFixed(1) : '—'}
          </div>
          <div className="name">{name}</div>
        </div>
      ))}
    </div>
  );
}
