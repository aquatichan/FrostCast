import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { forecast } from '../src/model/forecast';
import { INITIAL } from '../src/store';
import { ForecastScreen, partViews } from '../src/ui/ForecastScreen';
import { StatsScreen } from '../src/ui/StatsScreen';

const conditions = INITIAL.conditions;
const personal = { perfusionMult: 1, riskFactors: [] };
const fc = forecast(conditions, personal, 16);
const common = { fc, conditions, personal, units: INITIAL.units, pending: false };
const noop = () => {};

function renderForecast(outside = false) {
  const elapsedMin = outside ? 1 : 0;
  return renderToStaticMarkup(createElement(ForecastScreen, {
    ...common, outside, elapsedMin, views: partViews(fc, elapsedMin), now: 0,
    onToggleOutside: noop, onGotWet: noop, setConditions: noop, onSpeak: noop, onShare: noop,
    onOpenStats: noop, onWeather: noop, onPickPlace: noop,
    advice: null, adviceLoading: false, online: true, weather: null,
  }));
}

describe('forecast and details', () => {
  it('keeps one verdict, the disclaimer, and paths to the details', () => {
    const html = renderForecast();
    expect(html.match(/class="trip-verdict"/g)).toHaveLength(1);
    expect(html).toContain('Detailed times in Stats');
    expect(html).toContain('Share my forecast');
    expect(html).toContain('not clinically validated');
    expect(html).not.toMatch(/P10|P50|P90|Monte Carlo|Show the numbers|finger skin temperature over time/);
  });

  it('keeps wet gear and sharing reachable on an active trip', () => {
    const html = renderForecast(true);
    expect(html).toContain('I just got wet');
    expect(html).toContain('Bring a friend');
    expect(html).toContain('Outside for 1:00');
    expect(html).not.toContain('Before you go');
  });

  it('opens a single timing table in Stats and keeps the face discrepancy visible', () => {
    const html = renderToStaticMarkup(createElement(StatsScreen, {
      ...common, outside: false, elapsedMin: 0, statsTarget: 'times',
    }));
    expect(html).toMatch(/<details[^>]*open=""/);
    expect(html.match(/class="qtable"/g)).toHaveLength(1);
    expect(html.match(/id="stats-hands"/g)).toHaveLength(1);
    expect(html).toContain('NWS wind chill chart');
    expect(html).toContain('much earlier');
    expect(html).not.toContain('freezes below');
  });
});
