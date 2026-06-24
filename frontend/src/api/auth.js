/* ── Utility: get CSRF token from cookie ── */
export function getCsrfToken() {
  const match = document.cookie.match(/csrftoken=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

export async function authStatus() {
  const res = await fetch('/api/auth/status/');
  return res.json();
}

export async function authLogin(email, password) {
  const res = await fetch('/api/auth/login/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCsrfToken(),
    },
    credentials: 'same-origin',
    body: JSON.stringify({ email, password }),
  });
  return res.json();
}

export async function authLogout() {
  await fetch('/api/auth/logout/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCsrfToken(),
    },
    credentials: 'same-origin',
  });
}

export async function authSignup(data) {
  const res = await fetch('/api/auth/signup/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': getCsrfToken(),
    },
    credentials: 'same-origin',
    body: JSON.stringify(data),
  });
  return res.json();
}
