import React from 'react';

export default function Header({ user, isAuthenticated, onLogout, onSignInClick, mode, onModeToggle }) {
  const isEra5 = mode === 'era5';

  return (
    <header className="header">

      {/* ── Brand (logo + name) ── */}
      <div className="header-brand">
        <div className="header-logo">
          <img src="/assets/logo.png" alt="LSI" />
        </div>
        <div>
          <div className="header-title">LSI Lab India</div>
          <div className="header-sub">Fire Intelligence · India</div>
        </div>
      </div>

      {/* ── Data source pills (centre) — swap based on mode ── */}
      <div className="header-center">
        {isEra5 ? (
          <>
            <span className="source-pill"><strong>ERA5</strong> reanalysis</span>
            <span className="source-pill"><strong>NG_FWI</strong> fire danger</span>
            <span className="source-pill era5-pill"><strong>Historical</strong> playback</span>
          </>
        ) : (
          <>
            <span className="source-pill"><strong>ECMWF</strong> forecast</span>
            <span className="source-pill"><strong>NASA FIRMS</strong> hotspots</span>
            <span className="source-pill"><strong>NG_FWI</strong> fire danger</span>
          </>
        )}
      </div>

      {/* ── Mode toggle + User actions (right) ── */}
      <div className="header-actions">

        {/* ERA5 / Live toggle */}
        <button
          id="mode-toggle-btn"
          type="button"
          className={`btn mode-toggle-btn ${isEra5 ? 'mode-era5-active' : ''}`}
          onClick={onModeToggle}
          title={isEra5 ? 'Switch to Live Forecast' : 'Switch to ERA5 Historical Analysis'}
        >
          <i className={`ti ${isEra5 ? 'ti-live-view' : 'ti-history'}`} aria-hidden="true" />
          {isEra5 ? 'Live Forecast' : 'ERA5 Analysis'}
        </button>

        {isAuthenticated ? (
          <>
            <div className="user-avatar" title={user?.email}>
              {user?.initials}
            </div>
            <span className="user-name-label">{user?.name}</span>
            <button type="button" className="btn" onClick={onLogout}>
              <i className="ti ti-logout" aria-hidden="true"></i> Sign out
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onSignInClick}>
            <i className="ti ti-login" aria-hidden="true"></i> Sign in
          </button>
        )}
      </div>

    </header>
  );
}
