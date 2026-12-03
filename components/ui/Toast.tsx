'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Short "Saved." style message at the bottom. */
export function useToast(ms = 2200) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), ms);
  }, [ms]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const node = msg ? <div className="toast" role="status">{msg}</div> : null;
  return [node, show] as const;
}
