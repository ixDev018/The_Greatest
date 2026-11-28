import { NextResponse } from 'next/server';
import { getItemById, upsertItem } from '@/lib/db';
import { getGarmentDimensionsForSize } from '@/lib/gscore';
import type { ClothingItem } from '@/lib/types';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const mode = body.mode as 'click' | 'purchase';
    const itemIds: string[] = Array.isArray(body.itemIds) ? body.itemIds : [body.itemId].filter(Boolean);
    const userId = body.userId || 'u1';
    const chosenSize: string | undefined = body.size;

    if (mode === 'click') {
      const updated: ClothingItem[] = [];
      for (const id of itemIds) {
        const it = getItemById(id);
        if (!it) continue;
        it.clicks = (Number(it.clicks) || 0) + 1;
        upsertItem(it);
        updated.push(it);
      }
      return NextResponse.json({
        affiliateToken: `AFF-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        updated,
      });
    }

    const wardrobeCopies: Array<{ originalId: string; copy: ClothingItem }> = [];
    for (const id of itemIds) {
      const it = getItemById(id);
      if (!it) continue;
      it.sales = (Number(it.sales) || 0) + 1;
      if (it.stock > 0) it.stock -= 1;
      upsertItem(it);

      const sz = chosenSize || it.sizeLabel;
      const copy: ClothingItem = {
        ...JSON.parse(JSON.stringify(it)),
        id: `WRD-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        source: 'wardrobe',
        ownerId: userId,
        price: 0,
        stock: 1,
        sizeLabel: sz,
        dimensions: getGarmentDimensionsForSize(it, sz),
        condition: 'Owned',
        purchasedViaPlatform: true,
        listedForSale: false,
      };
      upsertItem(copy, true);
      wardrobeCopies.push({ originalId: it.id, copy });
    }

    return NextResponse.json({ purchasedCount: wardrobeCopies.length, wardrobeCopies });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
