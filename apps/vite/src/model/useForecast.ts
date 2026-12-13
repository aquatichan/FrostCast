import { useEffect, useRef, useState } from 'react';
import { forecast, type Forecast, type Personal } from './forecast';
import type { Conditions } from './params';

/**
 * Forecast in a Web Worker. The first result is computed synchronously so the page never renders
 * empty; after that, slider moves post to the worker and only the latest reply is kept.
 * Falls back to the main thread when workers are unavailable.
 */
export function useForecast(c: Conditions, personal: Personal, runs = 300): { fc: Forecast; pending: boolean } {
  const [fc, setFc] = useState<Forecast>(() => forecast(c, personal, runs));
  const [pending, setPending] = useState(false);
  const worker = useRef<Worker | null>(null);
  const latest = useRef(0);
  const first = useRef(true);

  useEffect(() => {
    try {
      worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.current.onmessage = (e: MessageEvent<{ id: number; f: Forecast }>) => {
        if (e.data.id === latest.current) { setFc(e.data.f); setPending(false); }
      };
    } catch { worker.current = null; }
    return () => worker.current?.terminate();
  }, []);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = ++latest.current;
    if (worker.current) {
      setPending(true);
      worker.current.postMessage({ id, c, personal, runs });
    } else {
      setFc(forecast(c, personal, runs));
    }
  }, [c, personal, runs]);

  return { fc, pending };
}
