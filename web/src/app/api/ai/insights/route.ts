import { NextResponse } from 'next/server';
import { getAllItems, getAllPresets, getRules, getUserById } from '@/lib/db';
import { generateStylistInsights } from '@/lib/insights';
import type { CanvasEntry, ClothingItem, StylingConnection } from '@/lib/types';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = getUserById(body.userId || 'u1');
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const allItems = getAllItems();
    const itemMap = new Map(allItems.map(i => [i.id, i]));
    const rawEntries: CanvasEntry[] = Array.isArray(body.canvasItems) ? body.canvasItems : [];
    const connections: StylingConnection[] = Array.isArray(body.connections) ? body.connections : [];
    const canvasEntries = rawEntries
      .map(e => ({ ...e, item: itemMap.get(e.itemId) }))
      .filter((e): e is CanvasEntry & { item: ClothingItem } => Boolean(e.item));

    const insights = await generateStylistInsights({
      prompt: String(body.prompt || ''),
      canvasEntries,
      connections,
      occasion: String(body.occasion || 'work'),
      user,
      allItems,
      presets: getAllPresets(),
      rules: getRules(),
    });

    return NextResponse.json(insights);
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
