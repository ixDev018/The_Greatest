import { NextResponse } from 'next/server';
import { saveRules } from '@/lib/db';
import type { FashionRules } from '@/lib/types';

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as { rules: FashionRules };
    const r = body?.rules;
    if (!r || !r.weights || !r.colorTheory || !r.occasions) {
      return NextResponse.json({ error: 'Rules JSON must include weights, colorTheory, and occasions.' }, { status: 400 });
    }
    saveRules(r);
    return NextResponse.json({ rules: r });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
