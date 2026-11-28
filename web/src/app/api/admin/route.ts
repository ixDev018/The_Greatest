import { NextResponse } from 'next/server';
import {
  getAllDisputes,
  getAllStores,
  getUserById,
  saveDispute,
  saveFitOfTheMonth,
  saveInvitedPartner,
  saveStore,
  saveUser,
} from '@/lib/db';
import type { InvitedPartner } from '@/lib/types';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const action = body.action as string;

    if (action === 'fit_of_month') {
      const fotm = {
        postId: String(body.postId),
        monthLabel: String(body.monthLabel || 'NOVEMBER 2026').trim(),
        headline: String(body.headline || '').trim(),
        editorNote: String(body.editorNote || '').trim(),
      };
      saveFitOfTheMonth(fotm);
      return NextResponse.json({ fitOfTheMonth: fotm });
    }

    if (action === 'toggle_user') {
      const user = getUserById(body.userId);
      if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });
      user.status = user.status === 'Active' ? 'Suspended' : 'Active';
      saveUser(user);
      return NextResponse.json({ user });
    }

    if (action === 'toggle_store') {
      const store = getAllStores().find(s => s.id === body.storeId);
      if (!store) return NextResponse.json({ error: 'Store not found' }, { status: 404 });
      store.status = store.status === 'Verified' ? 'Paused' : 'Verified';
      saveStore(store);
      return NextResponse.json({ store });
    }

    if (action === 'resolve_dispute') {
      const dispute = getAllDisputes().find(d => d.id === body.disputeId);
      if (!dispute) return NextResponse.json({ error: 'Dispute not found' }, { status: 404 });
      dispute.status = `Resolved (${body.resolution})`;
      saveDispute(dispute);
      return NextResponse.json({ dispute });
    }

    if (action === 'invite_partner') {
      const inv: InvitedPartner = {
        id: `INV-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        boutique: String(body.boutique || '').trim(),
        email: String(body.email || '').trim(),
        segment: String(body.segment || '').trim(),
        sentAt: new Date().toISOString().slice(0, 10),
        status: 'Invited',
      };
      saveInvitedPartner(inv);
      return NextResponse.json({ invitedPartner: inv });
    }

    return NextResponse.json({ error: 'Unknown admin action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
