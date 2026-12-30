import type { WallpaperPresetId } from '@/lib/types';

export interface WallpaperPreset {
  id: WallpaperPresetId;
  nameKey:
    | 'wallpaper.preset.auroraSilk'
    | 'wallpaper.preset.midnightDune'
    | 'wallpaper.preset.oceanPrism'
    | 'wallpaper.preset.sunsetBloom'
    | 'wallpaper.preset.forestMist'
    | 'wallpaper.preset.monochromeStudio';
  lightBackground: string;
  darkBackground: string;
  previewLight: string;
  previewDark: string;
}

function svgDataUrl(svg: string): string {
  const encoded = encodeURIComponent(svg.replace(/\s+/g, ' ').trim());
  return `url("data:image/svg+xml,${encoded}")`;
}

const AURORA_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#e4ecff"/>
      <stop offset="48%" stop-color="#efe8ff"/>
      <stop offset="100%" stop-color="#d7f3f7"/>
    </linearGradient>
    <radialGradient id="a" cx="20%" cy="18%" r="55%">
      <stop offset="0%" stop-color="#7c6cf6" stop-opacity="0.62"/>
      <stop offset="100%" stop-color="#7c6cf6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="82%" cy="22%" r="52%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="56%" cy="84%" r="58%">
      <stop offset="0%" stop-color="#2dd4bf" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#2dd4bf" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="d" cx="15%" cy="82%" r="44%">
      <stop offset="0%" stop-color="#e879f9" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#e879f9" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <rect width="1600" height="1000" fill="url(#d)"/>
  <path d="M-80 680 C 320 420, 680 860, 1140 520 S 1500 320, 1680 440 L1680 1040 L-80 1040 Z" fill="#ffffff" fill-opacity="0.24"/>
</svg>`);

const AURORA_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0b1026"/>
      <stop offset="50%" stop-color="#14112f"/>
      <stop offset="100%" stop-color="#091b24"/>
    </linearGradient>
    <radialGradient id="a" cx="22%" cy="18%" r="54%">
      <stop offset="0%" stop-color="#6366f1" stop-opacity="0.65"/>
      <stop offset="100%" stop-color="#6366f1" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="80%" cy="24%" r="50%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="55%" cy="82%" r="56%">
      <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="d" cx="18%" cy="82%" r="42%">
      <stop offset="0%" stop-color="#a855f7" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <rect width="1600" height="1000" fill="url(#d)"/>
  <path d="M-80 700 C 340 430, 720 840, 1160 500 S 1500 320, 1680 430 L1680 1040 L-80 1040 Z" fill="#818cf8" fill-opacity="0.08"/>
</svg>`);

const DUNE_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fef3e2"/>
      <stop offset="55%" stop-color="#fde4cf"/>
      <stop offset="100%" stop-color="#e9d8f4"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#fb7185" stop-opacity="0.42"/>
    </linearGradient>
    <linearGradient id="hill2" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#c084fc" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="#f97316" stop-opacity="0.32"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <circle cx="1180" cy="240" r="170" fill="#fbbf24" fill-opacity="0.42"/>
  <path d="M0 540 C 320 400, 620 680, 980 510 C 1260 380, 1440 440, 1600 390 L1600 1000 L0 1000 Z" fill="url(#hill1)"/>
  <path d="M0 700 C 360 560, 740 820, 1180 620 C 1380 530, 1500 580, 1600 550 L1600 1000 L0 1000 Z" fill="url(#hill2)"/>
</svg>`);

const DUNE_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1a1225"/>
      <stop offset="55%" stop-color="#281726"/>
      <stop offset="100%" stop-color="#121426"/>
    </linearGradient>
    <linearGradient id="hill1" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d97706" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#be123c" stop-opacity="0.34"/>
    </linearGradient>
    <linearGradient id="hill2" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7e22ce" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#9a3412" stop-opacity="0.28"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#sky)"/>
  <circle cx="1180" cy="240" r="185" fill="#f59e0b" fill-opacity="0.22"/>
  <path d="M0 540 C 320 400, 620 680, 980 510 C 1260 380, 1440 440, 1600 390 L1600 1000 L0 1000 Z" fill="url(#hill1)"/>
  <path d="M0 700 C 360 560, 740 820, 1180 620 C 1380 530, 1500 580, 1600 550 L1600 1000 L0 1000 Z" fill="url(#hill2)"/>
</svg>`);

const OCEAN_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d8f0ff"/>
      <stop offset="50%" stop-color="#d7f6f4"/>
      <stop offset="100%" stop-color="#dbeafe"/>
    </linearGradient>
    <radialGradient id="a" cx="15%" cy="30%" r="55%">
      <stop offset="0%" stop-color="#0284c7" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="85%" cy="75%" r="55%">
      <stop offset="0%" stop-color="#0d9488" stop-opacity="0.46"/>
      <stop offset="100%" stop-color="#0d9488" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="72%" cy="15%" r="48%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <polygon points="0,0 760,0 420,1000 0,1000" fill="#ffffff" fill-opacity="0.18"/>
  <polygon points="940,0 1600,0 1600,660 740,1000" fill="#0ea5e9" fill-opacity="0.12"/>
</svg>`);

const OCEAN_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#061529"/>
      <stop offset="50%" stop-color="#082032"/>
      <stop offset="100%" stop-color="#0a162b"/>
    </linearGradient>
    <radialGradient id="a" cx="15%" cy="28%" r="55%">
      <stop offset="0%" stop-color="#0284c7" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="84%" cy="76%" r="55%">
      <stop offset="0%" stop-color="#0f766e" stop-opacity="0.54"/>
      <stop offset="100%" stop-color="#0f766e" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="70%" cy="18%" r="45%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <polygon points="0,0 760,0 420,1000 0,1000" fill="#38bdf8" fill-opacity="0.06"/>
  <polygon points="940,0 1600,0 1600,660 740,1000" fill="#2dd4bf" fill-opacity="0.07"/>
</svg>`);

const SUNSET_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ffe4e6"/>
      <stop offset="48%" stop-color="#ffedd5"/>
      <stop offset="100%" stop-color="#f3e8ff"/>
    </linearGradient>
    <radialGradient id="a" cx="25%" cy="22%" r="55%">
      <stop offset="0%" stop-color="#fb7185" stop-opacity="0.58"/>
      <stop offset="100%" stop-color="#fb7185" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="76%" cy="32%" r="54%">
      <stop offset="0%" stop-color="#fb923c" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="#fb923c" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="55%" cy="85%" r="58%">
      <stop offset="0%" stop-color="#a855f7" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
</svg>`);

const SUNSET_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#220e1e"/>
      <stop offset="50%" stop-color="#24131c"/>
      <stop offset="100%" stop-color="#171029"/>
    </linearGradient>
    <radialGradient id="a" cx="24%" cy="22%" r="55%">
      <stop offset="0%" stop-color="#e11d48" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#e11d48" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="78%" cy="32%" r="52%">
      <stop offset="0%" stop-color="#ea580c" stop-opacity="0.42"/>
      <stop offset="100%" stop-color="#ea580c" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="52%" cy="84%" r="58%">
      <stop offset="0%" stop-color="#9333ea" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#9333ea" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
</svg>`);

const FOREST_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#dcfce7"/>
      <stop offset="50%" stop-color="#e2f7f0"/>
      <stop offset="100%" stop-color="#dbeafe"/>
    </linearGradient>
    <radialGradient id="a" cx="20%" cy="24%" r="56%">
      <stop offset="0%" stop-color="#10b981" stop-opacity="0.46"/>
      <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="80%" cy="26%" r="50%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="55%" cy="84%" r="56%">
      <stop offset="0%" stop-color="#84cc16" stop-opacity="0.36"/>
      <stop offset="100%" stop-color="#84cc16" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <path d="M-40 650 Q 420 480 860 660 T 1640 540 L1640 1000 L-40 1000 Z" fill="#059669" fill-opacity="0.14"/>
</svg>`);

const FOREST_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#071a16"/>
      <stop offset="50%" stop-color="#0c1f1c"/>
      <stop offset="100%" stop-color="#0a1924"/>
    </linearGradient>
    <radialGradient id="a" cx="22%" cy="22%" r="56%">
      <stop offset="0%" stop-color="#10b981" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#10b981" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="80%" cy="24%" r="50%">
      <stop offset="0%" stop-color="#0284c7" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="c" cx="55%" cy="84%" r="56%">
      <stop offset="0%" stop-color="#14b8a6" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#14b8a6" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <rect width="1600" height="1000" fill="url(#c)"/>
  <path d="M-40 650 Q 420 480 860 660 T 1640 540 L1640 1000 L-40 1000 Z" fill="#059669" fill-opacity="0.16"/>
</svg>`);

const MONO_LIGHT_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f1f5f9"/>
      <stop offset="50%" stop-color="#e2e8f0"/>
      <stop offset="100%" stop-color="#cbd5e1"/>
    </linearGradient>
    <radialGradient id="a" cx="28%" cy="18%" r="58%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.88"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="76%" cy="80%" r="55%">
      <stop offset="0%" stop-color="#64748b" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#64748b" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <circle cx="1180" cy="260" r="340" fill="#94a3b8" fill-opacity="0.16"/>
</svg>`);

const MONO_DARK_SVG = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="55%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#090d16"/>
    </linearGradient>
    <radialGradient id="a" cx="28%" cy="18%" r="58%">
      <stop offset="0%" stop-color="#64748b" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#64748b" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="b" cx="78%" cy="82%" r="52%">
      <stop offset="0%" stop-color="#334155" stop-opacity="0.52"/>
      <stop offset="100%" stop-color="#334155" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1000" fill="url(#bg)"/>
  <rect width="1600" height="1000" fill="url(#a)"/>
  <rect width="1600" height="1000" fill="url(#b)"/>
  <circle cx="1180" cy="260" r="340" fill="#94a3b8" fill-opacity="0.09"/>
</svg>`);

export const WALLPAPER_PRESETS: WallpaperPreset[] = [
  {
    id: 'aurora-silk',
    nameKey: 'wallpaper.preset.auroraSilk',
    lightBackground: AURORA_LIGHT_SVG,
    darkBackground: AURORA_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #7c6cf6 0%, #38bdf8 52%, #2dd4bf 100%)',
    previewDark: 'linear-gradient(135deg, #312e81 0%, #0369a1 52%, #0f766e 100%)',
  },
  {
    id: 'midnight-dune',
    nameKey: 'wallpaper.preset.midnightDune',
    lightBackground: DUNE_LIGHT_SVG,
    darkBackground: DUNE_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #fbbf24 0%, #fb7185 55%, #c084fc 100%)',
    previewDark: 'linear-gradient(135deg, #78350f 0%, #9f1239 55%, #581c87 100%)',
  },
  {
    id: 'ocean-prism',
    nameKey: 'wallpaper.preset.oceanPrism',
    lightBackground: OCEAN_LIGHT_SVG,
    darkBackground: OCEAN_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #38bdf8 0%, #0284c7 52%, #0d9488 100%)',
    previewDark: 'linear-gradient(135deg, #0c4a6e 0%, #075985 52%, #115e59 100%)',
  },
  {
    id: 'sunset-bloom',
    nameKey: 'wallpaper.preset.sunsetBloom',
    lightBackground: SUNSET_LIGHT_SVG,
    darkBackground: SUNSET_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #fb7185 0%, #fb923c 55%, #a855f7 100%)',
    previewDark: 'linear-gradient(135deg, #881337 0%, #9a3412 55%, #581c87 100%)',
  },
  {
    id: 'forest-mist',
    nameKey: 'wallpaper.preset.forestMist',
    lightBackground: FOREST_LIGHT_SVG,
    darkBackground: FOREST_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #34d399 0%, #10b981 52%, #38bdf8 100%)',
    previewDark: 'linear-gradient(135deg, #064e3b 0%, #0f766e 52%, #0c4a6e 100%)',
  },
  {
    id: 'monochrome-studio',
    nameKey: 'wallpaper.preset.monochromeStudio',
    lightBackground: MONO_LIGHT_SVG,
    darkBackground: MONO_DARK_SVG,
    previewLight: 'linear-gradient(135deg, #f8fafc 0%, #cbd5e1 55%, #64748b 100%)',
    previewDark: 'linear-gradient(135deg, #334155 0%, #1e293b 55%, #090d16 100%)',
  },
];

export function getWallpaperPreset(id: string): WallpaperPreset {
  return (
    WALLPAPER_PRESETS.find((preset) => preset.id === id) ?? WALLPAPER_PRESETS[0]
  );
}
