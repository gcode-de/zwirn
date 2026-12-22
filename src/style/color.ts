// Colour maths in OKLCH, because equal distances there look equally different to the eye.

export interface Lch { l: number; c: number; h: number }

export type ColorName =
  | 'schwarz' | 'weiß' | 'grau' | 'navy' | 'blau' | 'hellblau' | 'beige' | 'braun' | 'oliv' | 'grün'
  | 'weinrot' | 'rot' | 'rosa' | 'orange' | 'gelb' | 'lila';

/** Swatches for filters and for the manual colour picker. */
export const SWATCHES: Record<ColorName, string> = {
  schwarz: '#1b1b1d', weiß: '#f4f4f1', grau: '#8d9094', navy: '#1f2a44', blau: '#3f69a8', hellblau: '#a9c4de',
  beige: '#d2bf9f', braun: '#6b4630', oliv: '#666a3d', grün: '#3c7a53', weinrot: '#6b2230', rot: '#c23a34',
  rosa: '#dda3a6', orange: '#d87a35', gelb: '#e0b93a', lila: '#705a9a',
};

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

export function rgbToLab(r8: number, g8: number, b8: number): [number, number, number] {
  const r = lin(r8 / 255), g = lin(g8 / 255), b = lin(b8 / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function labToHex(L: number, a: number, b: number): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, gam(Math.max(0, v)))) * 255).toString(16).padStart(2, '0')).join('');
}

export const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

const cache = new Map<string, Lch>();
export function lch(hex: string): Lch {
  let v = cache.get(hex);
  if (!v) {
    const n = parseInt(hex.slice(1), 16);
    const [l, a, b] = rgbToLab(n >> 16, (n >> 8) & 255, n & 255);
    v = { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
    if (cache.size > 5000) cache.clear();
    cache.set(hex, v);
  }
  return v;
}

export function colorName(hex: string): ColorName {
  const { l, c, h } = lch(hex);
  if (l < 0.24 && c < 0.045) return 'schwarz';
  if (l > 0.88 && c < 0.035) return 'weiß';
  const bluish = h > 215 && h < 295;
  if (bluish && c > 0.018 && l < 0.395) return 'navy';
  // Worn or glossy brown leather photographs almost grey
  if (c >= 0.011 && c < 0.022 && (h < 80 || h > 350) && l > 0.28 && l < 0.5) return 'braun';
  if (c < 0.022) return l < 0.31 ? 'schwarz' : l > 0.84 ? 'weiß' : 'grau';
  if (h >= 40 && h < 112 && c < 0.105) {
    if (l > 0.66) return 'beige';
    if (h >= 95) return 'oliv';
    return 'braun';
  }
  if (h >= 95 && h < 135 && c < 0.12 && l < 0.66) return 'oliv';
  if (h >= 28 && h < 75 && c < 0.1 && l < 0.6) return 'braun';
  if (h < 12 || h >= 340) return l > 0.68 || (l > 0.48 && c > 0.15) ? 'rosa' : l < 0.42 ? 'weinrot' : 'rot';
  if (h < 40) return l > 0.74 ? 'rosa' : l < 0.4 ? (c < 0.06 ? 'braun' : 'weinrot') : 'rot';
  if (h < 75) return l < 0.52 ? 'braun' : 'orange';
  if (h < 112) return 'gelb';
  if (h < 185) return 'grün';
  if (h < 215) return l > 0.72 ? 'hellblau' : 'grün';
  if (h < 295) return l > 0.7 ? 'hellblau' : 'blau';
  return 'lila';
}

const NEUTRAL: ReadonlySet<ColorName> = new Set(['schwarz', 'weiß', 'grau', 'navy', 'beige', 'braun', 'oliv']);
export const isNeutral = (hex: string) => NEUTRAL.has(colorName(hex));

export const hueDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
};

/** Perceptual distance, ~0.02 is barely visible, ~0.1 clearly a different shade. */
export function colorDistance(a: string, b: string): number {
  const x = lch(a), y = lch(b);
  const rad = Math.PI / 180;
  return Math.hypot(x.l - y.l, x.c * Math.cos(x.h * rad) - y.c * Math.cos(y.h * rad), x.c * Math.sin(x.h * rad) - y.c * Math.sin(y.h * rad));
}
