import { useState, useEffect, useRef } from 'react';
import { getCsrfToken } from '../../api/auth';

const ROLES = [
  { key: 'analyst', label: 'Analyst', icon: 'ti-chart-line' },
  { key: 'range_officer', label: 'Range Officer', icon: 'ti-tree' },
  { key: 'researcher', label: 'Researcher', icon: 'ti-microscope' },
];

export default function LoginPage({ onLogin }) {
  const [view, setView] = useState('login');
  const [otpCode, setOtpCode] = useState('');
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [role, setRole] = useState('analyst');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [signup, setSignup] = useState({
    name: '', phone: '', email: '', affiliation: '', domain: '', role: 'Analyst', password: '', confirm_password: ''
  });

  const [activeVideo, setActiveVideo] = useState(1);
  const video1Ref = useRef(null);
  const video2Ref = useRef(null);

  useEffect(() => {
    const v1 = video1Ref.current;
    const v2 = video2Ref.current;
    if (!v1 || !v2) return;

    const handleEnded1 = () => {
      setActiveVideo(2);
      v2.currentTime = 0;
      v2.play().catch(e => console.error("V2 play failed:", e));
    };

    const handleEnded2 = () => {
      setActiveVideo(1);
      v1.currentTime = 0;
      v1.play().catch(e => console.error("V1 play failed:", e));
    };

    v1.addEventListener('ended', handleEnded1);
    v2.addEventListener('ended', handleEnded2);

    return () => {
      v1.removeEventListener('ended', handleEnded1);
      v2.removeEventListener('ended', handleEnded2);
    };
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const result = await onLogin(email, password);
      if (result?.error) setError(result.error);
      else setView('success');
    } catch {
      setError('Login failed — please try again.');
    } finally { setLoading(false); }
  }

  async function handleSignup(e) {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const res = await fetch('/api/auth/signup/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCsrfToken() },
        credentials: 'same-origin',
        body: JSON.stringify(signup),
      });
      const result = await res.json();
      if (result.requires_otp) {
        setRegisteredEmail(result.email);
        setView('otp');
      }
      else if (result.authenticated) {
        setView('success');
      }
      else setError(result.error || 'Registration failed.');
    } catch {
      setError('Signup failed — please try again.');
    } finally { setLoading(false); }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/verify-otp/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCsrfToken() },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: registeredEmail,
          code: otpCode
        }),
      });
      const result = await res.json();
      if (result.authenticated) {
        setView('success');
        setTimeout(() => {
          window.location.href = result.redirect || '/';
        }, 1500);
      } else {
        setError(result.error || 'Invalid verification code.');
      }
    } catch {
      setError('Verification failed - please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleMouseMove(e) {
    const card = document.getElementById('page-card');
    if (!card) return;
    const shell = e.currentTarget;
    const rect = shell.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const rotateY = ((x - centerX) / centerX) * 4;
    const rotateX = -((y - centerY) / centerY) * 4;

    card.style.transition = 'none';
    card.style.transform = `perspective(1200px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`;
  }

  function handleMouseLeave() {
    const card = document.getElementById('page-card');
    if (!card) return;
    card.style.transition = 'transform 0.5s ease';
    card.style.transform = 'perspective(1200px) rotateX(0deg) rotateY(0deg)';
  }

  const LeftSide = (
    <div className="left">
      <div className="left-shine" aria-hidden="true" />
      <div className="left-content">
        <div className="brand">
          <div className="brand-logo-wrap">
            <img src="/assets/logo.png" alt="LSI Lab India logo" width="48" height="48" />
          </div>
          <div>
            <div className="brand-name">LSI Lab India</div>
            <div className="brand-sub">Forest Fire Intelligence Platform</div>
          </div>
        </div>
        <div className="left-hero">
          <div className="badge-row">
            <span className="badge">Live FWI</span>
            <span className="badge">ERA5 · FIRMS</span>
          </div>
          <h1>Monitor. Predict.<br />Protect forests.</h1>
          <p>Real-time CFFDRS fire weather indices across India's forest divisions, powered by ERA5 and NASA FIRMS satellite data.</p>
          <div className="stat-row">
            <div className="stat"><div className="stat-val">7</div><div className="stat-lbl">FWI indices</div></div>
            <div className="stat"><div className="stat-val">0.25°</div><div className="stat-lbl">Grid resolution</div></div>
            <div className="stat"><div className="stat-val">2003–</div><div className="stat-lbl">Historical archive</div></div>
          </div>
        </div>
        <div className="left-footer">CFFDRS · Van Wagner 1987 · ERA5 · NASA FIRMS</div>
      </div>
    </div>
  );

  let RightContent = null;

  if (view === 'success') {
    RightContent = (
      <div className="success-state" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div className="success-icon"><i className="ti ti-check" /></div>
        <div style={{ fontSize: '17px', fontWeight: 600, fontFamily: 'var(--font-display)', marginBottom: '8px' }}>Signed in</div>
        <div style={{ fontSize: '14px', color: 'var(--color-text-secondary)' }}>Redirecting to your dashboard…</div>
      </div>
    );
  } else if (view === 'signup') {
    RightContent = (
      <form id="signup-form" onSubmit={handleSignup}>
        <div className="right-header"><h2>Create account</h2><p>Register for Forest Fire Intelligence Platform</p></div>
        {[
          { id: 'name', type: 'text', icon: 'ti-user', placeholder: 'Enter full name', label: 'Full Name' },
          { id: 'phone', type: 'tel', icon: 'ti-phone', placeholder: '+91 XXXXX XXXXX', label: 'Phone Number' },
          { id: 'email', type: 'email', icon: 'ti-mail', placeholder: 'you@example.com', label: 'Email Address' },
          { id: 'affiliation', type: 'text', icon: 'ti-building', placeholder: 'Organization', label: 'Affiliation' },
          { id: 'domain', type: 'text', icon: 'ti-world', placeholder: 'Research / Govt / Monitoring', label: 'Domain of Application' },
          { id: 'password', type: 'password', icon: 'ti-lock', placeholder: 'Create password', label: 'Password' },
          { id: 'confirm_password', type: 'password', icon: 'ti-lock-check', placeholder: 'Confirm password', label: 'Confirm Password' },
        ].map(({ id, type, icon, placeholder, label }) => (
          <div className="field" key={id}>
            <label>{label}</label>
            <div className="field-wrap">
              <i className={`ti ${icon} field-icon`} />
              <input type={type} placeholder={placeholder} value={signup[id]}
                onChange={e => setSignup(s => ({ ...s, [id]: e.target.value }))} required />
            </div>
          </div>
        ))}
        <div className="field">
          <label>User Role</label>
          <div className="field-wrap role-wrap">
            <i className="ti ti-users field-icon" />
            <select id="signup-role" className="role-dropdown" value={signup.role}
              onChange={e => setSignup(s => ({ ...s, role: e.target.value }))}>
              <option value="Analyst">Analyst</option>
              <option value="Range Officer">Range Officer</option>
              <option value="Researcher">Researcher</option>
            </select>
          </div>
        </div>
        {error && <p style={{ color: '#f87171', fontSize: '13px', marginBottom: '10px' }}>{error}</p>}
        <button type="submit" className="signin-btn" disabled={loading}>
          <i className="ti ti-user-plus" />{loading ? 'Registering…' : 'Register'}
        </button>
        <div style={{ textAlign: 'center', marginTop: '20px' }}>
          <a href="#" id="show-login" onClick={e => { e.preventDefault(); setView('login'); setError(''); }}>
            Already have an account?
          </a>
        </div>
      </form>
    );
  } else if (view === 'otp') {
    RightContent = (
      <>
        <div style={{ marginBottom: '32px' }}>
          <h2 style={{ fontSize: '24px', fontWeight: 600, fontFamily: 'var(--font-display)', marginBottom: '8px' }}>
            Check your email
          </h2>
          <p style={{ fontSize: '14px', color: 'var(--muted)', lineHeight: 1.5 }}>
            We sent a 6-digit verification code to <strong style={{ color: 'var(--text)' }}>{registeredEmail}</strong>.
          </p>
        </div>

        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div className="field">
            <label>Verification Code</label>
            <div className="field-wrap">
              <i className="ti ti-key field-icon" />
              <input
                type="text"
                maxLength="6"
                placeholder="000000"
                style={{ letterSpacing: '4px', fontSize: '18px', textAlign: 'center' }}
                value={otpCode}
                onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))} // Only allow numbers
                required
              />
            </div>
          </div>

          {error && <p style={{ color: '#f87171', fontSize: '13px' }}>{error}</p>}

          <button type="submit" className="signin-btn" disabled={loading || otpCode.length !== 6}>
            <i className="ti ti-check" />{loading ? 'Verifying…' : 'Verify & Continue'}
          </button>
        </form>
      </>
    );
  } else {
    RightContent = (
      <form id="login-form" onSubmit={handleLogin}>
        <div className="right-header"><h2>Sign in</h2><p>Access your forest fire monitoring dashboard</p></div>

        <div style={{ marginBottom: '18px' }}>
          <div className="role-label">Sign in as</div>
          <div className="role-select">
            {ROLES.map(r => (
              <button key={r.key} type="button"
                className={`role-btn${role === r.key ? ' active' : ''}`}
                onClick={() => setRole(r.key)}>
                <i className={`ti ${r.icon}`} />{r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>Email address</label>
          <div className="field-wrap">
            <i className="ti ti-mail field-icon" />
            <input type="email" id="email" placeholder="you@forestdept.gov.in"
              value={email} onChange={e => setEmail(e.target.value)} required />
          </div>
        </div>

        <div className="field">
          <label>Password</label>
          <div className="field-wrap">
            <i className="ti ti-lock field-icon" />
            <input type={showPw ? 'text' : 'password'} id="password"
              placeholder="Enter your password" value={password}
              onChange={e => setPassword(e.target.value)} required />
            <button type="button" className="toggle-pw" id="pw-toggle"
              onClick={() => setShowPw(v => !v)}>
              <i className={`ti ${showPw ? 'ti-eye-off' : 'ti-eye'}`} />
            </button>
          </div>
        </div>

        <div className="form-row">
          <label className="remember-label"><input type="checkbox" /> Keep me signed in</label>
          <a href="#" className="forgot-link">Forgot password?</a>
        </div>

        {error && <p style={{ color: '#f87171', fontSize: '13px', marginBottom: '10px' }}>{error}</p>}

        <button type="submit" className="signin-btn" id="signin-btn" disabled={loading}>
          <i className="ti ti-login" />{loading ? 'Signing in…' : 'Sign in to dashboard'}
        </button>

        <div className="divider">or</div>
        <button type="button" className="sso-btn">
          <i className="ti ti-building" />Sign in with Forest Dept. SSO ↗
        </button>

        <div style={{ marginTop: '24px' }}>
          <div className="new-user-text">Are you a New User?</div>
          <div style={{ textAlign: 'center' }}>
            <a href="#" id="show-signup" onClick={e => { e.preventDefault(); setView('signup'); setError(''); }}>
              Create Account
            </a>
          </div>
          <div style={{ textAlign: 'center', marginTop: '14px' }}>
            <a href="/" style={{ fontSize: '13px', color: 'var(--muted)', textDecoration: 'none' }}>
              View fire dashboard without signing in →
            </a>
          </div>
        </div>

        <div className="footer-links">
          <a href="#">Privacy policy</a>
          <a href="#">Terms of use</a>
          <a href="#">Request access</a>
        </div>
      </form>
    );
  }

  return (
    <div className="page-shell" onMouseMove={handleMouseMove} onMouseLeave={handleMouseLeave}>
      <div className="video-backdrop" aria-hidden="true">
        <video
          ref={video1Ref}
          autoPlay
          muted
          playsInline
          preload="auto"
          poster="/assets/logo.png"
          style={{ opacity: activeVideo === 1 ? 1 : 0, transition: 'opacity 1s ease' }}
        >
          <source src="/assets/earth.mp4" type="video/mp4" />
        </video>
        <video
          ref={video2Ref}
          muted
          playsInline
          preload="auto"
          style={{
            position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', objectFit: 'cover',
            opacity: activeVideo === 2 ? 1 : 0, transition: 'opacity 1s ease'
          }}
        >
          <source src="/assets/earth_2.mp4" type="video/mp4" />
        </video>
        <div className="video-overlay" />
        <div className="video-grid" />
      </div>
      <div className="ambient-orb a" aria-hidden="true" />
      <div className="ambient-orb b" aria-hidden="true" />

      <div className="page" id="page-card">
        {LeftSide}
        <div className="right" style={{ overflowY: 'auto' }}>
          <div className="right-inner">
            {RightContent}
          </div>
        </div>
      </div>
    </div>
  );
}
