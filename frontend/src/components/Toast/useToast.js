import { useState, useRef, useCallback } from 'react';

export function useToast() {
  const [toast, setToast] = useState({
    visible: false,
    title: '',
    body: '',
    variant: 'domain',
  });
  const timerRef = useRef(null);

  const showToast = useCallback((title, body, variant = 'domain') => {
    // Clear any existing auto-hide timer
    if (timerRef.current) clearTimeout(timerRef.current);

    setToast({ visible: true, title, body, variant });

    // Auto-hide after 5 seconds
    timerRef.current = setTimeout(() => {
      setToast(prev => ({ ...prev, visible: false }));
      timerRef.current = null;
    }, 5000);
  }, []);

  return { toast, showToast };
}
