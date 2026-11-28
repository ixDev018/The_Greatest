import { NextResponse } from 'next/server';
import { callMlTexturePrep } from '@/lib/ml-client';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const frontImage = String(body.frontImage || '');
    const backImage = typeof body.backImage === 'string' && body.backImage.trim() ? body.backImage : null;
    const maxSize = Math.min(1024, Math.max(256, Number(body.maxSize) || 1024));
    const preferWebp = body.preferWebp !== false;

    if (!frontImage) {
      return NextResponse.json({ error: 'frontImage is required' }, { status: 400 });
    }

    const mlRes = await callMlTexturePrep({ frontImage, backImage, maxSize, preferWebp });
    if (mlRes) {
      return NextResponse.json(mlRes);
    }

    // FastAPI offline — instruct client to run identical zero-cost Canvas UV atlas + Sobel bump prep
    return NextResponse.json({
      fallback: true,
      engine: 'Local Client Canvas Fallback (start ml-service for FastAPI Pillow/NumPy texture prep)',
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
