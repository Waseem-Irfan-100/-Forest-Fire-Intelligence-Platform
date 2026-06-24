const OPTIONS = [
  { value: 0,  label: 'Today — 0h (analysis)' },
  { value: 6,  label: 'Today — +6h' },
  { value: 12, label: 'Today — +12h' },
  { value: 18, label: 'Today — +18h' },
  { value: 24, label: 'Day +1 (24h)' },
  { value: 48, label: 'Day +2 (48h)' },
  { value: 72, label: 'Day +3 (72h)' },
];

export default function ForecastSelector({ forecastHour, onForecastChange, validTime }) {
  return (
    <>
      <p className="section-label">Forecast day</p>
      <select
        id="forecast-day-select"
        className="forecast-select"
        aria-label="Select forecast day"
        value={forecastHour}
        onChange={e => onForecastChange(Number(e.target.value))}
      >
        {OPTIONS.map(o => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <p className="forecast-meta">
        Valid time: {validTime || '—'}
      </p>
    </>
  );
}
