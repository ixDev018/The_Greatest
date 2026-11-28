import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { callMlReconstruct3d } from '@/lib/ml-client';
import type { Reconstruct3DResponse } from '@/lib/types';

function resolveModelsDir(): string {
  const configured = process.env.SQLITE_DB_PATH || './data/the-greatest.db';
  const dbAbs = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  const modelsDir = path.join(path.dirname(dbAbs), 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  return modelsDir;
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return clean || `recon-${Date.now().toString(36)}`;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const frontImage = String(body.frontImage || '');
    if (!frontImage) {
      return NextResponse.json({ error: 'frontImage is required' }, { status: 400 });
    }

    const mlRes = await callMlReconstruct3d({
      frontImage,
      backImage: typeof body.backImage === 'string' && body.backImage.trim() ? body.backImage : null,
      sideImage: typeof body.sideImage === 'string' && body.sideImage.trim() ? body.sideImage : null,
      category: String(body.category || 'tops'),
      garmentType: String(body.garmentType || ''),
      itemId: String(body.itemId || ''),
      maxTriangles: Math.min(25000, Math.max(2000, Number(body.maxTriangles) || 15000)),
      maxTextureSize: Math.min(1024, Math.max(256, Number(body.maxTextureSize) || 1024)),
    });

    if (mlRes && mlRes.available && mlRes.glbBase64) {
      // Persist returned .glb inside Next.js data/models so it serves fast even if ml-service stops
      const buf = Buffer.from(mlRes.glbBase64, 'base64');
      if (buf.length >= 12 && buf[0] === 0x67 && buf[1] === 0x6c && buf[2] === 0x54 && buf[3] === 0x46) {
        const filename = `${sanitizeId(String(body.itemId || body.garmentType || 'garment'))}-${Date.now().toString(36)}.glb`;
        fs.writeFileSync(path.join(resolveModelsDir(), filename), buf);
        const persisted: Reconstruct3DResponse = {
          available: true,
          status: 'ok',
          engine: mlRes.engine,
          model3dUrl: `/api/models/${encodeURIComponent(filename)}`,
          triangleCount: mlRes.triangleCount ?? null,
          textureSize: mlRes.textureSize ?? 1024,
          builderVersion: mlRes.builderVersion,
          message: mlRes.message,
        };
        return NextResponse.json(persisted);
      }
    }

    if (mlRes) {
      return NextResponse.json({
        ...mlRes,
        glbBase64: undefined,
      } satisfies Reconstruct3DResponse);
    }

    // Graceful zero-error fallback when ml-service or GPU generator isn't active
    const fallback: Reconstruct3DResponse = {
      available: false,
      status: 'unavailable',
      engine: 'Tier 1/2 Fallback (Photo-Textured UV Mannequin)',
      model3dUrl: null,
      triangleCount: null,
      textureSize: null,
      message:
        'Optional 3D .glb generator is offline or unconfigured. Seamlessly using Tier 1/2 real-photo UV texture + bump map on 3D Mannequin.',
    };
    return NextResponse.json(fallback);
  } catch (err) {
    const fallback: Reconstruct3DResponse = {
      available: false,
      status: 'fallback',
      engine: 'Tier 1/2 Fallback (Photo-Textured UV Mannequin)',
      model3dUrl: null,
      message: `3D reconstruction skipped (${String(err)}). Continuing with Tier 1/2 photo-textured 3D mannequin.`,
    };
    return NextResponse.json(fallback);
  }
}
