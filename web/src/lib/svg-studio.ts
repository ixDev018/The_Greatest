import type { GarmentSilhouette } from './types';

export const COLOR_PALETTE: Record<string, { hex: string; stroke: string; label: string }> = {
  black:       { hex: '#18181B', stroke: '#3F3F46', label: 'Obsidian Black' },
  white:       { hex: '#FAFAFA', stroke: '#D4D4D8', label: 'Optic White' },
  ivory:       { hex: '#F3EFE6', stroke: '#D5CDBF', label: 'Warm Ivory' },
  charcoal:    { hex: '#3F4248', stroke: '#27292E', label: 'Charcoal Slate' },
  navy:        { hex: '#1B2A4A', stroke: '#101B32', label: 'Midnight Navy' },
  vermilion:   { hex: '#FF3B1F', stroke: '#B91C1C', label: 'Editorial Vermilion' },
  cobalt:      { hex: '#1D4ED8', stroke: '#1E3A8A', label: 'Cobalt Blue' },
  emerald:     { hex: '#047857', stroke: '#064E3B', label: 'Emerald Green' },
  camel:       { hex: '#C69F73', stroke: '#8C6B46', label: 'Sand Camel' },
  burgundy:    { hex: '#7F1D3A', stroke: '#4C0F21', label: 'Oxblood Burgundy' },
  olive:       { hex: '#556B2F', stroke: '#3A4A1F', label: 'Archive Olive' },
  silver:      { hex: '#C4C9D1', stroke: '#7B828E', label: 'Liquid Silver' },
  blush:       { hex: '#E8B4BC', stroke: '#B87A84', label: 'Dusty Blush' },
  mustard:     { hex: '#CA8A04', stroke: '#854D0E', label: 'Ochre Mustard' },
  'neon-lime': { hex: '#A3E635', stroke: '#4D7C0F', label: 'Acid Neon Lime' },
};

export function shadeHex(hex: string, percent: number): string {
  const clean = (hex || '#18181B').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const amt = Math.round(2.55 * percent);
  const r = Math.min(255, Math.max(0, (num >> 16) + amt));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const b = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

export function getColorHex(colorName: string): string {
  return COLOR_PALETTE[colorName]?.hex ?? '#27272A';
}

export function createGarmentSVG(
  garmentType: string,
  colorName: string,
  silhouette: GarmentSilhouette = 'tailored',
  customHex?: string
): string {
  const info = COLOR_PALETTE[colorName] || { hex: customHex || '#27272A', stroke: '#18181B' };
  const fill = customHex || info.hex;
  const dark = shadeHex(fill, -18);
  const light = shadeHex(fill, 16);
  const isLight = ['#FAFAFA', '#F3EFE6', '#C4C9D1', '#E8B4BC', '#A3E635', '#C69F73'].includes(fill.toUpperCase());
  const detail = isLight ? 'rgba(20,20,20,0.34)' : 'rgba(255,255,255,0.28)';
  const stroke = isLight ? '#27272A' : '#09090B';
  const wide = silhouette === 'oversized' || silhouette === 'relaxed';
  const wMod = wide ? 8 : 0;

  let shape = '';
  switch (garmentType) {
    case 'blazer':
      shape = `
        <path d="M55 34 L82 24 L100 38 L118 24 L145 34 L168 ${88 + wMod} L148 96 L138 66 L142 162 L58 162 L62 66 L52 96 L32 ${88 + wMod} Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M82 24 L100 84 L118 24 L110 22 L100 58 L90 22 Z" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>
        <line x1="100" y1="84" x2="100" y2="162" stroke="${detail}" stroke-width="2"/>
        <circle cx="94" cy="108" r="3" fill="${detail}"/>
        <circle cx="94" cy="128" r="3" fill="${detail}"/>
        <rect x="67" y="122" width="18" height="4" rx="1" fill="${detail}"/>
        <rect x="115" y="122" width="18" height="4" rx="1" fill="${detail}"/>`;
      break;
    case 'trench':
      shape = `
        <path d="M56 26 L82 18 L100 32 L118 18 L144 26 L172 96 L152 104 L140 62 L148 184 L52 184 L60 62 L48 104 L28 96 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M82 18 L100 72 L118 18" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="57" y="96" width="86" height="10" rx="2" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>
        <rect x="93" y="94" width="14" height="14" rx="2" fill="${light}" stroke="${stroke}" stroke-width="1.8"/>`;
      break;
    case 'jacket':
      shape = `
        <path d="M52 36 L80 26 L100 34 L120 26 L148 36 L174 98 L152 106 L140 68 L140 156 L60 156 L60 68 L48 106 L26 98 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M80 26 L70 54 L94 64 L100 34 Z M120 26 L130 54 L106 64 L100 34 Z" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>
        <line x1="108" y1="54" x2="108" y2="156" stroke="${detail}" stroke-width="2.5" stroke-dasharray="4 3"/>
        <rect x="60" y="144" width="80" height="12" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>`;
      break;
    case 'hoodie':
      shape = `
        <path d="M74 28 C78 14, 122 14, 126 28 L148 40 L174 102 L152 110 L140 72 L144 162 L56 162 L60 72 L48 110 L26 102 L52 40 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <ellipse cx="100" cy="36" rx="18" ry="12" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <path d="M72 118 L128 118 L134 148 L66 148 Z" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>`;
      break;
    case 'shirt':
      shape = `
        <path d="M56 36 L82 26 L100 36 L118 26 L144 36 L170 98 L152 104 L138 66 L138 164 L62 164 L62 66 L48 104 L30 98 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"/>
        <path d="M82 26 L100 46 L118 26 L110 20 L100 32 L90 20 Z" fill="${light}" stroke="${stroke}" stroke-width="1.8"/>
        <line x1="100" y1="46" x2="100" y2="164" stroke="${detail}" stroke-width="2"/>
        <rect x="112" y="72" width="16" height="18" rx="2" fill="none" stroke="${detail}" stroke-width="1.8"/>`;
      break;
    case 'knit':
      shape = `
        <rect x="84" y="20" width="32" height="18" rx="4" fill="${dark}" stroke="${stroke}" stroke-width="2.2"/>
        <path d="M54 40 L84 34 L116 34 L146 40 L170 104 L150 110 L138 72 L138 162 L62 162 L62 72 L50 110 L30 104 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="62" y="150" width="76" height="12" fill="${dark}" stroke="${stroke}" stroke-width="1.8"/>`;
      break;
    case 'tee':
      shape = `
        <path d="M52 ${38 - wMod / 2} L80 30 Q100 46 120 30 L148 ${38 - wMod / 2} L172 74 L148 88 L138 68 L${136 + wMod} 160 L${64 - wMod} 160 L62 68 L52 88 L28 74 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M80 30 Q100 48 120 30" fill="none" stroke="${detail}" stroke-width="3.2"/>`;
      break;
    case 'trousers':
      shape = `
        <path d="M64 24 L136 24 L${144 + wMod} 178 L${108 + wMod / 2} 178 L100 84 L${92 - wMod / 2} 178 L${56 - wMod} 178 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="64" y="24" width="72" height="12" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <line x1="80" y1="38" x2="76" y2="168" stroke="${detail}" stroke-width="1.6"/>
        <line x1="120" y1="38" x2="124" y2="168" stroke="${detail}" stroke-width="1.6"/>`;
      break;
    case 'jeans':
      shape = `
        <path d="M64 24 L136 24 L${140 + wMod} 178 L${108 + wMod / 2} 178 L100 80 L${92 - wMod / 2} 178 L${60 - wMod} 178 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="64" y="24" width="72" height="12" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <path d="M64 50 Q80 50 84 36 M136 50 Q120 50 116 36" fill="none" stroke="${detail}" stroke-width="2"/>`;
      break;
    case 'cargo':
      shape = `
        <path d="M60 24 L140 24 L148 178 L110 178 L100 84 L90 178 L52 178 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="60" y="24" width="80" height="12" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <rect x="52" y="84" width="22" height="32" rx="2" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <rect x="126" y="84" width="22" height="32" rx="2" fill="${dark}" stroke="${stroke}" stroke-width="2"/>`;
      break;
    case 'skirt':
      shape = `
        <path d="M68 28 L132 28 L156 164 L44 164 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="68" y="28" width="64" height="12" fill="${dark}" stroke="${stroke}" stroke-width="2"/>
        <line x1="84" y1="40" x2="72" y2="162" stroke="${detail}" stroke-width="1.8"/>
        <line x1="100" y1="40" x2="100" y2="162" stroke="${detail}" stroke-width="1.8"/>
        <line x1="116" y1="40" x2="128" y2="162" stroke="${detail}" stroke-width="1.8"/>`;
      break;
    case 'sneakers':
      shape = `
        <path d="M26 122 L38 78 L68 78 L98 102 L156 112 C172 114 176 128 172 138 L26 138 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>
        <rect x="24" y="134" width="150" height="14" rx="5" fill="#FFFFFF" stroke="${stroke}" stroke-width="2.4"/>`;
      break;
    case 'boots':
      shape = `
        <path d="M60 32 L106 32 L110 108 L158 122 C170 126 172 142 164 148 L56 148 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M56 146 L166 146 L166 160 L114 160 L108 152 L88 152 L88 160 L56 160 Z" fill="#18181B" stroke="${stroke}" stroke-width="2"/>`;
      break;
    case 'loafers':
      shape = `
        <path d="M30 116 L46 86 L92 94 C112 104 146 108 168 120 C176 125 174 138 164 140 L30 140 Z" fill="${fill}" stroke="${stroke}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M28 138 L168 138 L168 150 L108 150 L100 144 L70 144 L70 152 L28 152 Z" fill="#18181B" stroke="${stroke}" stroke-width="2"/>`;
      break;
    case 'bag':
      shape = `
        <path d="M74 68 C74 34, 126 34, 126 68" fill="none" stroke="${stroke}" stroke-width="5" stroke-linecap="round"/>
        <rect x="44" y="68" width="112" height="96" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="2.6"/>
        <path d="M44 82 L100 112 L156 82" fill="${dark}" stroke="${stroke}" stroke-width="2.2"/>
        <rect x="92" y="106" width="16" height="14" rx="2" fill="#D4AF37" stroke="${stroke}" stroke-width="1.8"/>`;
      break;
    case 'sunglasses':
      shape = `
        <path d="M22 86 L178 86" stroke="${stroke}" stroke-width="4" stroke-linecap="round"/>
        <rect x="28" y="78" width="60" height="44" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>
        <rect x="112" y="78" width="60" height="44" rx="12" fill="${fill}" stroke="${stroke}" stroke-width="3.2"/>`;
      break;
    case 'belt':
      shape = `
        <ellipse cx="100" cy="100" rx="68" ry="38" fill="none" stroke="${fill}" stroke-width="18"/>
        <ellipse cx="100" cy="100" rx="68" ry="38" fill="none" stroke="${stroke}" stroke-width="2.4"/>
        <rect x="84" y="126" width="32" height="24" rx="4" fill="#D4AF37" stroke="${stroke}" stroke-width="2.4"/>`;
      break;
    default:
      shape = `<rect x="52" y="36" width="96" height="128" rx="14" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">${shape}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
