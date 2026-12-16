// Renders the forecast as a 1080 × 1350 image for sharing: headline range, conditions,
// each body part's times, and the low-poly figure colored by skin temperature.
import type { PartId } from '../model/params';
import { figurePolygons, type RGB } from './LowPolyFigure';

export interface CardPart { label: string; impairLabel: string; impair: string; frost: string; skin: string; color: RGB; urgent: boolean }
export interface CardInput {
  lead: string;
  range: string;
  kind: 'impair' | 'frost' | 'none';
  sub: string;
  conditions: string;
  gear: string;
  parts: CardPart[];
  colors: Record<PartId, RGB>;
  figureCaption: string;
  footnote: string;
  when: string;
}

const W = 1080, H = 1350;
const INK = '#0b2442', INK2 = '#36506e', INK3 = '#546b87', GLACIER = '#1d63b0', FROST = '#b2361f';
const SANS = "'IBM Plex Sans', 'Helvetica Neue', sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, monospace";

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => res(null);
    im.src = src;
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Draw text, shrinking the font until it fits maxW. Returns the size used. */
function fit(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, size: number, weight: number, family = SANS, align: CanvasTextAlign = 'left') {
  let s = size;
  g.font = `${weight} ${s}px ${family}`;
  while (g.measureText(text).width > maxW && s > 12) { s -= 1; g.font = `${weight} ${s}px ${family}`; }
  g.textAlign = align;
  g.fillText(text, x, y);
  return s;
}

function flake(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.save(); g.translate(cx, cy); g.strokeStyle = GLACIER; g.lineWidth = r * 0.12; g.lineCap = 'round';
  for (let k = 0; k < 3; k++) {
    g.rotate(Math.PI / 3);
    g.beginPath(); g.moveTo(0, -r); g.lineTo(0, r);
    for (const s of [-1, 1]) { g.moveTo(0, s * r * 0.62); g.lineTo(-r * 0.22, s * r * 0.84); g.moveTo(0, s * r * 0.62); g.lineTo(r * 0.22, s * r * 0.84); }
    g.stroke();
  }
  g.restore();
}

export async function renderShareCard(c: CardInput): Promise<Blob> {
  await Promise.all([
    document.fonts.load(`500 40px ${SANS}`), document.fonts.load(`600 40px ${SANS}`),
    document.fonts.load(`400 40px ${SANS}`), document.fonts.load(`500 40px ${MONO}`),
  ]).catch(() => undefined);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.textBaseline = 'alphabetic';

  // Ice backdrop with the same flat veil as the app.
  const ice = await loadImage('/ice.jpg');
  g.fillStyle = '#cfe6f7'; g.fillRect(0, 0, W, H);
  if (ice) {
    const k = Math.max(W / ice.width, H / ice.height);
    g.drawImage(ice, (W - ice.width * k) / 2, (H - ice.height * k) / 2, ice.width * k, ice.height * k);
  }
  g.fillStyle = 'rgba(232,243,252,0.5)'; g.fillRect(0, 0, W, H);

  // Frosted panel.
  roundRect(g, 48, 48, W - 96, H - 96, 40);
  g.fillStyle = 'rgba(248,252,255,0.88)'; g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2; g.stroke();

  const x0 = 112, right = W - 112;
  flake(g, x0 + 20, 140, 20);
  g.fillStyle = INK; g.font = `600 40px ${SANS}`; g.textAlign = 'left'; g.fillText('FrostCast', x0 + 56, 154);
  g.fillStyle = INK3; fit(g, c.when, right, 152, 360, 26, 400, SANS, 'right');

  g.fillStyle = INK2; fit(g, c.conditions, x0, 248, right - x0, 30, 500);
  g.fillStyle = INK3; fit(g, c.gear, x0, 290, right - x0, 26, 400);

  g.fillStyle = INK; fit(g, c.lead, x0, 400, right - x0, 88, 500);
  g.fillStyle = c.kind === 'frost' ? FROST : GLACIER;
  fit(g, c.range, x0, 520, right - x0, 120, 500);
  g.fillStyle = INK2; fit(g, c.sub, x0, 584, right - x0, 28, 400);

  // Body parts, left column.
  const colW = 560;
  let y = 676;
  for (const p of c.parts) {
    g.strokeStyle = 'rgba(11,36,66,0.1)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x0, y - 38); g.lineTo(x0 + colW, y - 38); g.stroke();
    g.fillStyle = `rgb(${p.color.map(Math.round).join(',')})`;
    roundRect(g, x0, y - 22, 22, 22, 5); g.fill();
    g.fillStyle = INK; g.font = `500 34px ${SANS}`; g.textAlign = 'left'; g.fillText(p.label, x0 + 36, y);
    g.fillStyle = INK3; g.font = `500 26px ${MONO}`; g.textAlign = 'right'; g.fillText(p.skin, x0 + colW, y);
    g.font = `400 26px ${SANS}`; g.textAlign = 'left'; g.fillStyle = INK2;
    g.fillText(p.impairLabel, x0 + 36, y + 44); g.fillText('Frostbite risk', x0 + 36, y + 82);
    g.font = `500 28px ${MONO}`; g.textAlign = 'right';
    g.fillStyle = GLACIER; g.fillText(p.impair, x0 + colW, y + 44);
    g.fillStyle = FROST; g.fillText(p.frost, x0 + colW, y + 82);
    y += 132;
  }

  // The figure, right column.
  const scale = 1.95, fx = right - 120 * scale + 8, fy = 612;
  g.save(); g.translate(fx, fy); g.scale(scale, scale);
  g.fillStyle = 'rgba(11,36,66,0.12)';
  g.beginPath(); g.ellipse(60, 266, 30, 3.5, 0, 0, Math.PI * 2); g.fill();
  for (const poly of figurePolygons(c.colors)) {
    g.beginPath();
    poly.pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.closePath();
    g.fillStyle = poly.fill; g.strokeStyle = poly.fill; g.lineWidth = 0.35; g.lineJoin = 'round';
    g.fill(); g.stroke();
  }
  g.restore();
  g.fillStyle = INK3; fit(g, c.figureCaption, fx + 60 * scale, fy + 272 * scale + 28, 300, 24, 400, SANS, 'center');

  g.strokeStyle = 'rgba(11,36,66,0.1)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x0, H - 150); g.lineTo(right, H - 150); g.stroke();
  g.fillStyle = INK3;
  fit(g, c.footnote, x0, H - 108, right - x0, 24, 400);
  fit(g, 'Screening aid, not clinically validated. It never diagnoses.', x0, H - 72, right - x0, 24, 400);

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not render image'))), 'image/png'));
}

/** Share the image where the device can; otherwise save it and copy the text. */
export async function shareImage(blob: Blob, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  const file = new File([blob], 'frostcast-forecast.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: 'My FrostCast forecast' }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  try { await navigator.clipboard?.writeText(text); } catch { /* clipboard blocked */ }
  return 'saved';
}
