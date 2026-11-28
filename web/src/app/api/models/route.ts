import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';

const MAX_GLB_BYTES = 25 * 1024 * 1024; // 25 MB safety limit

function resolveModelsDir(): string {
  const configured = process.env.SQLITE_DB_PATH || './data/the-greatest.db';
  const dbAbs = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  const modelsDir = path.join(path.dirname(dbAbs), 'models');
  fs.mkdirSync(modelsDir, { recursive: true });
  return modelsDir;
}

function sanitizeId(raw: string): string {
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return clean || `model-${Date.now().toString(36)}`;
}

function isValidGlb(buf: Buffer): boolean {
  // Binary glTF (.glb) files always start with ASCII magic 'glTF' (0x67 0x6C 0x54 0x46)
  return buf.length >= 12 && buf[0] === 0x67 && buf[1] === 0x6c && buf[2] === 0x54 && buf[3] === 0x46;
}

export async function POST(req: Request) {
  try {
    const contentType = req.headers.get('content-type') || '';
    let buffer: Buffer | null = null;
    let idSeed = '';

    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const file = form.get('file');
      idSeed = String(form.get('itemId') || '');
      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'Missing .glb file field' }, { status: 400 });
      }
      if (file.size > MAX_GLB_BYTES) {
        return NextResponse.json({ error: 'GLB file exceeds 25 MB limit' }, { status: 413 });
      }
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = await req.json();
      idSeed = String(body.itemId || '');
      const raw = String(body.glbBase64 || '');
      const b64 = raw.includes(',') ? raw.split(',')[1] : raw;
      if (!b64) {
        return NextResponse.json({ error: 'Missing glbBase64 payload' }, { status: 400 });
      }
      buffer = Buffer.from(b64, 'base64');
      if (buffer.length > MAX_GLB_BYTES) {
        return NextResponse.json({ error: 'GLB payload exceeds 25 MB limit' }, { status: 413 });
      }
    }

    if (!buffer || !isValidGlb(buffer)) {
      return NextResponse.json({ error: 'Invalid .glb binary (missing glTF header)' }, { status: 400 });
    }

    const modelsDir = resolveModelsDir();
    const safePrefix = sanitizeId(idSeed || 'garment');
    const filename = `${safePrefix}-${Date.now().toString(36)}.glb`;
    const filePath = path.join(modelsDir, filename);
    fs.writeFileSync(filePath, buffer);

    return NextResponse.json({
      model3dUrl: `/api/models/${encodeURIComponent(filename)}`,
      filename,
      bytes: buffer.length,
    });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
