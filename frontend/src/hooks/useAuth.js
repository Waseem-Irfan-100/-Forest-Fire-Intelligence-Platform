import { useState, useEffect, useCallback } from 'react';
import { authStatus, authLogin, authLogout } from '../api/auth';

export function useAuth() {
  const [user, setUser] = useState(null);        // { name, email, initials } or null
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);  // true while checking status on load

  // Check auth status once when the app loads
  useEffect(() => {
    authStatus()
      .then(data => {
        if (data.authenticated) {
          setIsAuthenticated(true);
          setUser({
            name: data.name || '',
            email: data.email || '',
            initials: getInitials(data.name || data.email || ''),
          });
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (email, password) => {
    const result = await authLogin(email, password);
    if (result.authenticated) {
      setIsAuthenticated(true);
      setUser({
        name: result.name || '',
        email: result.email || email,
        initials: getInitials(result.name || email),
      });
    }
    return result; // caller can check result.error
  }, []);

  const logout = useCallback(async () => {
    await authLogout();
    setIsAuthenticated(false);
    setUser(null);
  }, []);

  return { user, isAuthenticated, loading, login, logout };
}

// "Waseem Irfan" → "WI"
function getInitials(name) {
  return name
    .split(' ')
    .map(w => w[0]?.toUpperCase() || '')
    .slice(0, 2)
    .join('');
}
