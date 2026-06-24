import { useState } from 'react';
import EcoregionChart from './EcoregionChart';
import FireDetail     from './FireDetail';

export default function RightPanel({ selectedFire, onFireClose, onFlyTo }) {
  const [collapsed,    setCollapsed]    = useState(true);   // starts collapsed (matches old JS behaviour)
  const [ecoregionName, setEcoregionName] = useState('');

  return (
    <>
      {/* Floating toggle tab */}
      <button
        className={`panel-tab right-tab${collapsed ? ' panel-collapsed' : ''}`}
        id="right-toggle"
        aria-label="Toggle right panel"
        onClick={() => setCollapsed(c => !c)}
      >
        {collapsed ? '‹' : '›'}
      </button>

      {/* Panel itself */}
      <aside className={`right-panel${collapsed ? ' collapsed' : ''}`} id="right-panel">
        <h2>Ecoregion analysis</h2>
        <p style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '12px' }}>
          FWI vs mean FRP — scholarly baseline plots
        </p>

        <EcoregionChart
          selectedName={ecoregionName}
          onSelect={setEcoregionName}
        />

        <FireDetail
          fire={selectedFire}
          onClose={onFireClose}
          onFlyTo={onFlyTo}
        />
      </aside>
    </>
  );
}
