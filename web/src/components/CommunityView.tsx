'use client';

import React, { useState } from 'react';
import type { ClothingItem, CommunityPost, FitOfTheMonth, UserAccount } from '@/lib/types';

interface CommunityViewProps {
  user: UserAccount;
  items: ClothingItem[];
  posts: CommunityPost[];
  fitOfTheMonth: FitOfTheMonth;
  onLikePost: (postId: string) => void;
  onRemixPost: (postId: string) => void;
  onReportPost: (postId: string) => void;
  onGoCanvas: () => void;
}

export default function CommunityView({
  user,
  items,
  posts,
  fitOfTheMonth,
  onLikePost,
  onRemixPost,
  onReportPost,
  onGoCanvas,
}: CommunityViewProps) {
  const [occFilter, setOccFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'score' | 'likes' | 'newest'>('score');

  const itemMap = new Map(items.map(i => [i.id, i]));
  const fotmPost = posts.find(p => p.id === fitOfTheMonth.postId) || posts[0];
  const fotmItems = fotmPost ? fotmPost.itemIds.map(id => itemMap.get(id)).filter((x): x is ClothingItem => Boolean(x)) : [];

  const visiblePosts = posts
    .filter(p => occFilter === 'all' || p.occasion === occFilter)
    .sort((a, b) => (sortBy === 'likes' ? b.likes - a.likes : sortBy === 'newest' ? b.createdAt.localeCompare(a.createdAt) : b.score - a.score));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-obsidian">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">VERIFIED 80+ G-SCORE LOOKBOOK</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">Community Board</h1>
          <p className="text-sm text-neutral-600 mt-1">Remix any look directly onto your 3D Mannequin &amp; Canvas to swap in your own wardrobe pieces.</p>
        </div>
        <div className="bg-obsidian text-white px-5 py-3.5 flex items-center gap-4 shrink-0">
          <div>
            <div className="font-mono text-[10px] uppercase text-white/60">YOUR G-TOKENS</div>
            <div className="font-display font-extrabold text-2xl text-vermilion">⚡ {user.tokens.toLocaleString()}</div>
          </div>
          <button type="button" onClick={onGoCanvas} className="font-mono text-[10px] uppercase px-3 py-2 bg-white text-obsidian hover:bg-vermilion hover:text-white font-bold">
            + Earn (+50)
          </button>
        </div>
      </div>

      {fotmPost && (
        <div className="bg-obsidian text-white p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center border-2 border-obsidian">
          <div className="lg:col-span-6">
            <span className="inline-block font-mono text-[10px] uppercase tracking-[0.2em] px-2.5 py-1 bg-vermilion text-white font-bold">
              ★ FIT OF THE MONTH • {fitOfTheMonth.monthLabel}
            </span>
            <h2 className="font-editorial text-3xl sm:text-4xl font-bold mt-3">{fitOfTheMonth.headline}</h2>
            <p className="text-sm text-white/75 mt-2 leading-relaxed">{fitOfTheMonth.editorNote}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="font-mono text-xs px-2.5 py-1 bg-white/10">G-SCORE {fotmPost.score}/100</span>
              <span className="font-mono text-xs text-white/70">by {fotmPost.authorHandle}</span>
              <button
                type="button"
                onClick={() => onRemixPost(fotmPost.id)}
                className="font-mono text-xs uppercase px-4 py-2 bg-white text-obsidian hover:bg-vermilion hover:text-white font-bold"
              >
                Remix on 3D Mannequin &rarr;
              </button>
            </div>
          </div>
          <div className="lg:col-span-6 grid grid-cols-3 sm:grid-cols-5 gap-2">
            {fotmItems.slice(0, 5).map(it => (
              <div key={it.id} className="bg-white p-2 flex flex-col items-center">
                <img src={it.image} alt={it.name} className="w-16 h-16 object-contain" />
                <span className="font-mono text-[9px] text-obsidian truncate w-full text-center mt-1">{it.category}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {['all', 'casual', 'work', 'date-night', 'formal', 'party'].map(o => (
            <button
              key={o}
              type="button"
              onClick={() => setOccFilter(o)}
              className={`px-3 py-1.5 font-mono text-[11px] uppercase border ${
                occFilter === o ? 'bg-obsidian text-white border-obsidian' : 'bg-white border-hairline hover:border-obsidian'
              }`}
            >
              {o === 'all' ? 'All' : o.replace('-', ' ')}
            </button>
          ))}
        </div>
        <select value={sortBy} onChange={e => setSortBy(e.target.value as 'score' | 'likes' | 'newest')} className="text-xs font-mono bg-white border border-obsidian px-3 py-1.5">
          <option value="score">Sort: Top G-Score</option>
          <option value="likes">Sort: Most Liked</option>
          <option value="newest">Sort: Newest</option>
        </select>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {visiblePosts.map(post => {
          const lookItems = post.itemIds.map(id => itemMap.get(id)).filter((x): x is ClothingItem => Boolean(x));
          return (
            <article key={post.id} className="bg-white border border-obsidian/20 hover:border-obsidian flex flex-col justify-between transition-colors">
              <div className="p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="font-semibold text-sm">{post.authorName}</div>
                    <div className="font-mono text-[10px] text-neutral-500">{post.authorHandle} • {post.occasion.toUpperCase()}</div>
                  </div>
                  <div className="bg-obsidian text-white px-2.5 py-1 text-center">
                    <div className="font-mono text-[8px] opacity-70">G-SCORE</div>
                    <div className="font-display font-extrabold text-lg leading-none text-jade">{post.score}</div>
                  </div>
                </div>
                <div className="grid grid-cols-2 auto-rows-[96px] content-start gap-2 bg-chalk p-3 border border-hairline min-h-[175px]">
                  {lookItems.slice(0, 4).map(it => (
                    <div key={it.id} className="h-[96px] bg-white p-2 flex flex-col items-center justify-center border border-hairline/70">
                      <img src={it.image} alt={it.name} className="h-14 max-w-full object-contain garment-cutout-shadow" />
                      <span className="font-mono text-[9px] text-neutral-500 truncate w-full text-center mt-1">{it.name}</span>
                    </div>
                  ))}
                </div>
                <h3 className="font-editorial text-2xl font-bold mt-3">{post.title}</h3>
                <p className="text-xs text-neutral-600 mt-1.5 leading-relaxed">{post.caption}</p>
              </div>
              <div className="px-4 py-3 border-t border-hairline bg-alabaster/40 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLikePost(post.id)}
                    className={`font-mono text-xs px-3 py-1.5 border ${
                      post.likedByMe ? 'bg-vermilion text-white border-vermilion' : 'bg-white border-hairline hover:border-obsidian'
                    }`}
                  >
                    {post.likedByMe ? '♥' : '♡'} {post.likes}
                  </button>
                  <button type="button" onClick={() => onReportPost(post.id)} className="font-mono text-[10px] text-neutral-400 hover:text-crimson">
                    {post.reported ? 'Flagged' : 'Report'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => onRemixPost(post.id)}
                  className="font-mono text-xs uppercase px-4 py-1.5 bg-obsidian text-white hover:bg-vermilion font-semibold"
                >
                  Remix ({post.remixes})
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
