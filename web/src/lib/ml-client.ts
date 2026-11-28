import type {
  Reconstruct3DResponse,
  SegmentResponse,
  StylingConnection,
  TexturePrepResponse,
  VtonResponse,
} from './types';

export function getMlServiceUrl(): string {
  return (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

export async function checkMlHealth(): Promise<{ online: boolean; url: string; engine: string }> {
  const url = getMlServiceUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);
    const res = await fetch(`${url}/health`, { signal: controller.signal, cache: 'no-store' });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      return { online: true, url, engine: data.engine || 'FastAPI Clothe AI' };
    }
  } catch {
    // Offline — Next.js uses clean local fallback
  }
  return { online: false, url, engine: 'Local Smart Fallback (Start ml-service for FastAPI)' };
}

export async function callMlSegment(payload: {
  imageDataUrl: string;
  tolerance?: number;
  hintName?: string;
}): Promise<SegmentResponse | null> {
  const url = getMlServiceUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${url}/ml/segment-and-tag`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) return (await res.json()) as SegmentResponse;
  } catch {
    return null;
  }
  return null;
}

export async function callMlTexturePrep(payload: {
  frontImage: string;
  backImage?: string | null;
  maxSize?: number;
  preferWebp?: boolean;
}): Promise<TexturePrepResponse | null> {
  const url = getMlServiceUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${url}/ml/texture-prep`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) return (await res.json()) as TexturePrepResponse;
  } catch {
    return null;
  }
  return null;
}

export async function callMlReconstruct3d(payload: {
  frontImage: string;
  backImage?: string | null;
  sideImage?: string | null;
  category?: string;
  garmentType?: string;
  itemId?: string;
  maxTriangles?: number;
  maxTextureSize?: number;
}): Promise<Reconstruct3DResponse | null> {
  const url = getMlServiceUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    const res = await fetch(`${url}/ml/reconstruct-3d`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) return (await res.json()) as Reconstruct3DResponse;
  } catch {
    return null;
  }
  return null;
}

export async function callMlVton(payload: {
  personImage?: string | null;
  garments: Array<{
    id: string;
    instanceId?: string;
    name: string;
    category: string;
    garmentType?: string;
    color: string;
    silhouette: string;
    image: string;
  }>;
  connections?: StylingConnection[];
  bodyShape: string;
  height: number;
  chest: number;
  waist: number;
  hips: number;
}): Promise<VtonResponse | null> {
  const url = getMlServiceUrl();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${url}/ml/vton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) return (await res.json()) as VtonResponse;
  } catch {
    return null;
  }
  return null;
}
