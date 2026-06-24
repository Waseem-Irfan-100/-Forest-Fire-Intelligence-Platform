export function frpColor(frp) {
  if (frp >= 1000) return '#ef4444';  // red    — extreme
  if (frp >= 500)  return '#f97316';  // orange — severe
  if (frp >= 200)  return '#eab308';  // amber  — high
  return '#60a5fa';                   // blue   — low
}

export function fwiClass(fwi) {
  if (fwi >= 35) return { label: 'Extreme',   cls: 'risk-extreme'   };
  if (fwi >= 25) return { label: 'Very High', cls: 'risk-very-high' };
  if (fwi >= 15) return { label: 'High',      cls: 'risk-high'      };
  if (fwi >= 5)  return { label: 'Moderate',  cls: 'risk-moderate'  };
  return               { label: 'Low',        cls: 'risk-low'       };
}
