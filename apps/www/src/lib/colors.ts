/** The darkest surface a colour sits on in the dark theme: dark schedule tiles and cards. */
const DARK_SURFACE = '#2a2a2a';
/** WCAG's minimum for graphics; a colour below it on the dark surface is lightened to reach it. */
const MIN_DARK_CONTRAST = 3;

function hexToRgb(hex: string): [number, number, number] | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match?.[1]) return null;
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

const SURFACE_LUMINANCE = luminance(hexToRgb(DARK_SURFACE) ?? [42, 42, 42]);

function contrastOnSurface(rgb: [number, number, number]): number {
  return (luminance(rgb) + 0.05) / (SURFACE_LUMINANCE + 0.05);
}

function rgbToHsl([red, green, blue]: [number, number, number]): [number, number, number] {
  const r = red / 255;
  const g = green / 255;
  const b = blue / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const channel = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round((l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return [channel(0), channel(8), channel(4)];
}

function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A stored colour as it should show on the current theme. On the dark theme a colour too dark to
 * stand out on the dark surface (under 3:1 contrast) is lightened, same hue, just until it does;
 * every other colour, and every colour on the light theme, is used as it is.
 */
export function themedColor(hex: string, dark: boolean): string {
  if (!dark) return hex;
  const rgb = hexToRgb(hex);
  if (!rgb || contrastOnSurface(rgb) >= MIN_DARK_CONTRAST) return hex;
  const [h, s, l] = rgbToHsl(rgb);
  for (let lightness = l; lightness <= 1; lightness += 0.01) {
    const lifted = hslToRgb(h, s, lightness);
    if (contrastOnSurface(lifted) >= MIN_DARK_CONTRAST) return rgbToHex(lifted);
  }
  return '#ffffff';
}
