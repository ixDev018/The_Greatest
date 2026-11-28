import { NextResponse } from 'next/server';
import { clearMirrorHistory, deleteUserWardrobeItems, getUserById, saveUser } from '@/lib/db';

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const user = getUserById(body.userId || 'u1');
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    user.profile = {
      height: Number(body.profile.height),
      weight: Number(body.profile.weight),
      bodyShape: String(body.profile.bodyShape),
      chest: Number(body.profile.chest),
      waist: Number(body.profile.waist),
      hips: Number(body.profile.hips),
      inseam: Number(body.profile.inseam),
      styleSlider: Number(body.profile.styleSlider),
      onboardingComplete: true,
    };
    saveUser(user);
    return NextResponse.json({ user });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const userId = searchParams.get('userId') || 'u1';
    const user = getUserById(userId);
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    user.tokens = 0;
    user.profile = {
      height: 170,
      weight: 62,
      bodyShape: 'Rectangle',
      chest: 90,
      waist: 74,
      hips: 94,
      inseam: 76,
      styleSlider: 50,
      onboardingComplete: false,
    };
    user.taste = { likedVibes: {}, likedColors: {}, likedBrands: {}, likedPresetIds: [] };
    saveUser(user);
    deleteUserWardrobeItems(userId);
    clearMirrorHistory();

    return NextResponse.json({ deleted: true, user });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
