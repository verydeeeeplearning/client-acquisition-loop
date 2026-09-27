import { BookletError } from './errors.mjs';

// Customer brand layer (user directive 2026-09-27): colors confirmed from official sources are applied outside the product screens.
export const INK = '#1a1d21';
export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const rgbToHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const luminance = rgb => {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export function contrastRatio(a, b) {
  const [light, dark] = [luminance(hexToRgb(a)), luminance(hexToRgb(b))].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

export function colorDistance(a, b) {
  const [p, q] = [hexToRgb(a), hexToRgb(b)];
  return Math.hypot(...p.map((v, i) => v - q[i]));
}

// Brand colors are only used for bold large text (weight 700, 22px or larger), so the WCAG large-text threshold 3:1 applies.
// A lighter color keeps the ink color and marks the headline emphasis with a band, because darkening it would show a different color.
// derivation records how each token was made, so a reviewer can trace colors that are not official brand colors (EB1 concept review observation 4).
// The tokens are written into the booklet CSS, so a brand color must be #RRGGBB before any token is derived from it.
function brandHex(color) {
  if (typeof color.hex !== 'string' || !HEX_COLOR.test(color.hex)) {
    throw new BookletError('BRAND_COLOR_INVALID', `Brand ${color.role} color must be #RRGGBB: ${JSON.stringify(color.hex)}`, { role: color.role, hex: color.hex });
  }
  return color.hex.toLowerCase();
}

export function brandTheme(design) {
  const primary = design?.colors?.find(color => color.role === 'primary') ?? null;
  if (!primary) return { brand: null, tokens: null, derivation: null };
  const secondary = design.colors.find(color => color.role === 'secondary') ?? null;
  const client = brandHex(primary);
  const client2 = secondary ? brandHex(secondary) : client;
  const contrast = contrastRatio(client, '#ffffff');
  const mode = contrast < 3 ? 'band' : contrastRatio(client, INK) < 2 ? 'tint' : 'text';
  return {
    brand: primary,
    tokens: {
      client,
      mode,
      ink: mode === 'band' ? INK : client,
      bg: rgbToHex(mix(hexToRgb(client), [255, 255, 255], 0.9)),
      contrast: Math.round(contrast * 100) / 100,
      client2,
    },
    derivation: {
      client: '주 색',
      client2: secondary ? '보조 색' : '주 색(보조 색 없음)',
      ink: mode === 'tint' ? '주 색(기본 글자색과 대비 2 미만이므로 옅은 배경으로 제목 강조)' : mode === 'text' ? '주 색(흰 바탕 대비 3 이상)' : `기본 글자색 ${INK}(주 색의 흰 바탕 대비가 3 미만이므로 제목 강조는 색 띠로 표시)`,
      bg: '주 색 10%와 흰색 90%를 섞은 파생 색',
    },
  };
}
