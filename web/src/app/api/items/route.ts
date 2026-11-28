import { NextResponse } from 'next/server';
import { deleteItemById, getItemById, getUserById, upsertItem } from '@/lib/db';
import { createGarmentSVG } from '@/lib/svg-studio';
import type { ClothingItem, GarmentCategory, GarmentSilhouette, GarmentVibe } from '@/lib/types';

function makeId(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function optionalString(val: unknown): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = body.action as string;

    if (action === 'wardrobe_upload') {
      const cat = (body.category || 'tops') as GarmentCategory;
      const color = String(body.color || 'black');
      const silhouette = (body.silhouette || 'tailored') as GarmentSilhouette;
      const typeMap: Record<string, string> = { tops: 'tee', bottoms: 'trousers', outerwear: 'blazer', shoes: 'boots', accessories: 'bag' };
      const garmentType = body.garmentType || typeMap[cat] || 'tee';

      const item: ClothingItem = {
        id: makeId('WRD'),
        name: String(body.name || 'Uploaded Piece').trim(),
        brand: String(body.brand || 'Uploaded').trim() || 'Uploaded',
        storeId: null,
        ownerId: body.userId || 'u1',
        sellerName: 'Uploaded',
        source: 'wardrobe',
        category: cat,
        garmentType,
        silhouette,
        color,
        vibe: (body.vibe || 'minimalist') as GarmentVibe,
        price: 0,
        originalPrice: null,
        condition: 'Owned',
        sizeLabel: String(body.sizeLabel || 'S'),
        dimensions: {
          chest: Number(body.chest) || 92,
          waist: Number(body.waist) || 70,
          hips: Number(body.hips) || (Number(body.waist) || 70) + 26,
          inseam: Number(body.inseam) || 76,
        },
        sizeChart: null,
        stretchPct: Number(body.stretchPct) || 0,
        stock: 1,
        boosted: false,
        clicks: 0,
        sales: 0,
        predictedReturnRate: 0,
        returnIssueNote: '',
        purchasedViaPlatform: false,
        listedForSale: false,
        image: optionalString(body.image) || createGarmentSVG(garmentType, color, silhouette),
        backImage: optionalString(body.backImage),
        sideImage: optionalString(body.sideImage),
        textureAtlasUrl: optionalString(body.textureAtlasUrl),
        bumpMapUrl: optionalString(body.bumpMapUrl),
        fabricSwatchUrl: optionalString(body.fabricSwatchUrl),
        textureAtlasVersion: optionalString(body.textureAtlasUrl) ? Number(body.textureAtlasVersion) || 3 : undefined,
        model3dUrl: optionalString(body.model3dUrl),
        aiTagMeta: body.aiTagMeta,
      };
      upsertItem(item, true);
      return NextResponse.json({ item });
    }

    if (action === 'sell_preloved') {
      const sourceItem = getItemById(body.itemId);
      const user = getUserById(body.userId || 'u1');
      if (!sourceItem || !user) return NextResponse.json({ error: 'Item or user not found' }, { status: 404 });

      // Optionally enrich source item too if seller attached new real photos/3D assets when listing
      const frontOverride = optionalString(body.image);
      const backOverride = optionalString(body.backImage);
      const sideOverride = optionalString(body.sideImage);
      const atlasOverride = optionalString(body.textureAtlasUrl);
      const bumpOverride = optionalString(body.bumpMapUrl);
      const swatchOverride = optionalString(body.fabricSwatchUrl);
      const model3dOverride = optionalString(body.model3dUrl);

      if (frontOverride) sourceItem.image = frontOverride;
      if (backOverride) sourceItem.backImage = backOverride;
      if (sideOverride) sourceItem.sideImage = sideOverride;
      if (atlasOverride) {
        sourceItem.textureAtlasUrl = atlasOverride;
        sourceItem.textureAtlasVersion = Number(body.textureAtlasVersion) || 3;
      }
      if (bumpOverride) sourceItem.bumpMapUrl = bumpOverride;
      if (swatchOverride) sourceItem.fabricSwatchUrl = swatchOverride;
      if (model3dOverride) sourceItem.model3dUrl = model3dOverride;

      sourceItem.listedForSale = true;
      upsertItem(sourceItem);

      const price = Number(body.price) || 90;
      const listing: ClothingItem = {
        ...JSON.parse(JSON.stringify(sourceItem)),
        id: makeId('PLV'),
        source: 'preloved',
        ownerId: user.id,
        sellerName: user.handle,
        price,
        originalPrice: Math.round(price * 2.2),
        condition: String(body.condition || 'Like New'),
        sizeLabel: String(body.sizeLabel || sourceItem.sizeLabel),
        stock: 1,
        listedForSale: false,
      };
      upsertItem(listing, true);
      return NextResponse.json({ listing, updatedSource: sourceItem });
    }

    if (action === 'store_add') {
      const cat = (body.category || 'outerwear') as GarmentCategory;
      const color = String(body.color || 'black');
      const silhouette = (body.silhouette || 'tailored') as GarmentSilhouette;
      const stretchPct = Number(body.stretchPct) || 0;
      const typeMap: Record<string, string> = { tops: 'shirt', bottoms: 'trousers', outerwear: 'blazer', shoes: 'loafers', accessories: 'bag' };
      const garmentType = body.garmentType || typeMap[cat] || 'blazer';
      const predictedReturnRate = stretchPct === 0 && silhouette === 'fitted' ? 23.5 : +(7 + Math.max(0, (8 - stretchPct) * 0.7)).toFixed(1);

      const sizeChart = body.sizeChart || {
        S: { chest: 90, waist: 70, hips: 96, inseam: 76, length: 65 },
        M: { chest: 96, waist: 76, hips: 102, inseam: 77, length: 67 },
        L: { chest: 104, waist: 84, hips: 110, inseam: 79, length: 69 },
      };

      const item: ClothingItem = {
        id: makeId('TG'),
        name: String(body.name || 'New Store Product').trim(),
        brand: String(body.storeName || 'ATELIER NOIR'),
        storeId: String(body.storeId || 's1'),
        ownerId: null,
        sellerName: String(body.storeName || 'ATELIER NOIR'),
        source: 'brand',
        category: cat,
        garmentType,
        silhouette,
        color,
        vibe: (body.vibe || 'minimalist') as GarmentVibe,
        price: Number(body.price) || 250,
        originalPrice: null,
        condition: 'Brand New',
        sizeLabel: 'S',
        dimensions: sizeChart.S || { chest: 90, waist: 70, hips: 96 },
        sizeChart,
        stretchPct,
        stock: Number(body.stock) || 10,
        boosted: false,
        clicks: 0,
        sales: 0,
        predictedReturnRate,
        returnIssueNote: predictedReturnRate >= 20 ? '0% stretch on fitted silhouette elevates return risk.' : '',
        purchasedViaPlatform: false,
        listedForSale: false,
        image: optionalString(body.image) || createGarmentSVG(garmentType, color, silhouette),
        backImage: optionalString(body.backImage),
        sideImage: optionalString(body.sideImage),
        textureAtlasUrl: optionalString(body.textureAtlasUrl),
        bumpMapUrl: optionalString(body.bumpMapUrl),
        fabricSwatchUrl: optionalString(body.fabricSwatchUrl),
        textureAtlasVersion: optionalString(body.textureAtlasUrl) ? Number(body.textureAtlasVersion) || 3 : undefined,
        model3dUrl: optionalString(body.model3dUrl),
        aiTagMeta: body.aiTagMeta,
      };
      upsertItem(item, true);
      return NextResponse.json({ item });
    }

    return NextResponse.json({ error: 'Unknown item action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const item = getItemById(body.itemId);
    if (!item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });

    if (body.action === 'toggle_boost') {
      item.boosted = !item.boosted;
    } else if (body.action === 'adjust_stock') {
      item.stock = Math.max(0, (Number(item.stock) || 0) + Number(body.delta || 0));
    } else if (body.action === 'update_media') {
      if (body.image !== undefined) item.image = optionalString(body.image) || item.image;
      if (body.backImage !== undefined) item.backImage = optionalString(body.backImage);
      if (body.sideImage !== undefined) item.sideImage = optionalString(body.sideImage);
      if (body.textureAtlasUrl !== undefined) {
        item.textureAtlasUrl = optionalString(body.textureAtlasUrl);
        item.textureAtlasVersion = Number(body.textureAtlasVersion) || 3;
      }
      if (body.bumpMapUrl !== undefined) item.bumpMapUrl = optionalString(body.bumpMapUrl);
      if (body.fabricSwatchUrl !== undefined) item.fabricSwatchUrl = optionalString(body.fabricSwatchUrl);
      if (body.model3dUrl !== undefined) item.model3dUrl = optionalString(body.model3dUrl);
      if (body.aiTagMeta !== undefined) item.aiTagMeta = body.aiTagMeta;
    }
    upsertItem(item);
    return NextResponse.json({ item });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const itemId = searchParams.get('itemId');
    if (!itemId) return NextResponse.json({ error: 'itemId required' }, { status: 400 });
    const existing = getItemById(itemId);
    if (!existing) return NextResponse.json({ error: 'Item not found' }, { status: 404 });
    deleteItemById(itemId);
    return NextResponse.json({ deleted: itemId });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
