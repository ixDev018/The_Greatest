import { NextResponse } from 'next/server';
import {
  getAllCommunityPosts,
  getAllDisputes,
  getAllInvitedPartners,
  getAllItems,
  getAllMarketGaps,
  getAllPresets,
  getAllStores,
  getAllUsers,
  getFitOfTheMonth,
  getMirrorHistory,
  getRules,
  resetDatabase,
} from '@/lib/db';
import { checkMlHealth } from '@/lib/ml-client';

export const dynamic = 'force-dynamic';

async function buildPayload() {
  const mlStatus = await checkMlHealth();
  return {
    users: getAllUsers(),
    stores: getAllStores(),
    items: getAllItems(),
    presets: getAllPresets(),
    rules: getRules(),
    communityPosts: getAllCommunityPosts(),
    fitOfTheMonth: getFitOfTheMonth(),
    disputes: getAllDisputes(),
    marketGaps: getAllMarketGaps(),
    invitedPartners: getAllInvitedPartners(),
    mirrorHistory: getMirrorHistory(),
    mlStatus,
  };
}

export async function GET() {
  try {
    return NextResponse.json(await buildPayload());
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (body?.action === 'reset') {
      resetDatabase();
      return NextResponse.json(await buildPayload());
    }
    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
