import * as THREE from 'three';

export interface HdriLightLobe {
  dir: [number, number, number];
  color: [number, number, number]; // Linear HDR radiance (can exceed 1.0, e.g. 12–22)
  radius: number; // Angular radius in radians
  sharpness?: number;
}

export interface HdriRectPanel {
  azCenter: number; // Radians (-PI..PI)
  azHalfWidth: number;
  elMin: number; // Radians (-PI/2..PI/2)
  elMax: number;
  color: [number, number, number]; // Linear HDR radiance
  softness?: number;
}

export interface OccasionHdriConfig {
  key: string;
  label: string;
  shortLabel: string;
  hdriUrl: string; // Local real 2K photographic CC0 .hdr served from /public/hdri/
  credit: string;
  swatches: [string, string, string];
  isDark: boolean;
  // Fallback equirectangular dome gradient (linear RGB) if .hdr is unavailable
  zenith: [number, number, number];
  horizon: [number, number, number];
  ground: [number, number, number];
  horizonBand?: {
    color: [number, number, number];
    elevation: number;
    width: number;
  };
  lobes: HdriLightLobe[];
  panels: HdriRectPanel[];
  // Scene backdrop, fog, exposure & direct shadow/fill rig matched to real HDRI
  fallbackBg: string;
  fogColor: string;
  backgroundBlurriness: number;
  backgroundIntensity: number;
  environmentIntensity: number;
  exposure: number;
  shadowOpacity: number;
  hemi: { sky: string; ground: string; intensity: number };
  keyLight: { color: string; intensity: number; pos: [number, number, number] };
  fillLight: { color: string; intensity: number; pos: [number, number, number] };
  rimLight: { color: string; intensity: number; pos: [number, number, number] };
  floor: { color: string; roughness: number; metalness: number };
  pedestal: { color: string; roughness: number; metalness: number };
  ringColor: string;
}

export const OCCASION_HDRI_PRESETS: Record<string, OccasionHdriConfig> = {
  casual: {
    key: 'casual',
    label: 'Canary Wharf Daylight',
    shortLabel: 'URBAN DAYLIGHT',
    hdriUrl: '/hdri/casual.hdr',
    credit: 'Poly Haven CC0 • Canary Wharf',
    swatches: ['#88B8E8', '#E7E4DC', '#6B7280'],
    isDark: false,
    zenith: [0.24, 0.52, 0.92],
    horizon: [1.15, 1.04, 0.88],
    ground: [0.46, 0.43, 0.38],
    horizonBand: { color: [0.45, 0.34, 0.20], elevation: 0.05, width: 0.24 },
    lobes: [
      { dir: [0.56, 0.68, 0.48], color: [19.0, 16.5, 13.0], radius: 0.14, sharpness: 2.2 },
    ],
    panels: [],
    fallbackBg: '#DFE6ED',
    fogColor: '#DFE6ED',
    backgroundBlurriness: 0.06,
    backgroundIntensity: 0.96,
    environmentIntensity: 1.05,
    exposure: 0.96,
    shadowOpacity: 0.28,
    hemi: { sky: '#D6E8FF', ground: '#B8B2A6', intensity: 0.35 },
    keyLight: { color: '#FFF7E8', intensity: 1.35, pos: [3.0, 4.8, 2.8] },
    fillLight: { color: '#C5E0FF', intensity: 0.32, pos: [-3.0, 2.4, 2.2] },
    rimLight: { color: '#FFF0DC', intensity: 0.42, pos: [-1.4, 3.1, -3.2] },
    floor: { color: '#E2E0DA', roughness: 0.84, metalness: 0.02 },
    pedestal: { color: '#E9E6DF', roughness: 0.55, metalness: 0.06 },
    ringColor: '#1C1917',
  },

  work: {
    key: 'work',
    label: 'Photo Studio Loft Hall',
    shortLabel: 'LOFT STUDIO',
    hdriUrl: '/hdri/work.hdr',
    credit: 'Poly Haven CC0 • Photo Studio Loft Hall',
    swatches: ['#F6F5F1', '#D6D2C9', '#52525B'],
    isDark: false,
    zenith: [0.76, 0.78, 0.82],
    horizon: [0.88, 0.87, 0.84],
    ground: [0.42, 0.41, 0.39],
    lobes: [
      { dir: [0.0, 0.96, 0.25], color: [6.5, 6.6, 6.8], radius: 0.55, sharpness: 1.8 },
    ],
    panels: [
      { azCenter: 0.68, azHalfWidth: 0.42, elMin: 0.08, elMax: 0.92, color: [10.5, 10.2, 9.8], softness: 0.14 },
    ],
    fallbackBg: '#EAE8E2',
    fogColor: '#EAE8E2',
    backgroundBlurriness: 0.08,
    backgroundIntensity: 0.92,
    environmentIntensity: 1.0,
    exposure: 0.98,
    shadowOpacity: 0.26,
    hemi: { sky: '#FFFFFF', ground: '#D0CCC3', intensity: 0.30 },
    keyLight: { color: '#FFFDF8', intensity: 1.25, pos: [2.5, 4.4, 3.2] },
    fillLight: { color: '#EAF0FA', intensity: 0.30, pos: [-2.8, 2.3, 2.2] },
    rimLight: { color: '#FFF0E6', intensity: 0.48, pos: [-1.4, 3.2, -3.1] },
    floor: { color: '#EAE8E2', roughness: 0.86, metalness: 0.02 },
    pedestal: { color: '#E3E0D8', roughness: 0.55, metalness: 0.06 },
    ringColor: '#141414',
  },

  'date-night': {
    key: 'date-night',
    label: 'Venice Golden Sunset',
    shortLabel: 'GOLDEN HOUR',
    hdriUrl: '/hdri/date-night.hdr',
    credit: 'Poly Haven CC0 • Venice Sunset',
    swatches: ['#33416B', '#E57C44', '#FFCC7A'],
    isDark: true,
    zenith: [0.03, 0.05, 0.15],
    horizon: [0.46, 0.18, 0.10],
    ground: [0.06, 0.04, 0.04],
    horizonBand: { color: [1.55, 0.54, 0.18], elevation: 0.03, width: 0.22 },
    lobes: [
      { dir: [-0.62, 0.18, -0.76], color: [18.0, 7.2, 2.4], radius: 0.18, sharpness: 2.0 },
    ],
    panels: [],
    fallbackBg: '#231D26',
    fogColor: '#231D26',
    backgroundBlurriness: 0.06,
    backgroundIntensity: 0.95,
    environmentIntensity: 1.1,
    exposure: 0.96,
    shadowOpacity: 0.34,
    hemi: { sky: '#7B8EC9', ground: '#4D2C1F', intensity: 0.30 },
    keyLight: { color: '#FFC07D', intensity: 1.45, pos: [2.8, 3.2, 2.6] },
    fillLight: { color: '#7894D8', intensity: 0.38, pos: [-2.9, 2.5, 2.0] },
    rimLight: { color: '#FF844B', intensity: 0.95, pos: [-2.0, 2.4, -3.1] },
    floor: { color: '#272124', roughness: 0.62, metalness: 0.08 },
    pedestal: { color: '#332B2E', roughness: 0.42, metalness: 0.18 },
    ringColor: '#E09F5A',
  },

  formal: {
    key: 'formal',
    label: 'Royal Esplanade Gala',
    shortLabel: 'ROYAL GALA',
    hdriUrl: '/hdri/formal.hdr',
    credit: 'Poly Haven CC0 • Royal Esplanade',
    swatches: ['#1F1E28', '#D4AF37', '#FFF0CC'],
    isDark: true,
    zenith: [0.03, 0.035, 0.06],
    horizon: [0.11, 0.11, 0.14],
    ground: [0.04, 0.04, 0.05],
    lobes: [
      { dir: [0.35, 0.82, 0.45], color: [20.0, 17.2, 12.2], radius: 0.13, sharpness: 2.8 },
    ],
    panels: [],
    fallbackBg: '#17161E',
    fogColor: '#17161E',
    backgroundBlurriness: 0.06,
    backgroundIntensity: 0.90,
    environmentIntensity: 1.15,
    exposure: 0.95,
    shadowOpacity: 0.36,
    hemi: { sky: '#B4C4E0', ground: '#382E22', intensity: 0.28 },
    keyLight: { color: '#FFF0D2', intensity: 1.45, pos: [2.2, 4.6, 3.1] },
    fillLight: { color: '#A5B8DA', intensity: 0.34, pos: [-2.8, 2.4, 2.3] },
    rimLight: { color: '#FFE1A8', intensity: 0.85, pos: [-1.2, 3.5, -3.2] },
    floor: { color: '#1A1B23', roughness: 0.34, metalness: 0.20 },
    pedestal: { color: '#242530', roughness: 0.30, metalness: 0.28 },
    ringColor: '#D4AF37',
  },

  party: {
    key: 'party',
    label: 'Shanghai Bund Nightlife',
    shortLabel: 'NIGHT SKYLINE',
    hdriUrl: '/hdri/party.hdr',
    credit: 'Poly Haven CC0 • Shanghai Bund',
    swatches: ['#0C1020', '#FF3B6B', '#38BDF8'],
    isDark: true,
    zenith: [0.015, 0.012, 0.04],
    horizon: [0.06, 0.03, 0.12],
    ground: [0.02, 0.02, 0.035],
    horizonBand: { color: [0.22, 0.05, 0.32], elevation: 0.0, width: 0.30 },
    lobes: [
      { dir: [0.12, 0.94, 0.32], color: [13.5, 11.8, 15.0], radius: 0.18, sharpness: 2.6 },
    ],
    panels: [
      { azCenter: 1.05, azHalfWidth: 0.14, elMin: -0.22, elMax: 0.85, color: [19.5, 1.8, 6.2], softness: 0.12 },
      { azCenter: -1.12, azHalfWidth: 0.15, elMin: -0.22, elMax: 0.85, color: [0.8, 13.5, 20.0], softness: 0.12 },
    ],
    fallbackBg: '#0B0D18',
    fogColor: '#0B0D18',
    backgroundBlurriness: 0.05,
    backgroundIntensity: 0.98,
    environmentIntensity: 1.28,
    exposure: 1.04,
    shadowOpacity: 0.40,
    hemi: { sky: '#7084E8', ground: '#241428', intensity: 0.34 },
    keyLight: { color: '#CDE0FF', intensity: 1.25, pos: [2.2, 4.2, 3.0] },
    fillLight: { color: '#FF5A7E', intensity: 0.65, pos: [3.2, 2.0, 1.4] },
    rimLight: { color: '#47E3FF', intensity: 0.92, pos: [-2.8, 2.6, -2.4] },
    floor: { color: '#10121E', roughness: 0.28, metalness: 0.25 },
    pedestal: { color: '#1B1D2C', roughness: 0.28, metalness: 0.32 },
    ringColor: '#FF3B1F',
  },
};

export function getOccasionHdriConfig(occasion: string): OccasionHdriConfig {
  return OCCASION_HDRI_PRESETS[occasion] || OCCASION_HDRI_PRESETS.work;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-5)));
  return t * t * (3 - 2 * t);
}

function wrapAngleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Procedurally synthesizes a genuine Half-Float High-Dynamic-Range (HDRI)
 * equirectangular DataTexture (radiance values up to 20.0+) for physically-based
 * Three.js PMREM IBL reflections and blurred venue backdrops.
 */
export function createOccasionHdriTexture(config: OccasionHdriConfig, width = 256, height = 128): THREE.DataTexture {
  const data = new Uint16Array(width * height * 4);
  const oneHalf = THREE.DataUtils.toHalfFloat(1.0);

  const normLobes = config.lobes.map(l => {
    const len = Math.hypot(l.dir[0], l.dir[1], l.dir[2]) || 1;
    return {
      ...l,
      nx: l.dir[0] / len,
      ny: l.dir[1] / len,
      nz: l.dir[2] / len,
      sharpness: l.sharpness ?? 2.0,
    };
  });

  let ptr = 0;
  for (let y = 0; y < height; y++) {
    // flipY = false: y = 0 is nadir (-PI/2), y = height-1 is zenith (+PI/2)
    const v = (y + 0.5) / height;
    const el = (v - 0.5) * Math.PI;
    const dy = Math.sin(el);
    const cosEl = Math.cos(el);

    // Base vertical dome gradient
    let baseR: number;
    let baseG: number;
    let baseB: number;
    if (dy >= 0) {
      const t = Math.pow(dy, 0.58);
      baseR = config.horizon[0] * (1 - t) + config.zenith[0] * t;
      baseG = config.horizon[1] * (1 - t) + config.zenith[1] * t;
      baseB = config.horizon[2] * (1 - t) + config.zenith[2] * t;
    } else {
      const t = Math.pow(-dy, 0.52);
      baseR = config.horizon[0] * (1 - t) + config.ground[0] * t;
      baseG = config.horizon[1] * (1 - t) + config.ground[1] * t;
      baseB = config.horizon[2] * (1 - t) + config.ground[2] * t;
    }

    if (config.horizonBand) {
      const bandDist = Math.abs(el - config.horizonBand.elevation) / config.horizonBand.width;
      const bandW = Math.exp(-bandDist * bandDist * 2.2);
      baseR += config.horizonBand.color[0] * bandW;
      baseG += config.horizonBand.color[1] * bandW;
      baseB += config.horizonBand.color[2] * bandW;
    }

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const az = (u - 0.5) * Math.PI * 2;
      const dx = cosEl * Math.sin(az);
      const dz = cosEl * Math.cos(az);

      let r = baseR;
      let g = baseG;
      let b = baseB;

      // Directional HDR light lobes (sun, chandeliers, tungsten pendants, spotlights)
      for (let i = 0; i < normLobes.length; i++) {
        const l = normLobes[i];
        const dot = Math.max(-1, Math.min(1, dx * l.nx + dy * l.ny + dz * l.nz));
        const angle = Math.acos(dot);
        if (angle < l.radius * 3.2) {
          const w = Math.exp(-Math.pow(angle / l.radius, l.sharpness));
          r += l.color[0] * w;
          g += l.color[1] * w;
          b += l.color[2] * w;
        }
      }

      // Rectangular HDR studio softboxes & vertical neon light tubes
      for (let i = 0; i < config.panels.length; i++) {
        const p = config.panels[i];
        const soft = p.softness ?? 0.14;
        const dAz = wrapAngleDiff(az, p.azCenter);
        const wAz = 1 - smoothstep(p.azHalfWidth, p.azHalfWidth + soft, dAz);
        if (wAz <= 0.001) continue;
        const wElLow = smoothstep(p.elMin - soft, p.elMin, el);
        const wElHigh = 1 - smoothstep(p.elMax, p.elMax + soft, el);
        const w = wAz * wElLow * wElHigh;
        if (w > 0.001) {
          r += p.color[0] * w;
          g += p.color[1] * w;
          b += p.color[2] * w;
        }
      }

      data[ptr++] = THREE.DataUtils.toHalfFloat(Math.min(60000, Math.max(0, r)));
      data[ptr++] = THREE.DataUtils.toHalfFloat(Math.min(60000, Math.max(0, g)));
      data[ptr++] = THREE.DataUtils.toHalfFloat(Math.min(60000, Math.max(0, b)));
      data[ptr++] = oneHalf;
    }
  }

  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}
