import type {
  AccentSettings,
  GlassStylePreset,
  LiquidGlassSettings,
  Project,
  ThemeMode,
  WallpaperSettings,
} from '@/lib/types';

export const PALETTE_HEX: Record<string, string> = {
  indigo: '#5856D6',
  blue: '#0078D4',
  teal: '#00B7C3',
  green: '#10893E',
  yellow: '#FFB900',
  orange: '#F7630C',
  red: '#E81123',
  pink: '#E3008C',
  purple: '#8764B8',
  gray: '#7A7574',
};

export interface AccentPreset {
  id: string;
  nameKey:
    | 'accent.preset.indigo'
    | 'accent.preset.ocean'
    | 'accent.preset.emerald'
    | 'accent.preset.amber'
    | 'accent.preset.rose'
    | 'accent.preset.crimson'
    | 'accent.preset.teal'
    | 'accent.preset.slate';
  hex: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'indigo', nameKey: 'accent.preset.indigo', hex: '#5856D6' },
  { id: 'ocean', nameKey: 'accent.preset.ocean', hex: '#0071EC' },
  { id: 'emerald', nameKey: 'accent.preset.emerald', hex: '#10893E' },
  { id: 'amber', nameKey: 'accent.preset.amber', hex: '#D97706' },
  { id: 'rose', nameKey: 'accent.preset.rose', hex: '#E11D48' },
  { id: 'crimson', nameKey: 'accent.preset.crimson', hex: '#C81E1E' },
  { id: 'teal', nameKey: 'accent.preset.teal', hex: '#0D9488' },
  { id: 'slate', nameKey: 'accent.preset.slate', hex: '#475569' },
];

export const GLASS_STYLE_PRESETS: Record<
  GlassStylePreset,
  { blurPx: number; surfaceOpacity: number; rimBrightness: number; saturate: number }
> = {
  clear: { blurPx: 14, surfaceOpacity: 36, rimBrightness: 82, saturate: 155 },
  standard: { blurPx: 26, surfaceOpacity: 56, rimBrightness: 65, saturate: 190 },
  tinted: { blurPx: 30, surfaceOpacity: 78, rimBrightness: 48, saturate: 175 },
};

export function paletteHex(token: string): string {
  return PALETTE_HEX[token] ?? PALETTE_HEX.gray;
}

export function isValidHex(hex: string): boolean {
  const normalized = hex.startsWith('#') ? hex : `#${hex}`;
  return /^#[0-9a-fA-F]{6}$/.test(normalized);
}

export function normalizeHex(hex: string): string {
  const trimmed = hex.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  return withHash.toUpperCase();
}

export interface Hsb {
  h: number;
  s: number;
  b: number;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const digits = hex.startsWith('#') ? hex.slice(1) : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(digits)) return null;
  const value = Number.parseInt(digits, 16);
  return [
    ((value >> 16) & 0xff) / 255,
    ((value >> 8) & 0xff) / 255,
    (value & 0xff) / 255,
  ];
}

function hexToRgbBytes(hex: string): [number, number, number] {
  const rgb = hexToRgb(hex) ?? [0.36, 0.42, 0.94];
  return [
    Math.round(rgb[0] * 255),
    Math.round(rgb[1] * 255),
    Math.round(rgb[2] * 255),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toByte = (c: number) =>
    Math.round(Math.min(1, Math.max(0, c)) * 255)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function hsbFromHex(hex: string): Hsb | null {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let hue = 0;
  if (delta > 0) {
    if (max === r) hue = ((g - b) / delta) % 6;
    else if (max === g) hue = (b - r) / delta + 2;
    else hue = (r - g) / delta + 4;
    hue /= 6;
    if (hue < 0) hue += 1;
  }
  return { h: hue, s: max === 0 ? 0 : delta / max, b: max };
}

export function hsbToHex(hsb: Hsb): string {
  const h = (((hsb.h % 1) + 1) % 1) * 6;
  const s = Math.min(1, Math.max(0, hsb.s));
  const v = Math.min(1, Math.max(0, hsb.b));
  const c = v * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  switch (Math.floor(h)) {
    case 0:
      [r, g, b] = [c, x, 0];
      break;
    case 1:
      [r, g, b] = [x, c, 0];
      break;
    case 2:
      [r, g, b] = [0, c, x];
      break;
    case 3:
      [r, g, b] = [0, x, c];
      break;
    case 4:
      [r, g, b] = [x, 0, c];
      break;
    default:
      [r, g, b] = [c, 0, x];
      break;
  }
  return rgbToHex(r + m, g + m, b + m);
}

export function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a) ?? [0, 0, 0];
  const [br, bg, bb] = hexToRgb(b) ?? [0, 0, 0];
  const clamped = Math.min(1, Math.max(0, t));
  return rgbToHex(
    ar + (br - ar) * clamped,
    ag + (bg - ag) * clamped,
    ab + (bb - ab) * clamped,
  );
}

function relativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex) ?? [0, 0, 0];
  const lin = rgb.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function bestOnColor(bg: string): string {
  const darkInk = '#101322';
  const lightInk = '#FFFFFF';
  const darkContrast = contrastRatio(darkInk, bg);
  const lightContrast = contrastRatio(lightInk, bg);
  return darkContrast >= lightContrast ? darkInk : lightInk;
}

function ensureAccessibleTextOnBg(
  candidate: string,
  bg: string,
  preferLight: boolean,
  minRatio = 4.5,
): string {
  if (contrastRatio(candidate, bg) >= minRatio) return candidate;
  const target = preferLight ? '#FFFFFF' : '#0B0E17';
  for (let step = 1; step <= 20; step++) {
    const mixed = mixHex(candidate, target, step * 0.05);
    if (contrastRatio(mixed, bg) >= minRatio) return mixed;
  }
  return target;
}

function ensureAccessibleAccent(
  seed: string,
  isDark: boolean,
): {
  primary: string;
  onPrimary: string;
} {
  const hsb = hsbFromHex(seed) ?? { h: 0.64, s: 0.55, b: 0.68 };
  const isMono = hsb.s < 0.14;

  if (isDark) {
    let b = Math.max(0.76, Math.min(0.92, hsb.b));
    let s = isMono ? Math.min(hsb.s, 0.12) : Math.min(0.46, Math.max(0.24, hsb.s * 0.68));
    let candidate = hsbToHex({ h: hsb.h, s, b });
    while (contrastRatio(candidate, '#121318') < 4.5 && b < 0.96) {
      b += 0.03;
      if (!isMono) s = Math.max(0.18, s - 0.02);
      candidate = hsbToHex({ h: hsb.h, s, b });
    }
    candidate = ensureAccessibleTextOnBg(candidate, '#121318', true, 4.5);
    const onPrimary = bestOnColor(candidate);
    return { primary: candidate, onPrimary };
  }

  let b = Math.min(0.62, Math.max(0.22, hsb.b));
  const s = isMono ? Math.min(hsb.s, 0.14) : Math.min(0.84, Math.max(0.42, hsb.s));
  let candidate = hsbToHex({ h: hsb.h, s, b });
  while (contrastRatio('#FFFFFF', candidate) < 4.5 && b > 0.18) {
    b -= 0.03;
    candidate = hsbToHex({ h: hsb.h, s, b });
  }
  if (contrastRatio('#FFFFFF', candidate) < 4.5) {
    candidate = ensureAccessibleTextOnBg(candidate, '#FFFFFF', false, 4.5);
  }
  return { primary: candidate, onPrimary: '#FFFFFF' };
}

export function computeM3AccentTokens(
  seed: string,
  isDark: boolean,
): Record<string, string> {
  const accent = ensureAccessibleAccent(seed, isDark);
  const hsb = hsbFromHex(seed) ?? { h: 0.64, s: 0.55, b: 0.68 };
  const isMono = hsb.s < 0.14;

  const containerMixTarget = isDark ? '#1E2130' : '#FFFFFF';
  const primaryContainer = isDark
    ? mixHex(containerMixTarget, accent.primary, isMono ? 0.24 : 0.34)
    : mixHex(containerMixTarget, seed, isMono ? 0.16 : 0.22);
  const rawOnPrimaryContainer = isDark
    ? mixHex(accent.primary, '#FFFFFF', 0.65)
    : mixHex(seed, '#0B0E17', 0.62);
  const onPrimaryContainer = ensureAccessibleTextOnBg(
    rawOnPrimaryContainer,
    primaryContainer,
    isDark,
    4.5,
  );

  const secondarySeed = isMono
    ? seed
    : hsbToHex({ h: (hsb.h + 0.04) % 1, s: Math.max(0.18, hsb.s * 0.5), b: hsb.b });
  const secondaryContainer = isDark
    ? mixHex('#232738', secondarySeed, isMono ? 0.22 : 0.32)
    : mixHex('#FFFFFF', secondarySeed, isMono ? 0.14 : 0.2);
  const rawOnSecondaryContainer = isDark ? '#F1F3FC' : '#12172B';
  const onSecondaryContainer = ensureAccessibleTextOnBg(
    rawOnSecondaryContainer,
    secondaryContainer,
    isDark,
    4.5,
  );

  return {
    '--m3-primary': accent.primary,
    '--m3-on-primary': accent.onPrimary,
    '--m3-primary-container': primaryContainer,
    '--m3-on-primary-container': onPrimaryContainer,
    '--m3-secondary-container': secondaryContainer,
    '--m3-on-secondary-container': onSecondaryContainer,
    '--m3-surface-tint': seed,
  };
}

export function computeGlassAccentTokens(
  seed: string,
  isDark: boolean,
): Record<string, string> {
  const accent = ensureAccessibleAccent(seed, isDark);
  const [r, g, b] = hexToRgbBytes(seed);
  const [ar, ag, ab] = hexToRgbBytes(accent.primary);

  // Approximate the rendered container over a neutral light/dark surface for contrast verification
  const containerBlendBase = isDark ? '#1A1D28' : '#F4F6FC';
  const approxContainerBg = mixHex(containerBlendBase, accent.primary, isDark ? 0.24 : 0.16);
  const onContainer = ensureAccessibleTextOnBg(
    isDark ? mixHex(accent.primary, '#FFFFFF', 0.55) : mixHex(accent.primary, '#070A12', 0.32),
    approxContainerBg,
    isDark,
    4.5,
  );

  return {
    '--glass-accent-primary': accent.primary,
    '--glass-accent-on-primary': accent.onPrimary,
    '--glass-accent-container': isDark
      ? `rgba(${ar}, ${ag}, ${ab}, 0.24)`
      : `rgba(${r}, ${g}, ${b}, 0.15)`,
    '--glass-accent-on-container': onContainer,
    '--glass-accent-glow': isDark
      ? `rgba(${ar}, ${ag}, ${ab}, 0.34)`
      : `rgba(${r}, ${g}, ${b}, 0.24)`,
    '--glass-specular-tint': isDark
      ? `rgba(${ar}, ${ag}, ${ab}, 0.22)`
      : `rgba(${r}, ${g}, ${b}, 0.14)`,
  };
}

export function computeLiquidGlassVars(
  settings: LiquidGlassSettings,
  isDark: boolean,
): Record<string, string> {
  const presetMeta = GLASS_STYLE_PRESETS[settings.preset] ?? GLASS_STYLE_PRESETS.standard;
  const blur = Math.min(40, Math.max(8, Math.round(settings.blurPx)));
  const cardBlur = Math.max(8, Math.round(blur * 0.65));
  const alpha = Math.min(0.85, Math.max(0.25, settings.surfaceOpacity / 100));
  const rim = Math.min(1, Math.max(0, settings.rimBrightness / 100));

  const isTinted = settings.preset === 'tinted';
  const isClear = settings.preset === 'clear';
  const surfaceRgb = isDark
    ? isTinted
      ? '18, 21, 32'
      : '26, 29, 40'
    : isTinted
      ? '238, 242, 252'
      : '255, 255, 255';

  const tintStrength = isClear ? '0.02' : isTinted ? '0.12' : '0.05';

  // Elevated modal/dialog/drawer surface (decoupled from low lane/sidebar alpha so text never bleeds through)
  const modalAlpha = isDark
    ? isClear
      ? Math.max(0.80, Math.min(0.88, 0.76 + alpha * 0.12))
      : Math.max(0.86, Math.min(0.94, 0.78 + alpha * 0.15))
    : isClear
      ? Math.max(0.82, Math.min(0.90, 0.78 + alpha * 0.12))
      : Math.max(0.88, Math.min(0.95, 0.80 + alpha * 0.15));

  const modalBg = isDark
    ? `rgba(24, 26, 34, ${modalAlpha.toFixed(3)})`
    : `rgba(255, 255, 255, ${modalAlpha.toFixed(3)})`;

  return {
    '--glass-blur': `${blur}px`,
    '--glass-card-blur': `${cardBlur}px`,
    '--glass-saturate': `${presetMeta.saturate}%`,
    '--glass-card-saturate': `${Math.round(presetMeta.saturate * 0.9)}%`,
    '--glass-surface-rgb': surfaceRgb,
    '--glass-tint-strength': tintStrength,

    // Pre-computed layer alphas (avoids invalid min()/max()/calc() inside rgba())
    '--glass-bg-alpha': alpha.toFixed(3),
    '--glass-sidebar-alpha': Math.max(0.26, alpha - 0.02).toFixed(3),
    '--glass-lane-alpha': Math.max(0.24, alpha - 0.05).toFixed(3),
    '--glass-card-alpha': Math.min(0.92, Math.max(0.48, alpha + 0.14)).toFixed(3),
    '--glass-card-hover-alpha': Math.min(0.96, Math.max(0.58, alpha + 0.24)).toFixed(3),
    '--glass-btn-alpha': Math.min(0.9, Math.max(0.44, alpha + 0.08)).toFixed(3),
    '--glass-lens-alpha': Math.min(0.94, Math.max(0.54, alpha + 0.22)).toFixed(3),
    '--glass-tab-track-alpha': Math.max(0.18, alpha - 0.12).toFixed(3),
    '--glass-tab-active-alpha': Math.min(0.96, Math.max(0.58, alpha + 0.28)).toFixed(3),
    '--glass-rim-alpha': rim.toFixed(3),
    '--glass-rim-border-alpha': (isDark ? Math.min(0.28, rim * 0.28) : Math.min(0.88, rim * 0.88)).toFixed(3),
    '--glass-rim-hover-alpha': (isDark ? Math.min(0.46, rim * 0.48) : Math.min(1, rim * 1.15)).toFixed(3),
    '--glass-rim-top-alpha': (isDark ? Math.min(0.34, rim * 0.34) : Math.min(0.96, rim * 1.1)).toFixed(3),
    '--glass-rim-bottom-alpha': (isDark ? Math.min(0.18, rim * 0.10) : Math.min(0.7, rim * 0.42)).toFixed(3),

    // Elevated modal/dialog/drawer tokens
    '--glass-modal-blur': 'blur(36px) saturate(180%)',
    '--glass-modal-bg': modalBg,
    '--glass-modal-card-bg': isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.72)',
    '--glass-modal-card-hover-bg': isDark ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.86)',
    '--glass-modal-card-border': isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(18, 22, 36, 0.10)',
    '--glass-modal-input-bg': isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.78)',
    '--glass-modal-btn-bg': isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(255, 255, 255, 0.76)',
    '--glass-modal-tab-track': isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
    '--glass-modal-tab-active-bg': isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 255, 255, 0.94)',
  };
}

export function computeWallpaperVars(
  wallpaper: WallpaperSettings,
): Record<string, string> {
  const blur = Math.min(40, Math.max(0, Math.round(wallpaper.blurPx)));
  const dim = Math.min(0.8, Math.max(0, wallpaper.dimPercent / 100));
  const opacity = Math.min(1, Math.max(0.2, wallpaper.opacityPercent / 100));

  return {
    '--fb-wallpaper-blur': `${blur}px`,
    '--fb-wallpaper-dim': dim.toFixed(3),
    '--fb-wallpaper-opacity': opacity.toFixed(3),
  };
}

export interface SpaceTheme {
  stops: [string, string, string];
  mode: ThemeMode;
  base: string;
  baseOpacity: number;
  intensity: number;
  grain: number;
  seed: string;
}

export const WELCOME_COLORS = ['#5B6AF0', '#8B6CE8', '#4BA8E6'];

export function makeSpaceTheme(
  colors: string[],
  mode: ThemeMode,
  intensity: number,
  grain: number,
): SpaceTheme {
  const valid = colors.filter((c) => hsbFromHex(c) !== null);
  const list = valid.length > 0 ? valid : [paletteHex('gray')];
  let stops: [string, string, string];
  if (list.length === 1) {
    stops = [list[0], list[0], list[0]];
  } else if (list.length === 2) {
    stops = [list[0], mixHex(list[0], list[1], 0.5), list[1]];
  } else {
    stops = [list[0], list[1], list[2]];
  }

  let base = '#808080';
  let baseOpacity = 0;
  if (mode === 'light') {
    base = '#F6F6F6';
    baseOpacity = 1;
  } else if (mode === 'dark') {
    base = '#212121';
    baseOpacity = 1;
  }

  return {
    stops,
    mode,
    base,
    baseOpacity,
    intensity: Math.min(1, Math.max(0, intensity)),
    grain: Math.min(1, Math.max(0, grain)),
    seed: stops[0],
  };
}

function buildCustomStops(seed: string): [string, string, string, string] {
  const hsb = hsbFromHex(seed) ?? { h: 0.64, s: 0.55, b: 0.72 };
  const isMono = hsb.s < 0.14;
  if (isMono) {
    return [
      '#64748B',
      '#94A3B8',
      '#475569',
      '#CBD5E1',
    ];
  }
  const s1 = seed;
  const s2 = hsbToHex({
    h: (hsb.h + 0.08) % 1,
    s: Math.min(0.82, Math.max(0.32, hsb.s * 0.92)),
    b: Math.min(0.92, Math.max(0.55, hsb.b * 1.04)),
  });
  const s3 = hsbToHex({
    h: (hsb.h + 0.91) % 1,
    s: Math.min(0.76, Math.max(0.28, hsb.s * 0.85)),
    b: Math.min(0.9, Math.max(0.5, hsb.b * 0.98)),
  });
  const s4 = hsbToHex({
    h: (hsb.h + 0.14) % 1,
    s: Math.min(0.68, Math.max(0.3, hsb.s * 0.8)),
    b: Math.min(0.94, Math.max(0.62, hsb.b * 1.06)),
  });
  return [s1, s2, s3, s4];
}

export function spaceThemeOf(project: Project | null): SpaceTheme {
  if (!project) {
    return makeSpaceTheme(WELCOME_COLORS, 'auto', 0.36, 0.14);
  }
  const colors = project.theme_colors.filter((c) => hsbFromHex(c) !== null);
  const resolved = colors.length > 0 ? colors : [paletteHex(project.color)];
  return makeSpaceTheme(
    resolved,
    project.theme_mode,
    project.theme_intensity / 100,
    project.theme_grain / 100,
  );
}

export function spaceThemeStrength(
  theme: SpaceTheme,
  isWash: boolean,
  isDark: boolean,
): number {
  if (isWash) {
    return theme.intensity * (isDark ? 0.55 : 0.7) * 0.22;
  }
  return (0.25 + 0.55 * theme.intensity) * (isDark ? 0.8 : 1);
}

export function computeSpaceTokens(
  project: Project | null,
  isDark: boolean,
  accentSettings?: AccentSettings,
): Record<string, string> {
  const theme = spaceThemeOf(project);
  const useCustomAccent =
    accentSettings?.mode === 'custom' &&
    isValidHex(accentSettings.customHex);
  const activeSeed = useCustomAccent
    ? normalizeHex(accentSettings.customHex)
    : theme.seed;

  const accent = ensureAccessibleAccent(activeSeed, isDark);
  const seedHsb = hsbFromHex(activeSeed) ?? { h: 0.64, s: 0.52, b: 0.72 };

  let stop1 = theme.stops[0];
  let stop2 = theme.stops[1];
  let stop3 = theme.stops[2];
  let stop4 = hsbToHex({
    h: (seedHsb.h + 0.11) % 1,
    s: isDark
      ? Math.min(0.68, Math.max(0.36, seedHsb.s * 0.85))
      : Math.min(0.62, Math.max(0.34, seedHsb.s * 0.82)),
    b: isDark
      ? Math.min(0.76, Math.max(0.54, seedHsb.b * 0.9))
      : Math.min(0.92, Math.max(0.72, seedHsb.b * 1.05)),
  });

  if (useCustomAccent) {
    [stop1, stop2, stop3, stop4] = buildCustomStops(activeSeed);
  }

  const gradientOpacity = project
    ? spaceThemeStrength(theme, false, isDark) * 0.34
    : isDark
      ? 0.22
      : 0.15;
  const washOpacity = project
    ? theme.baseOpacity * 0.28
    : isDark
      ? 0.12
      : 0.08;
  const grainOpacity =
    theme.grain > 0 ? theme.grain * (isDark ? 0.16 : 0.2) : 0;

  return {
    '--space-stop-1': stop1,
    '--space-stop-2': stop2,
    '--space-stop-3': stop3,
    '--space-stop-4': stop4,
    '--space-seed': activeSeed,
    '--space-accent-primary': accent.primary,
    '--space-accent-on-primary': accent.onPrimary,
    '--space-gradient-opacity': gradientOpacity.toFixed(3),
    '--space-wash-color': theme.base,
    '--space-wash-opacity': washOpacity.toFixed(3),
    '--space-grain-opacity': grainOpacity.toFixed(3),
    ...computeM3AccentTokens(activeSeed, isDark),
    ...computeGlassAccentTokens(activeSeed, isDark),
  };
}

let cachedGrainUrl: string | null = null;

/**
 * Generates a deterministic 256x256 procedural noise tile matching FerroBoard's ThemeBackdrop.MakeNoise().
 */
export function createGrainDataUrl(): string {
  if (cachedGrainUrl) return cachedGrainUrl;
  if (typeof document === 'undefined') return '';

  const side = 256;
  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const imageData = ctx.createImageData(side, side);
  const pixels = imageData.data;

  // Deterministic LCG seeded like System.Random(7)
  let seed = 7;
  const nextByte = (max: number) => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % max;
  };

  for (let i = 0; i < side * side; i++) {
    const value = nextByte(256);
    const alpha = nextByte(90);
    const o = i * 4;
    pixels[o] = value;
    pixels[o + 1] = value;
    pixels[o + 2] = value;
    pixels[o + 3] = alpha;
  }
  ctx.putImageData(imageData, 0, 0);
  cachedGrainUrl = canvas.toDataURL('image/png');
  return cachedGrainUrl;
}
