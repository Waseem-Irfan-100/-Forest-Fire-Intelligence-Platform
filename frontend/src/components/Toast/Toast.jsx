import { useEffect, useRef } from 'react';

export default function Toast({ title, body, variant, visible }) {
  // variant = "domain" (orange warning) or "forest" (green warning)
  const className = [
    'toast-warning',
    visible ? 'visible' : '',
    variant === 'forest' ? 'toast-forest' : '',
  ].join(' ');

  const icon = variant === 'forest' ? '🌲' : '⚠';

  return (
    <div className={className} role="alert" aria-live="polite">
      <span className="toast-icon">{icon}</span>
      <div>
        <div className="toast-title">{title}</div>
        <div>{body}</div>
      </div>
    </div>
  );
}
