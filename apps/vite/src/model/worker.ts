/// <reference lib="webworker" />
// Runs the Monte Carlo forecast off the main thread so sliders stay at 60 fps.
import { forecast, type Personal } from './forecast';
import type { Conditions } from './params';

interface Req { id: number; c: Conditions; personal: Personal; runs: number }

self.onmessage = (e: MessageEvent<Req>) => {
  const { id, c, personal, runs } = e.data;
  const f = forecast(c, personal, runs);
  (self as unknown as Worker).postMessage({ id, f });
};
