import { NextResponse } from 'next/server';
import {
  deleteCommunityPost,
  getAllCommunityPosts,
  getFitOfTheMonth,
  getUserById,
  saveFitOfTheMonth,
  saveUser,
  upsertCommunityPost,
} from '@/lib/db';
import type { CommunityPost } from '@/lib/types';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = getUserById(body.userId || 'u1');
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const post: CommunityPost = {
      id: `CP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      authorId: user.id,
      authorName: user.name,
      authorHandle: user.handle,
      title: String(body.title || 'Editorial Look').trim(),
      caption: String(body.caption || '').trim(),
      occasion: String(body.occasion || 'work'),
      score: Number(body.score) || 85,
      itemIds: Array.isArray(body.itemIds) ? body.itemIds : [],
      connections: Array.isArray(body.connections) ? body.connections : undefined,
      likes: 1,
      likedByMe: true,
      remixes: 0,
      createdAt: new Date().toISOString().slice(0, 10),
      reported: false,
      reportReason: '',
      brokenLink: false,
    };

    upsertCommunityPost(post, true);
    user.tokens += 50;
    saveUser(user);
    return NextResponse.json({ post, user });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const post = getAllCommunityPosts().find(p => p.id === body.postId);
    if (!post) return NextResponse.json({ error: 'Post not found' }, { status: 404 });

    if (body.action === 'like') {
      post.likedByMe = !post.likedByMe;
      post.likes += post.likedByMe ? 1 : -1;
    } else if (body.action === 'remix') {
      post.remixes += 1;
    } else if (body.action === 'report') {
      post.reported = true;
      post.reportReason = String(body.reason || 'Flagged by community member for review.');
    } else if (body.action === 'approve') {
      post.reported = false;
      post.reportReason = '';
      post.brokenLink = false;
    }

    upsertCommunityPost(post);
    return NextResponse.json({ post });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const postId = searchParams.get('postId');
    if (!postId) return NextResponse.json({ error: 'postId required' }, { status: 400 });

    deleteCommunityPost(postId);
    const fotm = getFitOfTheMonth();
    if (fotm.postId === postId) {
      const remaining = getAllCommunityPosts();
      if (remaining[0]) {
        fotm.postId = remaining[0].id;
        saveFitOfTheMonth(fotm);
      }
    }
    return NextResponse.json({ removed: postId });
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
