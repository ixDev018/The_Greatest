'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Layers, Sparkles, SlidersHorizontal, Wand2, Upload, ZoomIn, ZoomOut, Maximize2, Minimize2, Scan } from 'lucide-react';
import Mannequin3D from './Mannequin3D';
import InsightsPanel from './InsightsPanel';
import PresetsShelf from './PresetsShelf';
import { COLOR_PALETTE } from '@/lib/svg-studio';
import type {
  CanvasEntry,
  ClothingItem,
  FashionRules,
  InsightsResponse,
  OutfitEvaluation,
  RankedPreset,
  UpgradeSuggestions,
  UserAccount,
  VtonResponse,
} from '@/lib/types';

interface CanvasStudioProps {
  user: UserAccount;
  items: ClothingItem[];
  rules: FashionRules;
  occasion: string;
  canvasEntries: Array<CanvasEntry & { item: ClothingItem }>;
  evalResult: OutfitEvaluation;
  upgrades: UpgradeSuggestions | null;
  presets: RankedPreset[];
  activePresetId: string | null;
  insights: InsightsResponse | null;
  insightsLoading: boolean;
  mlStatus: { online: boolean; url: string; engine: string };
  onSetOccasion: (occ: string) => void;
  onAddItem: (itemId: string, coords?: { x: number; y: number }, preferredSize?: string) => void;
  onRemoveItem: (instanceId: string) => void;
  onMoveItem: (instanceId: string, x: number, y: number, z: number) => void;
  onChangeSize: (instanceId: string, newSize: string) => void;
  onAutoArrange: () => void;
  onClearCanvas: () => void;
  onLoadDemoFit: (mode: 'low' | 'high') => void;
  onApplyUpgrade: (newItemId: string, replaceInstanceId: string | null, bestSize: string) => void;
  onOpenCheckout: (itemIds: string[], singleSize?: string) => void;
  onOpenPublish: () => void;
  onAskInsights: (prompt: string) => void;
  onLoadPreset: (presetId: string) => void;
  onToggleLikePreset: (presetId: string) => void;
  onGoProfile: () => void;
  onGoWardrobe: () => void;
}

const RAIL_CATEGORIES: Array<{ id: string; label: string; icon: React.ReactNode }> = [
  {
    id: 'all',
    label: 'All',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7">
        <rect x="3.5" y="3.5" width="7" height="7" />
        <rect x="13.5" y="3.5" width="7" height="7" />
        <rect x="3.5" y="13.5" width="7" height="7" />
        <rect x="13.5" y="13.5" width="7" height="7" />
      </svg>
    ),
  },
  {
    id: 'tops',
    label: 'Tops',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M8 4 L10 6 Q12 7.5 14 6 L16 4 L21 7 L19 11 L16.5 9.8 L16.5 20 L7.5 20 L7.5 9.8 L5 11 L3 7 Z" />
      </svg>
    ),
  },
  {
    id: 'outerwear',
    label: 'Outer',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M8 3.5 L12 8.5 L16 3.5 L20.5 6.5 L19 14 L16.8 13 L17 20.5 L7 20.5 L7.2 13 L5 14 L3.5 6.5 Z" />
        <line x1="12" y1="8.5" x2="12" y2="20.5" />
      </svg>
    ),
  },
  {
    id: 'bottoms',
    label: 'Bottoms',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M7 3.5 L17 3.5 L18.5 20.5 L13.5 20.5 L12 10.5 L10.5 20.5 L5.5 20.5 Z" />
      </svg>
    ),
  },
  {
    id: 'shoes',
    label: 'Shoes',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M7 5 L12.5 5 L13 13 L19.5 15.2 C20.8 15.7 21 17.6 19.6 18.5 L6.5 18.5 Z" />
      </svg>
    ),
  },
  {
    id: 'accessories',
    label: 'Acc.',
    icon: (
      <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <rect x="2.5" y="9" width="7.5" height="5.5" rx="1.5" />
        <rect x="14" y="9" width="7.5" height="5.5" rx="1.5" />
        <path d="M10 11.2 Q12 9.8 14 11.2" />
      </svg>
    ),
  },
];

export default function CanvasStudio({
  user,
  items,
  rules,
  occasion,
  canvasEntries,
  evalResult,
  upgrades,
  presets,
  activePresetId,
  insights,
  insightsLoading,
  mlStatus,
  onSetOccasion,
  onAddItem,
  onRemoveItem,
  onMoveItem,
  onChangeSize,
  onAutoArrange,
  onClearCanvas,
  onLoadDemoFit,
  onApplyUpgrade,
  onOpenCheckout,
  onOpenPublish,
  onAskInsights,
  onLoadPreset,
  onToggleLikePreset,
  onGoProfile,
  onGoWardrobe,
}: CanvasStudioProps) {
  const [viewMode, setViewMode] = useState<'3d' | '2d' | 'vton'>('3d');
  const [sidebarMode, setSidebarMode] = useState<'wardrobe' | 'marketplace'>('wardrobe');
  const [marketSub, setMarketSub] = useState<'all' | 'brand' | 'preloved'>('all');
  const [catFilter, setCatFilter] = useState('all');
  const [colorFilter, setColorFilter] = useState('all');
  const [vibeFilter, setVibeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [mobileCatalogOpen, setMobileCatalogOpen] = useState(false);

  // Drag-and-drop & Flexible 2D Artboard (Zoom / Pan / Expand) state
  const ARTBOARD_W = 1400;
  const ARTBOARD_H = 960;
  const CARD_W = 152;
  const CARD_H = 186;

  const [dropActive, setDropActive] = useState(false);
  const [zoom2d, setZoom2d] = useState(0.85);
  const [pan2d, setPan2d] = useState({ x: 16, y: 20 });
  const [panning2d, setPanning2d] = useState(false);
  const [expanded2d, setExpanded2d] = useState(false);
  const draggedItemIdRef = useRef<string | null>(null);
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);

  const fitAll2d = useCallback(() => {
    const box = canvasBoxRef.current;
    if (!box || canvasEntries.length === 0) {
      setZoom2d(0.88);
      setPan2d({ x: 16, y: 24 });
      return;
    }
    const vw = box.clientWidth || 520;
    const vh = box.clientHeight || 520;
    const padX = 44;
    const padTop = 58;
    const padBot = 46;

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    canvasEntries.forEach(e => {
      minX = Math.min(minX, e.x);
      minY = Math.min(minY, e.y);
      maxX = Math.max(maxX, e.x + CARD_W);
      maxY = Math.max(maxY, e.y + CARD_H);
    });
    const contentW = Math.max(CARD_W, maxX - minX);
    const contentH = Math.max(CARD_H, maxY - minY);
    const availW = Math.max(180, vw - padX * 2);
    const availH = Math.max(180, vh - padTop - padBot);
    const nextZoom = Math.max(0.42, Math.min(1.1, Math.min(availW / contentW, availH / contentH)));
    const nextPanX = Math.round((vw - contentW * nextZoom) / 2 - minX * nextZoom);
    const nextPanY = Math.round(padTop + (availH - contentH * nextZoom) / 2 - minY * nextZoom);

    setZoom2d(Number(nextZoom.toFixed(2)));
    setPan2d({ x: nextPanX, y: nextPanY });
  }, [canvasEntries]);

  const fitAllRef = useRef(fitAll2d);
  fitAllRef.current = fitAll2d;

  // Auto-frame when switching into 2D Flatlay, toggling Fullscreen Expand, or adding/removing pieces
  // (intentionally does NOT fire when simply repositioning an existing card!)
  useEffect(() => {
    if (viewMode === '2d') {
      const id = requestAnimationFrame(() => fitAllRef.current());
      return () => cancelAnimationFrame(id);
    }
  }, [viewMode, expanded2d, canvasEntries.length]);

  // Non-passive wheel listener so mouse-wheel zoom never scrolls the page underneath
  const zoomStateRef = useRef({ zoom: zoom2d, pan: pan2d });
  zoomStateRef.current = { zoom: zoom2d, pan: pan2d };

  useEffect(() => {
    if (viewMode !== '2d') return;
    const box = canvasBoxRef.current;
    if (!box) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const { zoom, pan } = zoomStateRef.current;
      const factor = e.deltaY < 0 ? 1.09 : 0.91;
      const nextZoom = Math.max(0.4, Math.min(1.5, Number((zoom * factor).toFixed(3))));
      const scaleRatio = nextZoom / zoom;
      setPan2d({
        x: Math.round(pointerX - (pointerX - pan.x) * scaleRatio),
        y: Math.round(pointerY - (pointerY - pan.y) * scaleRatio),
      });
      setZoom2d(nextZoom);
    };

    box.addEventListener('wheel', onWheel, { passive: false });
    return () => box.removeEventListener('wheel', onWheel);
  }, [viewMode, expanded2d]);

  useEffect(() => {
    if (!expanded2d) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded2d(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded2d]);

  // VTON Try-On state
  const [vtonPersonImg, setVtonPersonImg] = useState<string | null>(null);
  const [vtonLoading, setVtonLoading] = useState(false);
  const [vtonResult, setVtonResult] = useState<VtonResponse | null>(null);

  const availableColors = useMemo(() => [...new Set(items.map(i => i.color))].sort(), [items]);

  const sidebarItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(item => {
      if (sidebarMode === 'wardrobe') {
        if (!(item.source === 'wardrobe' && item.ownerId === user.id)) return false;
      } else {
        if (item.source === 'wardrobe') return false;
        if (marketSub === 'brand' && item.source !== 'brand') return false;
        if (marketSub === 'preloved' && item.source !== 'preloved') return false;
        if (item.stock <= 0) return false;
      }
      if (catFilter !== 'all' && item.category !== catFilter) return false;
      if (colorFilter !== 'all' && item.color !== colorFilter) return false;
      if (vibeFilter !== 'all' && item.vibe !== vibeFilter) return false;
      if (q) {
        const hay = `${item.name} ${item.brand} ${item.color} ${item.vibe} ${item.category} ${item.id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, sidebarMode, marketSub, catFilter, colorFilter, vibeFilter, search, user.id]);

  const marketplaceEntries = canvasEntries.filter(e => e.item.source !== 'wardrobe');
  const marketplaceTotal = marketplaceEntries.reduce((s, e) => s + (Number(e.item.price) || 0), 0);

  // Animated circular gauge math
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = evalResult.empty ? circumference : circumference * (1 - evalResult.score / 100);
  const gaugeColor = evalResult.empty
    ? '#D4D2CA'
    : evalResult.isNotIt
      ? '#E11D48'
      : evalResult.canPublish
        ? '#059669'
        : '#D97706';

  // HTML5 Drop handler works in BOTH 3D Mannequin & Zoomable 2D Flatlay!
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropActive(false);
    const id = e.dataTransfer.getData('text/plain') || draggedItemIdRef.current;
    if (!id) return;

    if (viewMode === '2d' && canvasBoxRef.current) {
      const rect = canvasBoxRef.current.getBoundingClientRect();
      const worldX = (e.clientX - rect.left - pan2d.x) / zoom2d - CARD_W / 2;
      const worldY = (e.clientY - rect.top - pan2d.y) / zoom2d - CARD_H / 2;
      const x = Math.max(16, Math.min(ARTBOARD_W - CARD_W - 16, Math.round(worldX)));
      const y = Math.max(24, Math.min(ARTBOARD_H - CARD_H - 16, Math.round(worldY)));
      onAddItem(id, { x, y });
    } else {
      onAddItem(id);
    }
    draggedItemIdRef.current = null;
  };

  // Drag empty background on 2D artboard to pan smoothly (mouse & touch)
  const handleCanvasPanStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button && e.button !== 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const origPan = { ...pan2d };
    setPanning2d(true);

    const onMove = (ev: PointerEvent) => {
      setPan2d({
        x: Math.round(origPan.x + (ev.clientX - startX)),
        y: Math.round(origPan.y + (ev.clientY - startY)),
      });
    };
    const onUp = () => {
      setPanning2d(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Smooth zoom-aware mouse + touch repositioning across the full 1400x960 artboard
  const handleNodePointerDown = (e: React.PointerEvent<HTMLDivElement>, entry: CanvasEntry) => {
    e.stopPropagation();
    if (e.button && e.button !== 0) return;
    const node = e.currentTarget;
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = entry.x;
    const origY = entry.y;
    const maxZ = canvasEntries.reduce((m, it) => Math.max(m, it.z || 10), 10) + 1;

    node.setPointerCapture?.(e.pointerId);
    let lastX = origX;
    let lastY = origY;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom2d;
      const dy = (ev.clientY - startY) / zoom2d;
      lastX = Math.max(12, Math.min(ARTBOARD_W - CARD_W - 12, Math.round(origX + dx)));
      lastY = Math.max(16, Math.min(ARTBOARD_H - CARD_H - 12, Math.round(origY + dy)));
      node.style.left = `${lastX}px`;
      node.style.top = `${lastY}px`;
      node.style.zIndex = String(maxZ);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      onMoveItem(entry.instanceId, lastX, lastY, maxZ);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleRunVton = async () => {
    if (canvasEntries.length === 0 || vtonLoading) return;
    setVtonLoading(true);
    try {
      const res = await fetch('/api/ai/vton', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: user.id,
          personImage: vtonPersonImg,
          garments: canvasEntries.map(e => ({
            id: e.item.id,
            name: e.item.name,
            category: e.item.category,
            color: e.item.color,
            silhouette: e.item.silhouette,
            image: e.item.image,
          })),
        }),
      });
      if (res.ok) {
        setVtonResult((await res.json()) as VtonResponse);
      }
    } finally {
      setVtonLoading(false);
    }
  };

  const handleVtonPersonFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => setVtonPersonImg(String(ev.target?.result || ''));
    reader.readAsDataURL(file);
  };

  // Category item counts for the Far-Left Vertical Rail badges
  const categoryCounts = useMemo(() => {
    const base = items.filter(item => {
      if (sidebarMode === 'wardrobe') return item.source === 'wardrobe' && item.ownerId === user.id;
      if (item.source === 'wardrobe' || item.stock <= 0) return false;
      if (marketSub === 'brand' && item.source !== 'brand') return false;
      if (marketSub === 'preloved' && item.source !== 'preloved') return false;
      return true;
    });
    const counts: Record<string, number> = { all: base.length };
    base.forEach(it => {
      counts[it.category] = (counts[it.category] || 0) + 1;
    });
    return counts;
  }, [items, sidebarMode, marketSub, user.id]);

  return (
    <div className="max-w-[1920px] mx-auto px-2.5 sm:px-3.5 lg:px-4 py-3 sm:py-3.5 space-y-3">
      {/* Mobile / Tablet Quick Bar + Horizontal Category Strip */}
      <div className="lg:hidden space-y-2">
        <div className="flex items-center justify-between gap-2 bg-white border border-obsidian p-2.5">
          <button
            type="button"
            onClick={() => setMobileCatalogOpen(o => !o)}
            className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider px-3 py-1.5 bg-obsidian text-white"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {mobileCatalogOpen ? 'Hide Catalog' : 'Closet & Marketplace'}
          </button>
          <div className="font-mono text-xs">
            G-SCORE:{' '}
            <strong className={evalResult.isNotIt ? 'text-crimson' : evalResult.canPublish ? 'text-jade' : 'text-obsidian'}>
              {evalResult.empty ? '--' : evalResult.score}
            </strong>
          </div>
        </div>
        {mobileCatalogOpen && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {RAIL_CATEGORIES.map(cat => {
              const active = catFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCatFilter(cat.id)}
                  className={`shrink-0 flex items-center gap-1.5 px-3 py-2 border font-mono text-[10px] uppercase transition-colors ${
                    active ? 'bg-obsidian text-white border-obsidian font-bold' : 'bg-white border-hairline text-obsidian'
                  }`}
                >
                  <span className="scale-75">{cat.icon}</span>
                  <span>{cat.label}</span>
                  <span className="opacity-60">({categoryCounts[cat.id] || 0})</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4-COLUMN EDITORIAL STUDIO GRID: [Category Rail] [Catalog] [Wide Center 3D/2D/VTON] [G-Score & Insights] */}
      <div className="grid grid-cols-1 lg:grid-cols-[66px_280px_minmax(0,1fr)_340px] xl:grid-cols-[72px_305px_minmax(0,1fr)_370px] gap-3 items-start">
        {/* =================================================================
            COLUMN 1: FAR-LEFT VERTICAL CATEGORY SELECTION RAIL
            ================================================================= */}
        <nav
          aria-label="Garment Category Rail"
          className="hidden lg:flex flex-col justify-between lg:sticky lg:top-[4.25rem] lg:h-[calc(100vh-5.25rem)] py-0.5"
        >
          {/* Top Stack: Category Selection Tiles */}
          <div className="flex flex-col gap-2">
            {RAIL_CATEGORIES.map(cat => {
              const active = catFilter === cat.id;
              const count = categoryCounts[cat.id] || 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCatFilter(cat.id)}
                  title={`${cat.label} (${count} items)`}
                  className={`group relative w-full aspect-square flex flex-col items-center justify-center gap-1 border transition-all ${
                    active
                      ? 'bg-obsidian text-white border-obsidian border-l-4 border-l-vermilion shadow-sm'
                      : 'bg-white text-neutral-600 border-hairline hover:border-obsidian hover:text-obsidian'
                  }`}
                >
                  {cat.icon}
                  <span className="font-mono text-[8px] uppercase tracking-wider leading-none">{cat.label}</span>
                  <span
                    className={`absolute top-1 right-1 font-mono text-[8px] leading-none px-1 py-0.5 ${
                      active ? 'text-vermilion font-bold' : 'text-neutral-400 group-hover:text-obsidian'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Bottom Utility Tiles (Presets Quick-Jump & Digitize/Upload) */}
          <div className="flex flex-col gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => document.getElementById('presets-shelf-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              title="Jump to Algorithmic Presets"
              className="w-full aspect-square bg-white border border-hairline hover:border-obsidian hover:bg-alabaster text-neutral-600 hover:text-obsidian flex flex-col items-center justify-center gap-1 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-vermilion" />
              <span className="font-mono text-[8px] uppercase tracking-wider leading-none">Presets</span>
            </button>
            <button
              type="button"
              onClick={onGoWardrobe}
              title="Upload & Digitize Garment (My Closet)"
              className="w-full aspect-square bg-white border border-hairline hover:border-obsidian hover:bg-obsidian hover:text-white text-neutral-600 flex flex-col items-center justify-center gap-1 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span className="font-mono text-[8px] uppercase tracking-wider leading-none">Upload</span>
            </button>
          </div>
        </nav>

        {/* =================================================================
            COLUMN 2: WARDROBE <-> MARKETPLACE CATALOG DRAWER
            ================================================================= */}
        <aside
          className={`${
            mobileCatalogOpen ? 'flex' : 'hidden'
          } lg:flex bg-white border border-obsidian/20 flex-col lg:sticky lg:top-[4.25rem] lg:h-[calc(100vh-5.25rem)]`}
        >
          <div className="p-3.5 border-b border-hairline bg-alabaster/70 space-y-2.5">
            <div className="grid grid-cols-2 bg-white border border-obsidian p-0.5">
              <button
                type="button"
                onClick={() => setSidebarMode('wardrobe')}
                className={`py-2 text-xs font-mono uppercase tracking-wider font-semibold transition-colors ${
                  sidebarMode === 'wardrobe' ? 'bg-obsidian text-white' : 'text-obsidian hover:bg-alabaster'
                }`}
              >
                My Wardrobe
              </button>
              <button
                type="button"
                onClick={() => setSidebarMode('marketplace')}
                className={`py-2 text-xs font-mono uppercase tracking-wider font-semibold transition-colors ${
                  sidebarMode === 'marketplace' ? 'bg-obsidian text-white' : 'text-obsidian hover:bg-alabaster'
                }`}
              >
                Marketplace
              </button>
            </div>

            {sidebarMode === 'marketplace' && (
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['all', 'All'],
                    ['brand', 'Official'],
                    ['preloved', 'Pre-Loved'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setMarketSub(k)}
                    className={`py-1.5 text-[10px] font-mono uppercase border ${
                      marketSub === k ? 'border-vermilion bg-vermilion text-white font-bold' : 'border-hairline bg-white hover:border-obsidian'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search garment, UNIQLO, color..."
              className="w-full text-xs px-3 py-2 bg-white border border-hairline focus:border-obsidian outline-none"
            />

            <div className="grid grid-cols-3 gap-1.5">
              <select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="text-[11px] bg-white border border-hairline px-1.5 py-1.5">
                <option value="all">Category</option>
                <option value="tops">Tops</option>
                <option value="bottoms">Bottoms</option>
                <option value="outerwear">Outerwear</option>
                <option value="shoes">Shoes</option>
                <option value="accessories">Accessories</option>
              </select>
              <select value={colorFilter} onChange={e => setColorFilter(e.target.value)} className="text-[11px] bg-white border border-hairline px-1.5 py-1.5 capitalize">
                <option value="all">Color</option>
                {availableColors.map(c => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select value={vibeFilter} onChange={e => setVibeFilter(e.target.value)} className="text-[11px] bg-white border border-hairline px-1.5 py-1.5 capitalize">
                <option value="all">Vibe</option>
                {['minimalist', 'streetwear', 'formal', 'casual', 'avant-garde', 'smart-casual'].map(v => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-[10px] font-mono text-neutral-500">
              <span>{sidebarItems.length} ITEMS • DRAG OR + ADD</span>
              {(catFilter !== 'all' || colorFilter !== 'all' || vibeFilter !== 'all' || search) && (
                <button
                  type="button"
                  onClick={() => {
                    setCatFilter('all');
                    setColorFilter('all');
                    setVibeFilter('all');
                    setSearch('');
                  }}
                  className="underline text-vermilion"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="p-3 overflow-y-auto grid grid-cols-2 gap-2.5 flex-1 min-h-[260px]">
            {sidebarItems.length === 0 ? (
              <div className="col-span-2 py-12 text-center text-xs text-neutral-500">
                No matching garments found. Try switching tabs or clearing filters.
              </div>
            ) : (
              sidebarItems.map(item => {
                const hex = COLOR_PALETTE[item.color]?.hex || '#18181B';
                return (
                  <div
                    key={item.id}
                    draggable
                    onDragStart={e => {
                      draggedItemIdRef.current = item.id;
                      e.dataTransfer.setData('text/plain', item.id);
                      e.dataTransfer.effectAllowed = 'copy';
                    }}
                    className="group bg-white border border-hairline hover:border-obsidian p-2.5 flex flex-col justify-between cursor-grab active:cursor-grabbing transition-all"
                  >
                    <div className="flex items-center justify-between gap-1 text-[8px] font-mono uppercase">
                      <span
                        className={`px-1 py-0.5 ${
                          item.source === 'wardrobe'
                            ? 'bg-obsidian text-white'
                            : item.brand === 'UNIQLO'
                              ? 'bg-[#ED1C24] text-white font-bold'
                              : item.source === 'preloved'
                                ? 'bg-vermilion/15 text-vermilion font-bold'
                                : 'bg-alabaster text-obsidian'
                        }`}
                      >
                        {item.source === 'wardrobe' ? 'UPLOADED' : item.brand.split(' ')[0]}
                      </span>
                      {item.boosted && item.source === 'brand' && <span className="text-vermilion font-bold">★</span>}
                    </div>
                    <div className="my-2 h-20 flex items-center justify-center bg-chalk/70 p-1">
                      <img src={item.image} alt={item.name} className="max-h-16 object-contain garment-cutout-shadow pointer-events-none" />
                    </div>
                    <div>
                      <div className="text-[11px] font-semibold leading-tight line-clamp-2">{item.name}</div>
                      <div className="flex items-center justify-between mt-1 text-[10px] font-mono text-neutral-500">
                        <span className="flex items-center gap-1 capitalize truncate">
                          <span className="w-2 h-2 rounded-full border border-black/20 shrink-0" style={{ background: hex }} />
                          {item.vibe}
                        </span>
                        <span className="font-bold text-obsidian">{item.price === 0 ? 'OWNED' : `$${item.price}`}</span>
                      </div>
                      <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-hairline/70">
                        <span className="text-[9px] font-mono text-neutral-400">
                          {item.sizeLabel} • {item.stretchPct}%
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddItem(item.id)}
                          className="text-[10px] font-mono uppercase px-2 py-0.5 bg-obsidian text-white hover:bg-vermilion transition-colors"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* =================================================================
            COLUMN 3: WIDE CENTER STUDIO (SINGLE-ROW BAR + 3D/2D/VTON + PRESETS)
            ================================================================= */}
        <section className="flex flex-col gap-3 min-w-0">
          {/* Sleek Single-Row Studio Top Bar: Occasion (Left) + 3D/2D/VTON Mode Switcher (Right) */}
          <div className="bg-white border border-obsidian/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-neutral-500 mr-1">OCCASION</span>
              {Object.entries(rules.occasions).map(([key, cfg]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSetOccasion(key)}
                  className={`px-2 py-1 text-[10px] font-mono uppercase border transition-colors ${
                    occasion === key ? 'bg-obsidian text-white border-obsidian font-semibold' : 'bg-white border-transparent hover:border-hairline text-neutral-700'
                  }`}
                >
                  {cfg.label || key}
                </button>
              ))}
            </div>

            <div className="inline-flex border border-obsidian bg-alabaster p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[10px] uppercase transition-colors ${
                  viewMode === '3d' ? 'bg-obsidian text-white font-semibold' : 'text-obsidian hover:bg-white'
                }`}
              >
                <Box className="w-3 h-3" /> 3D Mannequin
              </button>
              <button
                type="button"
                onClick={() => setViewMode('2d')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[10px] uppercase transition-colors ${
                  viewMode === '2d' ? 'bg-obsidian text-white font-semibold' : 'text-obsidian hover:bg-white'
                }`}
              >
                <Layers className="w-3 h-3" /> 2D Flatlay
              </button>
              <button
                type="button"
                onClick={() => setViewMode('vton')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 font-mono text-[10px] uppercase transition-colors ${
                  viewMode === 'vton' ? 'bg-vermilion text-white font-semibold' : 'text-obsidian hover:bg-white'
                }`}
              >
                <Wand2 className="w-3 h-3" /> VTON Try-On
              </button>
            </div>
          </div>

          {/* Main Interactive Viewport Container (accepts HTML5 drops in 3D & 2D!) */}
          <div
            onDragOver={e => {
              e.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={handleDrop}
            className={`bg-white border-2 overflow-hidden transition-all relative ${
              dropActive ? 'border-vermilion shadow-lg' : 'border-obsidian/20'
            }`}
          >
            {dropActive && (
              <div className="absolute inset-0 z-30 bg-vermilion/10 border-2 border-dashed border-vermilion flex items-center justify-center pointer-events-none">
                <div className="bg-obsidian text-white px-5 py-2.5 font-mono text-xs uppercase tracking-widest shadow-xl">
                  + Drop Garment onto {viewMode === '3d' ? '3D Mannequin' : 'Studio Canvas'}
                </div>
              </div>
            )}

            {/* MODE 1: INTERACTIVE 3D MANNEQUIN (THREE.JS) */}
            {viewMode === '3d' && (
              <Mannequin3D
                entries={canvasEntries}
                userProfile={user.profile}
                itemFits={evalResult.layers.physicalFit.itemFits}
                onRemoveItem={onRemoveItem}
              />
            )}

            {/* MODE 2: FLEXIBLE, ZOOMABLE, EXPANDABLE 2D FLATLAY ARTBOARD */}
            {viewMode === '2d' && (
              <div
                ref={canvasBoxRef}
                onPointerDown={handleCanvasPanStart}
                className={`studio-canvas-bg select-none overflow-hidden touch-none ${
                  expanded2d
                    ? 'fixed inset-4 sm:inset-6 z-50 border-2 border-obsidian shadow-2xl'
                    : 'relative w-full h-[500px] sm:h-[600px] xl:h-[640px]'
                } ${dropActive ? 'drop-active' : ''} ${panning2d ? 'cursor-grabbing' : 'cursor-grab'}`}
                style={{
                  backgroundPosition: `${pan2d.x}px ${pan2d.y}px`,
                  backgroundSize: `${Math.max(12, Math.round(22 * zoom2d))}px ${Math.max(12, Math.round(22 * zoom2d))}px`,
                }}
              >
                {/* Top-Left Artboard Header */}
                <div className="absolute top-3 left-3.5 z-20 pointer-events-none flex items-center gap-2">
                  <span className="bg-white/90 backdrop-blur border border-obsidian/15 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-obsidian">
                    2D FLATLAY ARTBOARD • {canvasEntries.length} PIECE{canvasEntries.length === 1 ? '' : 'S'}
                  </span>
                </div>

                {/* Top-Right Zoom / Fit-All / Expand Controls */}
                <div
                  onPointerDown={e => e.stopPropagation()}
                  className="absolute top-3 right-3 z-20 flex items-center gap-0.5 bg-white/95 backdrop-blur border border-obsidian/25 p-1 shadow-sm"
                >
                  <button
                    type="button"
                    onClick={() => setZoom2d(z => Math.max(0.4, Number((z - 0.12).toFixed(2))))}
                    className="p-1.5 hover:bg-alabaster text-obsidian transition-colors"
                    title="Zoom Out"
                  >
                    <ZoomOut className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom2d(1);
                      setPan2d({ x: 16, y: 24 });
                    }}
                    className="px-2 py-1 font-mono text-[10px] font-bold hover:bg-alabaster min-w-[44px] text-center"
                    title="Reset Zoom to 100%"
                  >
                    {Math.round(zoom2d * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom2d(z => Math.min(1.5, Number((z + 0.12).toFixed(2))))}
                    className="p-1.5 hover:bg-alabaster text-obsidian transition-colors"
                    title="Zoom In"
                  >
                    <ZoomIn className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={fitAll2d}
                    className="inline-flex items-center gap-1 px-2 py-1 ml-0.5 border-l border-hairline font-mono text-[10px] uppercase hover:bg-obsidian hover:text-white transition-colors"
                    title="Auto-zoom to fit all garments"
                  >
                    <Scan className="w-3 h-3" /> Fit All
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded2d(v => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 border-l border-hairline font-mono text-[10px] uppercase hover:bg-vermilion hover:text-white transition-colors"
                    title={expanded2d ? 'Minimize Flatlay (Esc)' : 'Expand Fullscreen Flatlay'}
                  >
                    {expanded2d ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{expanded2d ? 'Exit' : 'Expand'}</span>
                  </button>
                </div>

                {canvasEntries.length === 0 ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
                    <div className="font-editorial text-3xl font-bold">Drag Garments Here</div>
                    <p className="text-xs text-neutral-500 max-w-sm mt-2">
                      Mix pieces from My Wardrobe, Official Brands, and Pre-Loved. Zoom out, pan, or expand fullscreen for unlimited styling room.
                    </p>
                  </div>
                ) : (
                  /* Zoomable & Pannable Virtual World Layer (1400 x 960) */
                  <div
                    style={{
                      width: ARTBOARD_W,
                      height: ARTBOARD_H,
                      transform: `translate(${pan2d.x}px, ${pan2d.y}px) scale(${zoom2d})`,
                      transformOrigin: '0 0',
                    }}
                    className="relative"
                  >
                    {canvasEntries.map(entry => {
                      const fit = evalResult.layers.physicalFit.itemFits[entry.instanceId];
                      const sizes = entry.item.sizeChart ? Object.keys(entry.item.sizeChart) : null;
                      return (
                        <div
                          key={entry.instanceId}
                          style={{ left: entry.x, top: entry.y, zIndex: entry.z || 10, width: CARD_W }}
                          onPointerDown={e => handleNodePointerDown(e, entry)}
                          className="absolute cursor-grab active:cursor-grabbing touch-none group"
                        >
                          <div className="relative bg-white/88 backdrop-blur-[2px] border border-obsidian/15 group-hover:border-obsidian group-hover:shadow-md p-2 transition-shadow">
                            <button
                              type="button"
                              onPointerDown={e => e.stopPropagation()}
                              onClick={() => onRemoveItem(entry.instanceId)}
                              className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-obsidian text-white hover:bg-vermilion text-xs font-mono flex items-center justify-center shadow"
                              title="Remove item"
                            >
                              &times;
                            </button>
                            <div className="flex items-center justify-between text-[8px] font-mono uppercase mb-1">
                              <span className="px-1 py-0.5 bg-obsidian text-white">
                                {entry.item.source === 'wardrobe' ? 'OWNED' : `$${entry.item.price}`}
                              </span>
                              <span
                                className={`font-bold ${
                                  fit?.status === 'tight' ? 'text-crimson' : fit?.status === 'loose' ? 'text-amberpop' : 'text-jade'
                                }`}
                              >
                                ● {fit?.status?.toUpperCase() || 'IDEAL'}
                              </span>
                            </div>
                            <div className="h-28 flex items-center justify-center py-1">
                              <img
                                src={entry.item.image}
                                alt={entry.item.name}
                                className="max-h-24 max-w-full object-contain garment-cutout-shadow pointer-events-none"
                              />
                            </div>
                            <div className="mt-1 pt-1 border-t border-hairline/80 flex items-center justify-between gap-1">
                              <span className="text-[10px] font-medium truncate">{entry.item.name}</span>
                              {sizes ? (
                                <select
                                  onPointerDown={e => e.stopPropagation()}
                                  value={entry.selectedSize}
                                  onChange={e => onChangeSize(entry.instanceId, e.target.value)}
                                  className="text-[9px] font-mono bg-alabaster border border-obsidian/25 px-1 py-0.5"
                                >
                                  {sizes.map(sz => (
                                    <option key={sz} value={sz}>
                                      {sz}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-[9px] font-mono text-neutral-500 shrink-0">{entry.selectedSize}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Bottom Navigation Hint Pill */}
                <div className="absolute bottom-2.5 right-3 z-20 pointer-events-none hidden sm:block">
                  <span className="bg-obsidian/80 text-white font-mono text-[9px] uppercase px-2 py-1">
                    Scroll to Zoom • Drag Canvas to Pan • Expand for Full Studio
                  </span>
                </div>
              </div>
            )}

            {/* MODE 3: VTON TRY-ON PIPELINE (VITON-HD / LaDI-VTON / STN) */}
            {viewMode === 'vton' && (
              <div className="p-4 sm:p-5 min-h-[460px] sm:min-h-[550px] bg-chalk flex flex-col justify-between gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                      CLOTHE AI • VIRTUAL TRY-ON (VITON-HD / LaDI-VTON / STN)
                    </div>
                    <div className="text-xs text-neutral-500 mt-0.5">
                      Backend: <span className="font-mono">{mlStatus.online ? `FastAPI Online (${mlStatus.url})` : 'Local Fallback (start ml-service for FastAPI)'}</span>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase px-3 py-1.5 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer transition-colors">
                    <Upload className="w-3 h-3" /> {vtonPersonImg ? 'Change Model Photo' : 'Upload Model Photo'}
                    <input type="file" accept="image/*" className="hidden" onChange={handleVtonPersonFile} />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 flex-1 items-center">
                  <div className="sm:col-span-6 bg-white border border-obsidian p-3 flex flex-col items-center justify-center relative min-h-[320px]">
                    {vtonLoading ? (
                      <div className="w-full h-72 bg-obsidian/90 relative flex flex-col items-center justify-center text-white p-4 text-center">
                        <div className="ai-scan-beam" />
                        <Sparkles className="w-6 h-6 text-vermilion mb-2 animate-spin" />
                        <div className="font-mono text-xs uppercase tracking-widest">Running VTON Warp &amp; Synthesis...</div>
                        <div className="font-mono text-[10px] text-white/60 mt-1">Parsing Pose → STN GMM Warp → Try-On Render</div>
                      </div>
                    ) : vtonResult ? (
                      <img src={vtonResult.resultImage} alt="VTON Try-On Result" className="max-h-80 object-contain" />
                    ) : (
                      <div className="text-center p-4 space-y-2">
                        <div className="font-editorial text-2xl font-bold">Ready for Virtual Try-On</div>
                        <p className="text-xs text-neutral-500">
                          {canvasEntries.length === 0
                            ? 'Add garments to your outfit first, then run VTON synthesis.'
                            : `${canvasEntries.length} active garment(s) queued for VITON-HD / LaDI-VTON pipeline.`}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-6 space-y-3">
                    <div className="font-mono text-[10px] uppercase tracking-wider font-bold">Pipeline Telemetry</div>
                    <div className="space-y-2">
                      {(
                        vtonResult?.stages || [
                          { stage: '1. Pre-processing (Pose & Agnostic Mask)', detail: 'Detects body keypoints & removes base clothing.', status: 'simulated' },
                          { stage: '2. Segmentation Generation', detail: 'ModaNet / DeepFashion2 semantic target map.', status: 'simulated' },
                          { stage: '3. STN / Geometric Matching Warp', detail: 'Spatial Transformer Network warps garment texture.', status: 'simulated' },
                          { stage: '4. Try-On Synthesis (VITON-HD / LaDI-VTON)', detail: 'Composites warped cloth cleanly onto target silhouette.', status: 'simulated' },
                        ]
                      ).map((st, idx) => (
                        <div key={idx} className="bg-white border border-hairline p-2.5 text-xs">
                          <div className="flex items-center justify-between font-mono text-[10px]">
                            <span className="font-bold">{st.stage}</span>
                            <span className={st.status === 'done' ? 'text-jade font-bold' : 'text-amberpop'}>
                              {st.status === 'done' ? '✓ LIVE' : 'READY'}
                            </span>
                          </div>
                          <div className="text-[11px] text-neutral-600 mt-0.5">{st.detail}</div>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={canvasEntries.length === 0 || vtonLoading}
                      onClick={handleRunVton}
                      className="w-full py-3 font-mono text-xs uppercase tracking-widest bg-vermilion text-white hover:bg-vermilion-dark font-bold disabled:bg-neutral-300 disabled:text-neutral-500 transition-colors"
                    >
                      {vtonLoading ? 'Synthesizing...' : `Run Clothe AI VTON (${canvasEntries.length} items)`}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Studio Bottom Checkout & Quick Tools Strip */}
            <div className="px-3.5 py-2.5 border-t border-hairline bg-white flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                <span>OWNED: <strong>{canvasEntries.filter(e => e.item.source === 'wardrobe').length}</strong></span>
                <span>SHOP: <strong>{marketplaceEntries.length}</strong></span>
                <span className="text-hairline">|</span>
                <button
                  type="button"
                  onClick={() => onLoadDemoFit('low')}
                  className="uppercase px-1.5 py-0.5 border border-crimson/35 text-crimson hover:bg-crimson hover:text-white transition-colors"
                >
                  Test &lt;50
                </button>
                <button
                  type="button"
                  onClick={() => onLoadDemoFit('high')}
                  className="uppercase px-1.5 py-0.5 border border-jade/35 text-jade hover:bg-jade hover:text-white transition-colors"
                >
                  Test &gt;90
                </button>
                {viewMode === '2d' && canvasEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onAutoArrange();
                      setTimeout(() => fitAll2d(), 30);
                    }}
                    className="uppercase px-1.5 py-0.5 border border-obsidian/25 hover:bg-obsidian hover:text-white transition-colors"
                  >
                    Arrange
                  </button>
                )}
                {canvasEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearCanvas}
                    className="uppercase px-1.5 py-0.5 border border-obsidian/25 hover:bg-crimson hover:text-white transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-neutral-500">
                  CART: <strong className="text-obsidian">${marketplaceTotal.toLocaleString()}</strong>
                </span>
                {marketplaceEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenCheckout(marketplaceEntries.map(e => e.item.id))}
                    className="font-mono text-[10px] uppercase tracking-wider px-3 py-1.5 bg-vermilion text-white hover:bg-vermilion-dark font-bold"
                  >
                    Buy Look Items
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* ALGORITHMIC PRESETS SHELF (PRD Page 4) */}
          <div id="presets-shelf-anchor">
            <PresetsShelf
              presets={presets}
              activePresetId={activePresetId}
              onLoadPreset={onLoadPreset}
              onToggleLikePreset={onToggleLikePreset}
            />
          </div>
        </section>

        {/* =================================================================
            COLUMN 4: RIGHT PANEL — LIVE G-SCORE + AI INSIGHTS + UPGRADES
            ================================================================= */}
        <aside className="flex flex-col gap-3 min-w-0">
          {/* G-SCORE TELEMETRY CARD */}
          <div className="bg-white border-2 border-obsidian p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-neutral-500">THREE-LAYER ENGINE</div>
                <h2 className="font-display font-extrabold text-2xl mt-0.5">G-SCORE</h2>
                <p className="text-xs text-neutral-500 mt-0.5">SQLite JSON rules + cm stretch fit.</p>
              </div>
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                <svg className="w-24 h-24" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r={radius} fill="none" stroke="#ECEBE6" strokeWidth="9" />
                  <circle
                    className="gauge-ring"
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={gaugeColor}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={circumference.toFixed(2)}
                    strokeDashoffset={dashOffset.toFixed(2)}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display font-extrabold text-2xl leading-none" style={{ color: evalResult.empty ? '#A3A29C' : gaugeColor }}>
                    {evalResult.empty ? '--' : evalResult.score}
                  </span>
                  <span className="font-mono text-[8px] text-neutral-400">/100</span>
                </div>
              </div>
            </div>

            {evalResult.isNotIt && (
              <div className="mt-4 bg-crimson text-white p-3.5 border-2 border-obsidian">
                <div className="flex items-center justify-between gap-2">
                  <span className="not-it-stamp inline-block px-3 py-1 bg-obsidian text-white font-display font-extrabold text-xl border-2 border-white">
                    NOT IT
                  </span>
                  <span className="font-mono text-[10px] uppercase">BELOW {rules.thresholds.notItBelow}</span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs">
                  {evalResult.failureReasons.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 bg-black/20 px-2 py-1.5">
                      <span className="font-mono font-bold text-[9px] px-1.5 py-0.5 bg-white text-crimson shrink-0">{r.tag}</span>
                      <span>{r.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {evalResult.canPublish && (
              <div className="mt-4 bg-obsidian text-white p-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-[10px] uppercase text-jade font-bold">★ EDITORIAL GRADE (&gt;{rules.thresholds.publishAbove})</div>
                  <div className="text-[11px] text-white/75">Publish to earn +50 G-Tokens.</div>
                </div>
                <button
                  type="button"
                  onClick={onOpenPublish}
                  className="shrink-0 font-mono text-[11px] uppercase px-3.5 py-2 bg-vermilion hover:bg-vermilion-dark text-white font-bold"
                >
                  Publish
                </button>
              </div>
            )}

            {!evalResult.empty && (
              <div className="mt-4 space-y-2.5">
                {(
                  [
                    ['01 • Technical (Color & Silhouette)', evalResult.layers.technical],
                    ['02 • Contextual (Occasion & Vibe)', evalResult.layers.contextual],
                    ['03 • Physical Fit (cm + Stretch %)', evalResult.layers.physicalFit],
                  ] as const
                ).map(([title, layer]) => {
                  const barCol = layer.score < 50 ? '#E11D48' : layer.score >= 80 ? '#059669' : '#D97706';
                  return (
                    <div key={title} className="bg-chalk border border-hairline p-2.5">
                      <div className="flex items-center justify-between text-[11px] font-mono mb-1">
                        <span className="font-semibold">{title}</span>
                        <span className="font-bold" style={{ color: barCol }}>
                          {layer.score}/100 ({Math.round(layer.weight * 100)}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-hairline">
                        <div className="layer-bar-fill h-full" style={{ width: `${layer.score}%`, background: barCol }} />
                      </div>
                      {layer.issues.slice(0, 2).map((t, i) => (
                        <p key={i} className="text-[11px] text-crimson mt-1 leading-snug">✕ {t}</p>
                      ))}
                      {layer.notes.slice(0, 1).map((t, i) => (
                        <p key={i} className="text-[11px] text-neutral-600 mt-1 leading-snug">✓ {t}</p>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* THE GREATEST AI — INSIGHTS PANEL (PRD PAGE 3 WIREFRAME) */}
          <InsightsPanel
            insights={insights}
            loading={insightsLoading}
            allItems={items}
            presets={presets}
            onAskInsights={onAskInsights}
            onAddRecommendedItem={id => onAddItem(id)}
            onLoadPreset={onLoadPreset}
          />

          {/* UPGRADE SUGGESTIONS (OWNED FIRST + BRAND VS PRE-LOVED + STYLE TIP EDGE CASE) */}
          {!evalResult.empty && upgrades && (
            <div className="bg-white border border-obsidian/20 p-4 space-y-3">
              {upgrades.noSizeAvailable ? (
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                    ✦ TAILORED STYLE TIP (NO EXACT SIZE IN STOCK)
                  </div>
                  <p className="text-xs text-neutral-700 mt-1.5 leading-relaxed">{upgrades.styleTip}</p>
                  <button type="button" onClick={onGoProfile} className="mt-2 font-mono text-[10px] uppercase underline">
                    Review Sizing Profile
                  </button>
                </div>
              ) : (
                <>
                  <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                    UPGRADE: {upgrades.mode === 'swap' && upgrades.targetEntry ? `REPLACE ${upgrades.targetEntry.item.name}` : `ADD ${upgrades.targetCategory}`}
                  </div>
                  {upgrades.bestOwned && (
                    <div className="bg-obsidian text-white p-3 flex items-center gap-3">
                      <img src={upgrades.bestOwned.item.image} alt="" className="w-14 h-14 bg-white p-1 object-contain shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[9px] text-jade font-bold">★ IN YOUR CLOSET (+{upgrades.bestOwned.delta} PTS)</div>
                        <div className="text-xs font-semibold truncate">{upgrades.bestOwned.item.name}</div>
                        <button
                          type="button"
                          onClick={() =>
                            onApplyUpgrade(upgrades.bestOwned!.item.id, upgrades.targetEntry?.instanceId || null, upgrades.bestOwned!.bestSize)
                          }
                          className="mt-1.5 font-mono text-[10px] uppercase px-2.5 py-1 bg-white text-obsidian hover:bg-vermilion hover:text-white font-bold"
                        >
                          Swap Free ($0)
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    {upgrades.bestBrand && (
                      <div className={`border p-2.5 flex flex-col justify-between ${upgrades.bestBrand.item.boosted ? 'border-vermilion' : 'border-hairline'}`}>
                        <div>
                          <div className="flex items-center justify-between text-[8px] font-mono uppercase">
                            <span className="bg-obsidian text-white px-1">NEW</span>
                            {upgrades.bestBrand.item.boosted && <span className="text-vermilion font-bold">★ BOOSTED</span>}
                          </div>
                          <img src={upgrades.bestBrand.item.image} alt="" className="h-14 mx-auto my-1.5 object-contain" />
                          <div className="text-[11px] font-semibold line-clamp-2">{upgrades.bestBrand.item.name}</div>
                          <div className="font-mono text-[10px] font-bold mt-1">${upgrades.bestBrand.item.price} • → {upgrades.bestBrand.projectedScore}</div>
                        </div>
                        <div className="grid grid-cols-2 gap-1 mt-2">
                          <button
                            type="button"
                            onClick={() =>
                              onApplyUpgrade(upgrades.bestBrand!.item.id, upgrades.targetEntry?.instanceId || null, upgrades.bestBrand!.bestSize)
                            }
                            className="font-mono text-[9px] uppercase py-1 border border-obsidian"
                          >
                            Try
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCheckout([upgrades.bestBrand!.item.id], upgrades.bestBrand!.bestSize)}
                            className="font-mono text-[9px] uppercase py-1 bg-obsidian text-white hover:bg-vermilion font-bold"
                          >
                            Buy
                          </button>
                        </div>
                      </div>
                    )}
                    {upgrades.bestPreloved && (
                      <div className="border border-hairline bg-alabaster/40 p-2.5 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between text-[8px] font-mono uppercase">
                            <span className="bg-vermilion text-white px-1">2ND-HAND</span>
                            <span className="text-jade font-bold">{upgrades.bestPreloved.item.condition}</span>
                          </div>
                          <img src={upgrades.bestPreloved.item.image} alt="" className="h-14 mx-auto my-1.5 object-contain" />
                          <div className="text-[11px] font-semibold line-clamp-2">{upgrades.bestPreloved.item.name}</div>
                          <div className="font-mono text-[10px] font-bold mt-1">${upgrades.bestPreloved.item.price} • → {upgrades.bestPreloved.projectedScore}</div>
                        </div>
                        <div className="grid grid-cols-2 gap-1 mt-2">
                          <button
                            type="button"
                            onClick={() =>
                              onApplyUpgrade(upgrades.bestPreloved!.item.id, upgrades.targetEntry?.instanceId || null, upgrades.bestPreloved!.bestSize)
                            }
                            className="font-mono text-[9px] uppercase py-1 border border-obsidian bg-white"
                          >
                            Try
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenCheckout([upgrades.bestPreloved!.item.id], upgrades.bestPreloved!.bestSize)}
                            className="font-mono text-[9px] uppercase py-1 bg-vermilion text-white hover:bg-vermilion-dark font-bold"
                          >
                            Buy
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
