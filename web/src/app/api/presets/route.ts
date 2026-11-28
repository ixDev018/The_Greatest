import { NextResponse } from 'next/server';
import { getAllItems, getAllPresets, getUserById, saveUser } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = getUserById(body.userId || 'u1');
    const preset = getAllPresets().find(p => p.id === body.presetId);
    if (!user || !preset) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const allItems = getAllItems();
    const presetItems = preset.itemIds.map(id => allItems.find(i => i.id === id)).filter(Boolean);
    const taste = user.taste || { likedVibes: {}, likedColors: {}, likedBrands: {}, likedPresetIds: [] };
    const alreadyLiked = taste.likedPresetIds.includes(preset.id);
    const delta = alreadyLiked ? -1 : 1;

    if (alreadyLiked) {
      taste.likedPresetIds = taste.likedPresetIds.filter(id => id !== preset.id);
    } else {
      taste.likedPresetIds.push(preset.id);
    }

    taste.likedVibes[preset.vibe] = Math.max(0, (taste.likedVibes[preset.vibe] || 0) + delta);
    presetItems.forEach(item => {
      if (!item) return;
      taste.likedColors[item.color] = Math.max(0, (taste.likedColors[item.color] || 0) + delta);
      taste.likedBrands[item.brand] = Math.max(0, (taste.likedBrands[item.brand] || 0) + delta);
    });

    user.taste = taste;
    saveUser(user);
    return NextResponse.json({ user, liked: !alreadyLiked });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
