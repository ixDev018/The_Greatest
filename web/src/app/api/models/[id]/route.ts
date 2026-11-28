import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

function resolveModelsDir(): string {
  const configured = process.env.SQLITE_DB_PATH || './data/the-greatest.db';
  const dbAbs = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  return path.join(path.dirname(dbAbs), 'models');
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const base = path.basename(decodeURIComponent(id || ''));
    if (!base || !/^[a-zA-Z0-9._-]+\.glb$/i.test(base)) {
      return NextResponse.json({ error: 'Invalid model identifier' }, { status: 400 });
    }

    const filePath = path.join(resolveModelsDir(), base);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Model not found' }, { status: 404 });
    }

    const data = fs.readFileSync(filePath);
    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': 'model/gltf-binary',
        'Content-Length': String(data.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
