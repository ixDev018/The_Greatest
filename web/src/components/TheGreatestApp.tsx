'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import CanvasStudio from './CanvasStudio';
import WardrobeView from './WardrobeView';
import MirrorCheckView from './MirrorCheckView';
import CommunityView from './CommunityView';
import ProfileView from './ProfileView';
import StoreDashboard from './StoreDashboard';
import AdminConsole from './AdminConsole';
import { evaluateOutfit, findBestFittingSize, getUpgradeSuggestions, rankPresetsForUser } from '@/lib/gscore';
import {
  autoWireOutfit,
  computeChainLayout,
  getValidRelationsForPair,
  hydrateSerializedConnections,
  resolveInitialConnection,
  serializeConnections,
  wouldCreateLayerCycle,
} from '@/lib/styling-graph';
import type {
  BootstrapPayload,
  CanvasEntry,
  ClothingItem,
  InsightsResponse,
  Role,
  StylingConnection,
  UserProfile,
} from '@/lib/types';

interface ToastItem {
  id: string;
  msg: string;
  tone: 'dark' | 'success' | 'accent' | 'danger';
}

// Non-overlapping editorial grid coordinates inside the 1400x960 virtual flatlay board
function getEditorialSlotPos(category: string, countInCategory: number): { x: number; y: number } {
  const CARD_STEP_X = 188;
  const CARD_STEP_Y = 210;
  const bases: Record<string, { x: number; y: number; dir: 'right' | 'down' }> = {
    accessories: { x: 48, y: 60, dir: 'down' },
    tops:        { x: 248, y: 52, dir: 'right' },
    outerwear:   { x: 452, y: 52, dir: 'right' },
    bottoms:     { x: 248, y: 274, dir: 'right' },
    shoes:       { x: 452, y: 274, dir: 'right' },
  };
  const cfg = bases[category] || { x: 248, y: 160, dir: 'right' };
  if (cfg.dir === 'down') {
    return { x: cfg.x + Math.floor(countInCategory / 3) * CARD_STEP_X, y: cfg.y + (countInCategory % 3) * CARD_STEP_Y };
  }
  return {
    x: cfg.x + (countInCategory % 3) * CARD_STEP_X,
    y: cfg.y + Math.floor(countInCategory / 3) * CARD_STEP_Y,
  };
}

function getZonePos(category: string, existingSameCategoryCount: number): { x: number; y: number } {
  return getEditorialSlotPos(category, existingSameCategoryCount);
}

export default function TheGreatestApp() {
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [userTab, setUserTab] = useState<'canvas' | 'wardrobe' | 'mirror' | 'community' | 'profile'>('canvas');
  const [adminTab, setAdminTab] = useState<'rules' | 'fotm' | 'moderation' | 'social' | 'predictive'>('rules');
  const [activeStoreId, setActiveStoreId] = useState('s1');

  // Interactive Canvas state (synced across 3D Mannequin, 2D Flatlay & VTON)
  const [occasion, setOccasion] = useState('work');
  const [canvasItems, setCanvasItems] = useState<CanvasEntry[]>([
    { instanceId: 'init-3', itemId: 'TG-006', x: 96, y: 74, z: 10, selectedSize: 'M' },
    { instanceId: 'init-1', itemId: 'TG-002', x: 374, y: 74, z: 11, selectedSize: 'S' },
    { instanceId: 'init-2', itemId: 'TG-216', x: 374, y: 342, z: 12, selectedSize: 'S' },
    { instanceId: 'init-4', itemId: 'TG-007', x: 652, y: 342, z: 13, selectedSize: 'EU 38' },
  ]);
  const [connections, setConnections] = useState<StylingConnection[]>([
    { id: 'sc-init-1', sourceInstanceId: 'init-3', targetInstanceId: 'init-1', relation: 'worn-open-over' },
    { id: 'sc-init-2', sourceInstanceId: 'init-1', targetInstanceId: 'init-2', relation: 'tucked-into' },
    { id: 'sc-init-3', sourceInstanceId: 'init-2', targetInstanceId: 'init-4', relation: 'cuffed-above' },
  ]);
  const [activePresetId, setActivePresetId] = useState<string | null>('pre-1');

  // Insights Assistant state
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);

  // Modals & Toasts
  const [checkoutModal, setCheckoutModal] = useState<{ itemIds: string[]; singleSize?: string; token: string } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [pubTitle, setPubTitle] = useState('');
  const [pubCaption, setPubCaption] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((msg: string, tone: ToastItem['tone'] = 'dark') => {
    const id = Math.random().toString(36).slice(2);
    setToasts(prev => [...prev, { id, msg, tone }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3600);
  }, []);

  const refresh = useCallback(async () => {
    const res = await fetch('/api/bootstrap', { cache: 'no-store' });
    if (res.ok) {
      setData((await res.json()) as BootstrapPayload);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const currentUser = data?.users[0] || null;
  const itemMap = useMemo(() => new Map((data?.items || []).map(i => [i.id, i])), [data?.items]);

  const hydratedCanvas = useMemo(
    () =>
      canvasItems
        .map(e => {
          const item = itemMap.get(e.itemId);
          return item ? { ...e, item } : null;
        })
        .filter((x): x is CanvasEntry & { item: ClothingItem } => Boolean(x)),
    [canvasItems, itemMap]
  );

  const evalResult = useMemo(() => {
    if (!currentUser || !data) {
      return evaluateOutfit([], { height: 168, weight: 59, bodyShape: 'Hourglass', chest: 88, waist: 68, hips: 94, inseam: 76, styleSlider: 45, onboardingComplete: true }, occasion);
    }
    return evaluateOutfit(hydratedCanvas, currentUser.profile, occasion, data.rules, connections);
  }, [hydratedCanvas, currentUser, data, occasion, connections]);

  const upgrades = useMemo(() => {
    if (!currentUser || !data) return null;
    return getUpgradeSuggestions(hydratedCanvas, evalResult, data.items, currentUser, occasion, data.rules, connections);
  }, [hydratedCanvas, evalResult, data, currentUser, occasion, connections]);

  const rankedPresets = useMemo(() => {
    if (!currentUser || !data) return [];
    return rankPresetsForUser(data.presets, data.items, currentUser, occasion, data.rules);
  }, [data, currentUser, occasion]);

  const askInsights = useCallback(
    async (prompt: string) => {
      if (!currentUser) return;
      setInsightsLoading(true);
      try {
        const res = await fetch('/api/ai/insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: currentUser.id,
            prompt,
            occasion,
            canvasItems,
            connections,
          }),
        });
        if (res.ok) {
          setInsights((await res.json()) as InsightsResponse);
        }
      } finally {
        setInsightsLoading(false);
      }
    },
    [currentUser, occasion, canvasItems, connections]
  );

  // Refresh AI Insights automatically when entering Canvas or changing outfit / chain
  const canvasSig =
    canvasItems.map(c => `${c.itemId}:${c.selectedSize}`).join('|') +
    '#' +
    connections.map(c => `${c.sourceInstanceId}>${c.relation}>${c.targetInstanceId}:${(c.modifiers || []).join(',')}`).join('|') +
    '@' +
    occasion;
  useEffect(() => {
    if (role === 'user' && userTab === 'canvas' && currentUser) {
      const timer = setTimeout(() => {
        askInsights('');
      }, 280);
      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, userTab, canvasSig, currentUser?.id]);

  // Handlers
  const handleAddItem = (itemId: string, coords?: { x: number; y: number }, preferredSize?: string) => {
    const item = itemMap.get(itemId);
    if (!item || !currentUser || !data) return;
    if (canvasItems.some(c => c.itemId === itemId)) {
      toast(`"${item.name}" is already on your mannequin/canvas.`, 'dark');
      return;
    }
    const sameCatCount = canvasItems.filter(c => itemMap.get(c.itemId)?.category === item.category).length;
    const pos = coords || getZonePos(item.category, sameCatCount);
    const best = preferredSize || findBestFittingSize(item, currentUser.profile, data.rules).bestSize || item.sizeLabel;
    const maxZ = canvasItems.reduce((m, c) => Math.max(m, c.z), 10) + 1;
    setActivePresetId(null);
    setCanvasItems(prev => [...prev, { instanceId: `CV-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, itemId, x: pos.x, y: pos.y, z: maxZ, selectedSize: best }]);
  };

  // Styling Chain CRUD Handlers
  const handleAddConnection = (sourceInstanceId: string, targetInstanceId: string): string | null => {
    const src = hydratedCanvas.find(e => e.instanceId === sourceInstanceId);
    const tgt = hydratedCanvas.find(e => e.instanceId === targetInstanceId);
    if (!src || !tgt || sourceInstanceId === targetInstanceId) return null;

    const existing = connections.find(
      c =>
        (c.sourceInstanceId === sourceInstanceId && c.targetInstanceId === targetInstanceId) ||
        (c.sourceInstanceId === targetInstanceId && c.targetInstanceId === sourceInstanceId)
    );
    if (existing) {
      toast('These two pieces are already linked — click the link pill to configure.', 'dark');
      return existing.id;
    }

    const resolved = resolveInitialConnection(src, tgt);
    if (wouldCreateLayerCycle(connections, resolved.sourceInstanceId, resolved.targetInstanceId, resolved.relation)) {
      toast('Cannot create a circular layering loop — flip or adjust an existing layer link first.', 'danger');
      return null;
    }

    const id = `SC-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const nextConn: StylingConnection = {
      id,
      sourceInstanceId: resolved.sourceInstanceId,
      targetInstanceId: resolved.targetInstanceId,
      relation: resolved.relation,
      modifiers: resolved.modifiers.length > 0 ? resolved.modifiers : undefined,
    };
    setConnections(prev => [...prev, nextConn]);
    return id;
  };

  const handleUpdateConnection = (
    id: string,
    patch: Partial<Pick<StylingConnection, 'relation' | 'modifiers' | 'note'>>
  ) => {
    const target = connections.find(c => c.id === id);
    if (!target) return;
    const nextRel = patch.relation || target.relation;
    if (
      patch.relation &&
      wouldCreateLayerCycle(connections, target.sourceInstanceId, target.targetInstanceId, nextRel, id)
    ) {
      toast('That approach would create a layering cycle — try flipping direction instead.', 'danger');
      return;
    }
    setConnections(prev => prev.map(c => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleFlipConnection = (id: string) => {
    const target = connections.find(c => c.id === id);
    if (!target) return;
    const newSrc = hydratedCanvas.find(e => e.instanceId === target.targetInstanceId);
    const newTgt = hydratedCanvas.find(e => e.instanceId === target.sourceInstanceId);
    if (!newSrc || !newTgt) return;

    const validForFlipped = getValidRelationsForPair(newSrc.item, newTgt.item);
    const nextRel = validForFlipped.includes(target.relation) ? target.relation : validForFlipped[0] || 'paired-with';
    if (wouldCreateLayerCycle(connections, newSrc.instanceId, newTgt.instanceId, nextRel, id)) {
      toast('Flipping this link would create a circular layering loop.', 'danger');
      return;
    }
    setConnections(prev =>
      prev.map(c =>
        c.id === id
          ? { ...c, sourceInstanceId: newSrc.instanceId, targetInstanceId: newTgt.instanceId, relation: nextRel }
          : c
      )
    );
  };

  const handleDeleteConnection = (id: string) => {
    setConnections(prev => prev.filter(c => c.id !== id));
  };

  const handleAutoWire = () => {
    if (hydratedCanvas.length < 2) return;
    const autoConns = autoWireOutfit(hydratedCanvas);
    const layout = computeChainLayout(hydratedCanvas, autoConns);
    setConnections(autoConns);
    setCanvasItems(prev => prev.map(c => (layout[c.instanceId] ? { ...c, ...layout[c.instanceId] } : c)));
    toast(`Chained ${autoConns.length} configurable styling link(s) — click any pill to customize!`, 'accent');
  };

  const handleLoadPreset = (presetId: string) => {
    const preset = rankedPresets.find(p => p.id === presetId);
    if (!preset || !currentUser || !data) return;
    setOccasion(preset.occasion);
    setActivePresetId(preset.id);
    const catCounts: Record<string, number> = {};
    const next: CanvasEntry[] = preset.items.map((it, idx) => {
      const n = catCounts[it.category] || 0;
      catCounts[it.category] = n + 1;
      const pos = getZonePos(it.category, n);
      const sz = findBestFittingSize(it, currentUser.profile, data.rules).bestSize || it.sizeLabel;
      return { instanceId: `PR-${preset.id}-${idx}`, itemId: it.id, x: pos.x, y: pos.y, z: 10 + idx, selectedSize: sz };
    });
    const hydratedNext = next
      .map(e => {
        const item = itemMap.get(e.itemId);
        return item ? { ...e, item } : null;
      })
      .filter((x): x is CanvasEntry & { item: ClothingItem } => Boolean(x));
    const nextConns =
      preset.connections && preset.connections.length > 0
        ? hydrateSerializedConnections(next, preset.connections)
        : autoWireOutfit(hydratedNext);
    const layout = computeChainLayout(hydratedNext, nextConns);
    setCanvasItems(next.map(c => (layout[c.instanceId] ? { ...c, ...layout[c.instanceId] } : c)));
    setConnections(nextConns);
    toast(`Loaded preset "${preset.name}" with ${nextConns.length} styling link(s)!`, 'accent');
  };

  const handleToggleLikePreset = async (presetId: string) => {
    if (!currentUser) return;
    const res = await fetch('/api/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: currentUser.id, presetId }),
    });
    if (res.ok) {
      const r = await res.json();
      await refresh();
      toast(r.liked ? 'Liked! Recommendation engine updated your taste vector.' : 'Removed like from preset.', 'success');
    }
  };

  const handleLoadDemoFit = (mode: 'low' | 'high') => {
    setActivePresetId(null);
    if (mode === 'low') {
      setOccasion('formal');
      setCanvasItems([
        { instanceId: 'low-2', itemId: 'TG-211', x: 96, y: 74, z: 11, selectedSize: 'S' },
        { instanceId: 'low-1', itemId: 'TG-003', x: 374, y: 74, z: 12, selectedSize: 'L' },
        { instanceId: 'low-3', itemId: 'TG-207', x: 374, y: 342, z: 13, selectedSize: 'L' },
      ]);
      setConnections([
        { id: 'sc-low-1', sourceInstanceId: 'low-2', targetInstanceId: 'low-1', relation: 'on-top-of' },
        { id: 'sc-low-2', sourceInstanceId: 'low-1', targetInstanceId: 'low-3', relation: 'untucked-over' },
      ]);
      toast('Loaded <50 stress-test fit — inspect NOT IT diagnosis & layering conflicts!', 'danger');
    } else {
      setOccasion('work');
      setCanvasItems([
        { instanceId: 'hi-5', itemId: 'TG-008', x: 46, y: 74, z: 15, selectedSize: 'One Size' },
        { instanceId: 'hi-2', itemId: 'TG-006', x: 310, y: 74, z: 12, selectedSize: 'M' },
        { instanceId: 'hi-1', itemId: 'TG-002', x: 588, y: 74, z: 11, selectedSize: 'S' },
        { instanceId: 'hi-3', itemId: 'TG-004', x: 588, y: 342, z: 13, selectedSize: 'S' },
        { instanceId: 'hi-4', itemId: 'TG-007', x: 866, y: 342, z: 14, selectedSize: 'EU 38' },
      ]);
      setConnections([
        { id: 'sc-hi-1', sourceInstanceId: 'hi-2', targetInstanceId: 'hi-1', relation: 'worn-open-over' },
        { id: 'sc-hi-2', sourceInstanceId: 'hi-1', targetInstanceId: 'hi-3', relation: 'tucked-into' },
        { id: 'sc-hi-3', sourceInstanceId: 'hi-3', targetInstanceId: 'hi-4', relation: 'tucked-into-boots' },
        { id: 'sc-hi-4', sourceInstanceId: 'hi-5', targetInstanceId: 'hi-1', relation: 'paired-with', modifiers: ['color-echo'] },
      ]);
      toast('Loaded >90 Editorial Fit — Community Publishing unlocked!', 'success');
    }
  };

  const handleOpenCheckout = async (itemIds: string[], singleSize?: string) => {
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'click', itemIds }),
    });
    const out = res.ok ? await res.json() : { affiliateToken: 'AFF-DEMO' };
    await refresh();
    setCheckoutModal({ itemIds, singleSize, token: out.affiliateToken });
  };

  const handleCompleteCheckout = async () => {
    if (!checkoutModal || !currentUser) return;
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'purchase',
        userId: currentUser.id,
        itemIds: checkoutModal.itemIds,
        size: checkoutModal.singleSize,
      }),
    });
    if (res.ok) {
      const result = await res.json();
      const mapPurchased = new Map<string, { id: string; size: string }>();
      (result.wardrobeCopies || []).forEach((entry: { originalId: string; copy: ClothingItem }) => {
        mapPurchased.set(entry.originalId, { id: entry.copy.id, size: entry.copy.sizeLabel });
      });
      setCanvasItems(prev =>
        prev.map(cv => {
          const hit = mapPurchased.get(cv.itemId);
          return hit ? { ...cv, itemId: hit.id, selectedSize: hit.size } : cv;
        })
      );
      setCheckoutModal(null);
      await refresh();
      toast(`Purchase complete! ${result.purchasedCount} item(s) auto-added to My Closet.`, 'success');
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !pubTitle.trim()) return;
    const res = await fetch('/api/community', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: currentUser.id,
        title: pubTitle,
        caption: pubCaption,
        occasion,
        score: evalResult.score,
        itemIds: hydratedCanvas.map(e => e.item.id),
        connections: serializeConnections(canvasItems, connections),
      }),
    });
    if (res.ok) {
      setPublishOpen(false);
      setPubTitle('');
      setPubCaption('');
      await refresh();
      setUserTab('community');
      toast('Published to Community Lookbook! Earned +50 G-Tokens.', 'success');
    }
  };

  const handleRemixPost = async (postId: string) => {
    if (!data) return;
    const post = data.communityPosts.find(p => p.id === postId);
    if (!post) return;
    await fetch('/api/community', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, action: 'remix' }),
    });
    setOccasion(post.occasion || 'work');
    setActivePresetId(null);
    const catCounts: Record<string, number> = {};
    const nextEntries = post.itemIds
      .map((id, idx) => {
        const it = itemMap.get(id);
        if (!it) return null;
        const n = catCounts[it.category] || 0;
        catCounts[it.category] = n + 1;
        const pos = getZonePos(it.category, n);
        return { instanceId: `RMX-${idx}-${Date.now()}`, itemId: it.id, x: pos.x, y: pos.y, z: 10 + idx, selectedSize: it.sizeLabel };
      })
      .filter((x): x is CanvasEntry => Boolean(x));
    const hydratedRmx = nextEntries
      .map(e => {
        const item = itemMap.get(e.itemId);
        return item ? { ...e, item } : null;
      })
      .filter((x): x is CanvasEntry & { item: ClothingItem } => Boolean(x));
    const nextConns =
      post.connections && post.connections.length > 0
        ? hydrateSerializedConnections(nextEntries, post.connections)
        : autoWireOutfit(hydratedRmx);
    const layout = computeChainLayout(hydratedRmx, nextConns);
    setCanvasItems(nextEntries.map(c => (layout[c.instanceId] ? { ...c, ...layout[c.instanceId] } : c)));
    setConnections(nextConns);
    setRole('user');
    setUserTab('canvas');
    await refresh();
    toast(`Remixed "${post.title}" onto your 3D Mannequin & Canvas!`, 'accent');
  };

  if (!data || !currentUser) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-chalk">
        <div className="text-center space-y-2">
          <div className="font-display font-extrabold text-3xl tracking-tight">THE GREATEST</div>
          <div className="font-mono text-xs uppercase tracking-widest text-neutral-500 animate-pulse">
            Booting SQLite Engine &amp; Clothe AI...
          </div>
        </div>
      </div>
    );
  }

  const fotmPost = data.communityPosts.find(p => p.id === data.fitOfTheMonth.postId) || data.communityPosts[0];
  const fotmItems = fotmPost ? fotmPost.itemIds.map(id => itemMap.get(id)).filter((x): x is ClothingItem => Boolean(x)) : [];

  return (
    <div className="min-h-screen flex flex-col bg-chalk text-obsidian">
      {/* GLOBAL HEADER WHEN LOGGED IN */}
      {role && (
        <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-obsidian/15">
          <div className="max-w-[1920px] mx-auto px-3 lg:px-4 h-14 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button type="button" onClick={() => role === 'user' && setUserTab('canvas')} className="flex items-baseline gap-2">
                <span className="font-display font-extrabold text-xl sm:text-2xl tracking-tight hover:text-vermilion transition-colors">THE GREATEST</span>
              </button>
              {role !== 'user' && (
                <span className="text-[10px] font-mono uppercase px-2.5 py-1 border border-obsidian/20 bg-alabaster hidden sm:inline-block">
                  {role === 'store' ? 'PARTNER STORE' : 'ADMIN • ARCHITECT'}
                </span>
              )}
            </div>

            {role === 'user' && (
              <nav className="hidden md:flex items-center gap-1">
                {(
                  [
                    ['canvas', 'Canvas'],
                    ['wardrobe', 'My Closet'],
                    ['mirror', 'Mirror Check'],
                    ['community', 'Community'],
                    ['profile', 'Profile & Sizing'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setUserTab(k)}
                    className={`px-3 py-1.5 text-xs font-mono uppercase tracking-wider transition-colors ${
                      userTab === k ? 'bg-obsidian text-white font-semibold' : 'hover:bg-alabaster'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </nav>
            )}

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`hidden lg:inline-flex items-center gap-1.5 font-mono text-[10px] px-2.5 py-1 border ${
                  data.mlStatus.online ? 'border-jade/40 bg-jade/10 text-jade' : 'border-hairline bg-alabaster text-neutral-600'
                }`}
                title={data.mlStatus.engine}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${data.mlStatus.online ? 'bg-jade' : 'bg-amberpop'}`} />
                {data.mlStatus.online ? 'FASTAPI ML LIVE' : 'LOCAL ML MODE'}
              </span>
              {role === 'user' && (
                <button type="button" onClick={() => setUserTab('community')} className="font-mono text-xs px-2.5 py-1 bg-obsidian text-white hover:bg-vermilion">
                  ⚡ {currentUser.tokens}
                </button>
              )}
              <button
                type="button"
                onClick={() => setRole(null)}
                className="text-xs font-mono uppercase px-3 py-1.5 border border-obsidian hover:bg-obsidian hover:text-white transition-colors"
              >
                Switch Role
              </button>
            </div>
          </div>

          {role === 'user' && (
            <nav className="md:hidden flex items-center gap-1 px-3 py-2 border-t border-hairline overflow-x-auto bg-white">
              {(
                [
                  ['canvas', 'Canvas'],
                  ['wardrobe', 'Closet'],
                  ['mirror', 'Mirror'],
                  ['community', 'Community'],
                  ['profile', 'Sizing'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setUserTab(k)}
                  className={`px-3 py-1.5 text-[11px] font-mono uppercase whitespace-nowrap ${
                    userTab === k ? 'bg-obsidian text-white font-semibold' : 'bg-alabaster/60'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </nav>
          )}
        </header>
      )}

      {/* LOGIN SPLASH (3 DEMO ROLES + FIT OF THE MONTH) */}
      {!role && (
        <div className="min-h-screen flex flex-col">
          <div className="border-b border-obsidian bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-baseline gap-3">
                <span className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight">THE GREATEST</span>
                <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500 hidden sm:inline">
                  NEXT.JS + THREE.JS 3D + SQLITE + FASTAPI CLOTHE AI
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className={`font-mono text-[10px] uppercase px-2.5 py-1 border ${data.mlStatus.online ? 'border-jade text-jade bg-jade/10' : 'border-hairline text-neutral-600'}`}>
                  {data.mlStatus.online ? '● Python Clothe AI Online' : '○ Local Fallback Active'}
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch('/api/bootstrap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reset' }) });
                    await refresh();
                    toast('SQLite database re-seeded cleanly.', 'success');
                  }}
                  className="font-mono text-[11px] uppercase px-3 py-1.5 border border-obsidian/30 hover:bg-obsidian hover:text-white transition-colors"
                >
                  Reset SQLite Seed
                </button>
              </div>
            </div>
          </div>

          <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 lg:py-12 flex-1 flex flex-col justify-center gap-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between gap-6">
                <div>
                  <div className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.22em] px-3 py-1 bg-obsidian text-white mb-4">
                    <span className="w-2 h-2 rounded-full bg-vermilion" />
                    3D MANNEQUIN • VTON • GENAI INSIGHTS • PRESETS
                  </div>
                  <h1 className="font-editorial text-5xl sm:text-6xl lg:text-7xl font-bold leading-[0.95] tracking-tight">
                    Build the <span className="italic text-vermilion">Greatest</span> Fit.
                  </h1>
                  <p className="mt-4 text-neutral-600 text-base sm:text-lg max-w-xl leading-relaxed">
                    Full-stack Next.js + SQLite + Three.js + Python FastAPI fashion platform. Style your personal Digital Wardrobe alongside Official Brands (UNIQLO, Atelier Noir, Maison Vermilion) and Pre-Loved archives.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setRole('user');
                      toast(`Signed in as ${currentUser.name} (Client & Peer Seller).`, 'accent');
                    }}
                    className="group text-left bg-white border-2 border-obsidian p-5 hover:bg-obsidian hover:text-white transition-all flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 bg-vermilion text-white font-bold">ROLE 01</span>
                      <h2 className="font-display font-bold text-xl mt-3">USER</h2>
                      <p className="font-mono text-[11px] opacity-65">Client &amp; Peer Seller</p>
                      <p className="text-xs opacity-80 mt-2.5 leading-relaxed">
                        3D Mannequin, 2D Flatlay, VTON Try-On, Insights AI, Presets Engine, Closet Cutout &amp; Mirror Check.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-current/15 font-mono text-[11px] flex justify-between">
                      <span>{currentUser.name}</span>
                      <span>⚡ {currentUser.tokens}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRole('store');
                      toast('Signed in to Official Partner Dashboard.', 'accent');
                    }}
                    className="group text-left bg-white border-2 border-obsidian p-5 hover:bg-obsidian hover:text-white transition-all flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 bg-obsidian text-white group-hover:bg-white group-hover:text-obsidian font-bold">ROLE 02</span>
                      <h2 className="font-display font-bold text-xl mt-3">STORE</h2>
                      <p className="font-mono text-[11px] opacity-65">Official Partner</p>
                      <p className="text-xs opacity-80 mt-2.5 leading-relaxed">
                        Inventory &amp; cm size charts, AI Stylist Boost priority, live clicks/sales &amp; return-rate spike alerts.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-current/15 font-mono text-[11px] flex justify-between">
                      <span>{data.stores.length} Partner Stores</span>
                      <span className="text-vermilion font-bold">
                        {data.items.filter(i => i.source === 'brand' && i.predictedReturnRate >= 20).length} Alerts
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRole('admin');
                      toast('Signed in as Platform Architect.', 'accent');
                    }}
                    className="group text-left bg-white border-2 border-obsidian p-5 hover:bg-obsidian hover:text-white transition-all flex flex-col justify-between"
                  >
                    <div>
                      <span className="font-mono text-[10px] uppercase px-2 py-0.5 bg-alabaster text-obsidian font-bold">ROLE 03</span>
                      <h2 className="font-display font-bold text-xl mt-3">ADMIN</h2>
                      <p className="font-mono text-[11px] opacity-65">Platform Architect</p>
                      <p className="text-xs opacity-80 mt-2.5 leading-relaxed">
                        Live SQLite JSON Rules Engine, Fit of the Month curator, disputes, social mod &amp; market gaps.
                      </p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-current/15 font-mono text-[11px] flex justify-between">
                      <span>SQLite Rules</span>
                      <span>{data.disputes.filter(d => d.status === 'Open').length} Disputes</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Fit of the Month Hero */}
              <div className="lg:col-span-5 bg-obsidian text-white p-6 sm:p-8 flex flex-col justify-between border-2 border-obsidian">
                <div className="flex justify-between border-b border-white/15 pb-3">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-vermilion font-bold">FIT OF THE MONTH</div>
                    <div className="font-mono text-[11px] text-white/60 mt-0.5">{data.fitOfTheMonth.monthLabel}</div>
                  </div>
                  {fotmPost && <div className="font-display font-extrabold text-3xl text-vermilion">{fotmPost.score}</div>}
                </div>
                <div className="my-5 grid grid-cols-3 gap-2.5 bg-white/5 border border-white/10 p-4">
                  {fotmItems.slice(0, 6).map(it => (
                    <div key={it.id} className="bg-white p-2 flex flex-col items-center">
                      <img src={it.image} alt={it.name} className="w-16 h-16 object-contain" />
                      <span className="text-[9px] font-mono text-obsidian truncate w-full text-center mt-1">{it.brand}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <h3 className="font-editorial text-3xl font-bold">{data.fitOfTheMonth.headline}</h3>
                  <p className="text-xs sm:text-sm text-white/75 mt-2 leading-relaxed">{data.fitOfTheMonth.editorNote}</p>
                  {fotmPost && (
                    <div className="mt-5 pt-4 border-t border-white/15 flex items-center justify-between">
                      <span className="font-mono text-xs text-white/65">by {fotmPost.authorHandle}</span>
                      <button
                        type="button"
                        onClick={() => handleRemixPost(fotmPost.id)}
                        className="font-mono text-xs uppercase px-4 py-2 bg-vermilion hover:bg-vermilion-dark text-white font-bold"
                      >
                        Try in 3D &rarr;
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MAIN AUTHENTICATED VIEWS */}
      {role === 'user' && (
        <main className="flex-1">
          {userTab === 'canvas' && (
            <CanvasStudio
              user={currentUser}
              items={data.items}
              rules={data.rules}
              occasion={occasion}
              canvasEntries={hydratedCanvas}
              connections={connections}
              evalResult={evalResult}
              upgrades={upgrades}
              presets={rankedPresets}
              activePresetId={activePresetId}
              insights={insights}
              insightsLoading={insightsLoading}
              mlStatus={data.mlStatus}
              onSetOccasion={setOccasion}
              onAddItem={handleAddItem}
              onRemoveItem={id => {
                setCanvasItems(prev => prev.filter(c => c.instanceId !== id));
                setConnections(prev => prev.filter(conn => conn.sourceInstanceId !== id && conn.targetInstanceId !== id));
              }}
              onMoveItem={(id, x, y, z) => setCanvasItems(prev => prev.map(c => (c.instanceId === id ? { ...c, x, y, z } : c)))}
              onChangeSize={(id, sz) => {
                setCanvasItems(prev => prev.map(c => (c.instanceId === id ? { ...c, selectedSize: sz } : c)));
                toast(`Updated size to ${sz} — physical fit & layering recalculated.`, 'dark');
              }}
              onAddConnection={handleAddConnection}
              onUpdateConnection={handleUpdateConnection}
              onFlipConnection={handleFlipConnection}
              onDeleteConnection={handleDeleteConnection}
              onClearConnections={() => setConnections([])}
              onAutoWire={handleAutoWire}
              onAutoArrange={() => {
                const layout = computeChainLayout(hydratedCanvas, connections);
                setCanvasItems(prev => prev.map(c => (layout[c.instanceId] ? { ...c, ...layout[c.instanceId] } : c)));
              }}
              onClearCanvas={() => {
                setCanvasItems([]);
                setConnections([]);
                setActivePresetId(null);
              }}
              onLoadDemoFit={handleLoadDemoFit}
              onApplyUpgrade={(newId, replaceId, bestSize) => {
                if (replaceId) {
                  setCanvasItems(prev => prev.map(c => (c.instanceId === replaceId ? { ...c, itemId: newId, selectedSize: bestSize } : c)));
                } else {
                  handleAddItem(newId, undefined, bestSize);
                }
                toast('Applied stylist upgrade — G-Score & 3D Mannequin updated!', 'success');
              }}
              onOpenCheckout={handleOpenCheckout}
              onOpenPublish={() => setPublishOpen(true)}
              onAskInsights={askInsights}
              onLoadPreset={handleLoadPreset}
              onToggleLikePreset={handleToggleLikePreset}
              onGoProfile={() => setUserTab('profile')}
              onGoWardrobe={() => setUserTab('wardrobe')}
            />
          )}

          {userTab === 'wardrobe' && (
            <WardrobeView
              user={currentUser}
              items={data.items}
              onStyleItem={id => {
                handleAddItem(id);
                setUserTab('canvas');
              }}
              onRefresh={refresh}
              onToast={toast}
            />
          )}

          {userTab === 'mirror' && (
            <MirrorCheckView
              user={currentUser}
              history={data.mirrorHistory}
              onRefresh={refresh}
              onGoProfile={() => setUserTab('profile')}
              onToast={toast}
            />
          )}

          {userTab === 'community' && (
            <CommunityView
              user={currentUser}
              items={data.items}
              posts={data.communityPosts}
              fitOfTheMonth={data.fitOfTheMonth}
              onLikePost={async postId => {
                await fetch('/api/community', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId, action: 'like' }) });
                await refresh();
              }}
              onRemixPost={handleRemixPost}
              onReportPost={async postId => {
                await fetch('/api/community', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId, action: 'report' }) });
                await refresh();
                toast('Post flagged for Admin moderation.', 'dark');
              }}
              onGoCanvas={() => setUserTab('canvas')}
            />
          )}

          {userTab === 'profile' && (
            <ProfileView
              user={currentUser}
              onSaveProfile={async (profile: UserProfile) => {
                await fetch('/api/profile', {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userId: currentUser.id, profile }),
                });
                await refresh();
                toast('Measurements saved to SQLite — 3D Mannequin & G-Score recalibrated!', 'success');
              }}
              onDeleteData={async () => {
                await fetch(`/api/profile?userId=${encodeURIComponent(currentUser.id)}`, { method: 'DELETE' });
                setCanvasItems([]);
                setConnections([]);
                await refresh();
                toast('All personal measurements, wardrobe uploads & selfies permanently deleted.', 'danger');
              }}
            />
          )}
        </main>
      )}

      {role === 'store' && (
        <main className="flex-1">
          <StoreDashboard
            stores={data.stores}
            activeStoreId={activeStoreId}
            items={data.items}
            onSwitchStore={setActiveStoreId}
            onRefresh={refresh}
            onToast={toast}
          />
        </main>
      )}

      {role === 'admin' && (
        <main className="flex-1">
          <AdminConsole
            activeTab={adminTab}
            onSetTab={setAdminTab}
            rules={data.rules}
            users={data.users}
            stores={data.stores}
            items={data.items}
            posts={data.communityPosts}
            fitOfTheMonth={data.fitOfTheMonth}
            disputes={data.disputes}
            marketGaps={data.marketGaps}
            invitedPartners={data.invitedPartners}
            canvasEntries={hydratedCanvas}
            occasion={occasion}
            onRefresh={refresh}
            onToast={toast}
          />
        </main>
      )}

      {/* CHECKOUT ROUTING MODAL */}
      {checkoutModal && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] uppercase text-vermilion font-bold">AFFILIATE TRACKED • {checkoutModal.token}</div>
                <h2 className="font-editorial text-3xl font-bold">Checkout Routing</h2>
              </div>
              <button type="button" onClick={() => setCheckoutModal(null)} className="text-2xl">&times;</button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {checkoutModal.itemIds.map(id => {
                const it = itemMap.get(id);
                if (!it) return null;
                return (
                  <div key={id} className="flex items-center justify-between gap-3 p-2.5 bg-chalk border border-hairline">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img src={it.image} alt="" className="w-12 h-12 bg-white p-1 object-contain" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{it.name}</div>
                        <div className="font-mono text-[10px] text-neutral-500">{it.brand} • {checkoutModal.singleSize || it.sizeLabel}</div>
                      </div>
                    </div>
                    <div className="font-mono font-bold text-sm">${it.price}</div>
                  </div>
                );
              })}
            </div>
            <div className="p-3 bg-obsidian/5 border border-obsidian/15 font-mono text-[11px] space-y-1">
              <div>✓ Affiliate click recorded in Partner Store SQLite analytics</div>
              <div>✓ Purchased piece(s) auto-import into your Digital Wardrobe</div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCheckoutModal(null)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
              <button type="button" onClick={handleCompleteCheckout} className="font-mono text-xs uppercase px-5 py-2 bg-vermilion text-white font-bold">
                Complete Simulated Purchase
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PUBLISH TO COMMUNITY MODAL */}
      {publishOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian max-w-lg w-full p-6 space-y-4">
            <div className="flex justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] uppercase text-jade font-bold">EARN +50 G-TOKENS</div>
                <h2 className="font-editorial text-3xl font-bold">Publish Fit ({evalResult.score}/100)</h2>
              </div>
              <button type="button" onClick={() => setPublishOpen(false)} className="text-2xl">&times;</button>
            </div>
            <form onSubmit={handlePublish} className="space-y-4">
              <div>
                <label className="block font-mono text-[10px] uppercase mb-1">Editorial Title *</label>
                <input required value={pubTitle} onChange={e => setPubTitle(e.target.value)} placeholder="e.g. Monochrome Tokyo Atelier" className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase mb-1">Stylist Caption *</label>
                <textarea required rows={3} value={pubCaption} onChange={e => setPubCaption(e.target.value)} placeholder="Share fit, fabric & layering notes..." className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setPublishOpen(false)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
                <button type="submit" className="font-mono text-xs uppercase px-5 py-2 bg-vermilion text-white font-bold">Publish (+50 Tokens)</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TOAST STACK */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 text-xs sm:text-sm shadow-xl border flex items-start justify-between gap-2 ${
              t.tone === 'success'
                ? 'bg-obsidian text-white border-l-4 border-l-jade'
                : t.tone === 'accent'
                  ? 'bg-obsidian text-white border-l-4 border-l-vermilion'
                  : t.tone === 'danger'
                    ? 'bg-crimson text-white border-crimson'
                    : 'bg-obsidian text-white border-obsidian'
            }`}
          >
            <span>{t.msg}</span>
            <button type="button" onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))} className="opacity-70 hover:opacity-100">&times;</button>
          </div>
        ))}
      </div>
    </div>
  );
}
