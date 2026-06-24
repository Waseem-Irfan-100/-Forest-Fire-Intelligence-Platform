import { useState, useRef, useCallback } from 'react';

// ── Hooks
import { useAuth }    from './hooks/useAuth';
import { useToast }   from './components/Toast/useToast';

// ── Components
import Header      from './components/Header/Header';
import LeftPanel   from './components/LeftPanel/LeftPanel';
import MapView     from './components/Map/MapView';
import RightPanel  from './components/RightPanel/RightPanel';
import Toast       from './components/Toast/Toast';
import LoginPage   from './components/Auth/LoginPage';

// ── Global CSS
import './index.css';

export default function App() {

  // ── Auth state (one place for the whole app)
  const { user, isAuthenticated, loading: authLoading, login, logout } = useAuth();

  // ── Show/hide login page
  const [showLogin, setShowLogin] = useState(false);

  // ── Toast notifications
  const { toast, showToast } = useToast();

  // ── FWI data (indices + forecast hour)
  // NOTE: We let MapView fetch/manage the actual grid (MapLibre source).
  //       App.jsx only stores the indices/validTime that MapView
  //       sends back via onFwiLoaded so LeftPanel can display them.
  const [indices,      setIndices]      = useState(null);
  const [validTime,    setValidTime]    = useState(null);
  const [forecastHour, setForecastHour] = useState(0);
  const [fireCount,    setFireCount]    = useState(0);
  const [clearFwiGrid, setClearFwiGrid] = useState(false);

  // ── Mode: 'live' (ECMWF forecast) or 'era5' (historical reanalysis)
  const [mode, setMode] = useState('live');
  const handleModeToggle = useCallback(() => {
    setMode(m => m === 'live' ? 'era5' : 'live');
  }, []);

  // ── Selected state (what the user clicked on the map)
  const [selectedFire, setSelectedFire] = useState(null);
  const [selectedLoc,  setSelectedLoc]  = useState(null);

  // ── Map layer checkbox state
  const [layers, setLayers] = useState({
    labels:  true,
    fires:   true,
    fwiGrid: true,
    heat:    false,
  });

  const [boundaries, setBoundaries] = useState({
    states:    false,
    districts: false,
    divisions: false,
  });

  // ── MapLibre instance ref (for flying to a fire location)
  const mapRef = useRef(null);

  // ── Callbacks (stable references — won't cause re-renders in children)
  const handleLayerToggle     = useCallback((key) => setLayers(l => ({ ...l, [key]: !l[key] })), []);
  const handleBoundaryToggle  = useCallback((key) => setBoundaries(b => ({ ...b, [key]: !b[key] })), []);

  const handleFwiLoaded = useCallback((newIndices, newValidTime) => {
    if (newIndices)  setIndices(newIndices);
    if (newValidTime !== undefined) setValidTime(newValidTime);
  }, []);

  const handleForecastChange = useCallback((hour) => {
    setForecastHour(hour);
  }, []);

  const handleFlyTo = useCallback((lat, lon) => {
    mapRef.current?.flyTo({ center: [lon, lat], zoom: 10, duration: 1200 });
  }, []);

  const handleFireClose = useCallback(() => setSelectedFire(null), []);

  // ── When user switches to ERA5, flush displayed values and clear the map grid
  const handleSourceChange = useCallback((source) => {
    if (source === 'era5') {
      setIndices(null);
      setValidTime(null);
      setClearFwiGrid(true);
      // Re-enable after a tick so MapView can react to the true→false transition
      setTimeout(() => setClearFwiGrid(false), 100);
    }
  }, []);

  const handleLoginSuccess = useCallback(async (email, password) => {
    const result = await login(email, password);
    if (result?.authenticated) setShowLogin(false);
    return result;
  }, [login]);

  // ── While auth status is loading, show nothing (avoid flash)
  if (authLoading) return null;

  // ── Login page (full-screen takeover)
  if (showLogin) {
    return <LoginPage onLogin={handleLoginSuccess} />;
  }

  // ── Main dashboard
  return (
    <>
      {/* ── Header ── */}
      <Header
        user={user}
        isAuthenticated={isAuthenticated}
        onLogout={logout}
        onSignInClick={() => setShowLogin(true)}
        mode={mode}
        onModeToggle={handleModeToggle}
      />

      {/* ── Dashboard layout (panels + map) ── */}
      <div className="layout">

        {/* Left sidebar */}
        <LeftPanel
          mode={mode}
          indices={indices}
          forecastHour={forecastHour}
          onForecastChange={handleForecastChange}
          validTime={validTime}
          layers={layers}
          onLayerToggle={handleLayerToggle}
          boundaries={boundaries}
          onBoundaryToggle={handleBoundaryToggle}
          location={selectedLoc}
          onSourceChange={handleSourceChange}
        />

        {/* Map — fills the remaining space */}
        <MapView
          layers={layers}
          boundaries={boundaries}
          forecastHour={forecastHour}
          onFwiLoaded={handleFwiLoaded}
          onFireCount={setFireCount}
          onLocationSelect={setSelectedLoc}
          onFireSelect={setSelectedFire}
          onShowToast={showToast}
          mapRef={mapRef}
          clearFwiGrid={clearFwiGrid}
        />

        {/* Right panel */}
        <RightPanel
          selectedFire={selectedFire}
          onFireClose={handleFireClose}
          onFlyTo={handleFlyTo}
        />

      </div>

      {/* ── Toast notification (floats above everything) ── */}
      <Toast {...toast} />
    </>
  );
}
