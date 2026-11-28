'use client';

import React, { useState } from 'react';
import { Box, Layers, Sparkles } from 'lucide-react';
import { COLOR_PALETTE, createGarmentSVG } from '@/lib/svg-studio';
import {
  clientStudioCutout,
  createSampleFrontBackPhotos,
  downscaleImageDataUrl,
  isRealGarmentImage,
  prepareGarmentTexturesAuto,
} from '@/lib/garment-textures';
import { reconstructGarment3dAuto } from '@/lib/local-glb-builder';
import GarmentTurntable3D, { GarmentTurntableModal } from './GarmentTurntable3D';
import type {
  ClothingItem,
  GarmentCategory,
  GarmentSilhouette,
  GarmentVibe,
  PartnerStore,
  SegmentResponse,
  TexturePrepResponse,
} from '@/lib/types';

interface StoreDashboardProps {
  stores: PartnerStore[];
  activeStoreId: string;
  items: ClothingItem[];
  onSwitchStore: (id: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'dark' | 'success' | 'accent' | 'danger') => void;
}

export default function StoreDashboard({
  stores,
  activeStoreId,
  items,
  onSwitchStore,
  onRefresh,
  onToast,
}: StoreDashboardProps) {
  const store = stores.find(s => s.id === activeStoreId) || stores[0];
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [sizeModalItem, setSizeModalItem] = useState<ClothingItem | null>(null);
  const [turntableItem, setTurntableItem] = useState<ClothingItem | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  // Add product form state (multi-view real photos + UV texture/bump + optional 1:1 .GLB)
  const [prodFrontImg, setProdFrontImg] = useState<string | null>(null);
  const [prodBackImg, setProdBackImg] = useState<string | null>(null);
  const [prodSideImg, setProdSideImg] = useState<string | null>(null);
  const [prodTexturePrep, setProdTexturePrep] = useState<TexturePrepResponse | null>(null);
  const [prodModel3dUrl, setProdModel3dUrl] = useState<string | null>(null);
  const [prodReconNote, setProdReconNote] = useState<string | null>(null);
  const [prodSegMeta, setProdSegMeta] = useState<SegmentResponse | null>(null);
  const [prodProcessing, setProdProcessing] = useState(false);
  const [prodReconstructing, setProdReconstructing] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<GarmentCategory>('outerwear');
  const [garmentType, setGarmentType] = useState<string>('blazer');
  const [color, setColor] = useState('black');
  const [vibe, setVibe] = useState<GarmentVibe>('minimalist');
  const [silhouette, setSilhouette] = useState<GarmentSilhouette>('tailored');
  const [price, setPrice] = useState(290);
  const [stock, setStock] = useState(14);
  const [stretchPct, setStretchPct] = useState(4);
  const [chart, setChart] = useState({
    S: { chest: 90, waist: 70, hips: 96 },
    M: { chest: 96, waist: 76, hips: 102 },
    L: { chest: 104, waist: 84, hips: 110 },
  });

  const storeItems = items.filter(i => i.source === 'brand' && i.storeId === store.id);
  const spiked = storeItems.filter(i => i.predictedReturnRate >= 20);
  const totalClicks = storeItems.reduce((s, i) => s + i.clicks, 0);
  const totalSales = storeItems.reduce((s, i) => s + i.sales, 0);
  const totalRevenue = storeItems.reduce((s, i) => s + i.sales * i.price, 0);
  const avgReturn = storeItems.length ? (storeItems.reduce((s, i) => s + i.predictedReturnRate, 0) / storeItems.length).toFixed(1) : '0.0';
  const boostedCount = storeItems.filter(i => i.boosted).length;

  const q = search.trim().toLowerCase();
  const filtered = storeItems.filter(i => {
    if (catFilter !== 'all' && i.category !== catFilter) return false;
    if (stockFilter === 'in' && i.stock <= 5) return false;
    if (stockFilter === 'low' && !(i.stock >= 1 && i.stock <= 5)) return false;
    if (stockFilter === 'out' && i.stock !== 0) return false;
    if (q && !`${i.id} ${i.name} ${i.color} ${i.vibe}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const resetAddModal = () => {
    setName('');
    setProdFrontImg(null);
    setProdBackImg(null);
    setProdSideImg(null);
    setProdTexturePrep(null);
    setProdModel3dUrl(null);
    setProdReconNote(null);
    setProdSegMeta(null);
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = ev => resolve(String(ev.target?.result || ''));
      r.onerror = err => reject(err);
      r.readAsDataURL(file);
    });

  const segmentProductAngle = async (rawUrl: string, hint = '') => {
    const downscaled = await downscaleImageDataUrl(rawUrl, 1024, false);
    const local = await clientStudioCutout(downscaled, 42, hint);
    let cutout = local.cutoutUrl;
    let seg: SegmentResponse | null = null;
    try {
      const res = await fetch('/api/ai/segment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: downscaled,
          tolerance: 42,
          hintName: hint,
          clientAnalysis: local.analysis,
        }),
      });
      if (res.ok) {
        seg = (await res.json()) as SegmentResponse;
        if (seg.cutoutImage && seg.cutoutImage.startsWith('data:image/') && seg.engine.includes('FastAPI')) {
          cutout = seg.cutoutImage;
        }
      }
    } catch {
      // Keep local studio cutout & real pixel classification
    }
    if (!seg) {
      seg = {
        engine: 'Local Clothe-AI Pixel Vision',
        cutoutImage: cutout,
        ...local.analysis,
        stages: [],
      };
    }
    return { cutout, seg, dominantHex: seg.dominantHex || local.dominantHex };
  };

  const handleProductPhoto = async (angle: 'front' | 'back' | 'side', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (angle === 'front' && !name) {
      setName(file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '));
    }
    setProdProcessing(true);
    try {
      const raw = await readFileAsDataUrl(file);
      const { cutout, seg, dominantHex } = await segmentProductAngle(raw, name || file.name);
      if (angle === 'front') {
        setProdFrontImg(cutout);
        if (seg) {
          setProdSegMeta({ ...seg, dominantHex });
          setCategory(seg.suggestedCategory);
          setGarmentType(seg.suggestedGarmentType);
          if (COLOR_PALETTE[seg.suggestedColor]) setColor(seg.suggestedColor);
          setSilhouette(seg.suggestedSilhouette);
        }
        const prep = await prepareGarmentTexturesAuto(cutout, prodBackImg);
        setProdTexturePrep(prep);
      } else if (angle === 'back') {
        setProdBackImg(cutout);
        if (prodFrontImg) {
          const prep = await prepareGarmentTexturesAuto(prodFrontImg, cutout);
          setProdTexturePrep(prep);
        }
      } else {
        setProdSideImg(cutout);
      }
    } finally {
      setProdProcessing(false);
    }
  };

  const handleStoreSamplePhotos = async () => {
    const { front, back } = createSampleFrontBackPhotos();
    setProdProcessing(true);
    try {
      if (!name) setName('Editorial Vermilion Wool Blazer');
      const [fRes, bRes] = await Promise.all([
        segmentProductAngle(front, 'Editorial Vermilion Wool Blazer'),
        segmentProductAngle(back, 'Editorial Vermilion Wool Blazer'),
      ]);
      setProdFrontImg(fRes.cutout);
      setProdBackImg(bRes.cutout);
      if (fRes.seg) {
        setProdSegMeta({ ...fRes.seg, dominantHex: fRes.dominantHex });
        setCategory(fRes.seg.suggestedCategory);
        setGarmentType(fRes.seg.suggestedGarmentType);
        if (COLOR_PALETTE[fRes.seg.suggestedColor]) setColor(fRes.seg.suggestedColor);
        setSilhouette(fRes.seg.suggestedSilhouette);
      }
      const prep = await prepareGarmentTexturesAuto(fRes.cutout, bRes.cutout);
      setProdTexturePrep(prep);
      onToast('Loaded Front + Back sample product cutouts & UV/Bump maps!', 'success');
    } finally {
      setProdProcessing(false);
    }
  };

  const handleStoreGlbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    form.append('itemId', `${store.id}-${name || 'sku'}`);
    const res = await fetch('/api/models', { method: 'POST', body: form });
    if (res.ok) {
      const out = await res.json();
      setProdModel3dUrl(out.model3dUrl);
      setProdReconNote(`Attached 1:1 .GLB (${file.name}).`);
      onToast('1:1 .GLB attached to new product!', 'success');
    } else {
      const err = await res.json().catch(() => ({ error: 'GLB upload failed' }));
      onToast(err.error || 'Could not upload .glb file.', 'danger');
    }
  };

  const handleStoreReconstruct3d = async () => {
    if (!prodFrontImg || prodReconstructing) return;
    setProdReconstructing(true);
    setProdReconNote('Generating 1:1 3D .GLB mesh...');
    try {
      const data = await reconstructGarment3dAuto({
        frontImage: prodFrontImg,
        backImage: prodBackImg || undefined,
        sideImage: prodSideImg || undefined,
        category,
        garmentType: prodSegMeta?.suggestedGarmentType || garmentType,
        itemId: `${store.id}-${name || 'sku'}`,
      });
      setProdReconNote(data.message);
      if (data.available && data.model3dUrl) {
        setProdModel3dUrl(data.model3dUrl);
        onToast('1:1 3D .GLB generated for product turntable!', 'success');
      } else {
        onToast(data.message, 'dark');
      }
    } finally {
      setProdReconstructing(false);
    }
  };

  const handleToggleBoost = async (item: ClothingItem) => {
    await fetch('/api/items', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, action: 'toggle_boost' }),
    });
    await onRefresh();
    onToast(item.boosted ? `Boost paused for ${item.name}.` : `${item.name} BOOSTED in AI Stylist recommendations!`, item.boosted ? 'dark' : 'accent');
  };

  const handleStock = async (itemId: string, delta: number) => {
    await fetch('/api/items', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId, action: 'adjust_stock', delta }),
    });
    await onRefresh();
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await fetch('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'store_add',
        storeId: store.id,
        storeName: store.name,
        name,
        category,
        garmentType: prodSegMeta?.suggestedGarmentType || garmentType,
        color,
        vibe,
        silhouette,
        price,
        stock,
        stretchPct,
        sizeChart: chart,
        image: prodFrontImg || undefined,
        backImage: prodBackImg || undefined,
        sideImage: prodSideImg || undefined,
        textureAtlasUrl: prodTexturePrep?.textureAtlasUrl || undefined,
        bumpMapUrl: prodTexturePrep?.bumpMapUrl || undefined,
        fabricSwatchUrl: prodTexturePrep?.fabricSwatchUrl || undefined,
        textureAtlasVersion: prodTexturePrep?.atlasVersion || 3,
        model3dUrl: prodModel3dUrl || undefined,
        aiTagMeta: prodSegMeta
          ? {
              deepFashionClass: prodSegMeta.deepFashionClass,
              confidence: prodSegMeta.confidence,
              dominantHex: prodTexturePrep?.dominantHex || prodSegMeta.dominantHex,
            }
          : prodTexturePrep?.dominantHex
            ? { deepFashionClass: garmentType, confidence: 0.9, dominantHex: prodTexturePrep.dominantHex }
            : undefined,
      }),
    });
    if (res.ok) {
      const publishedName = name;
      setAddOpen(false);
      resetAddModal();
      await onRefresh();
      onToast(`Published "${publishedName}" to ${store.name} inventory & live 3D Marketplace!`, 'success');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-obsidian">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">OFFICIAL PARTNER DASHBOARD • {store.city}</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">{store.name}</h1>
          <p className="text-sm text-neutral-600 mt-1">{store.tagline}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={store.id} onChange={e => onSwitchStore(e.target.value)} className="font-mono text-xs uppercase bg-white border border-obsidian px-3 py-2.5">
            {stores.map(s => <option key={s.id} value={s.id}>Store: {s.name}</option>)}
          </select>
          <button type="button" onClick={() => setAddOpen(true)} className="font-mono text-xs uppercase px-5 py-2.5 bg-obsidian text-white hover:bg-vermilion font-bold">
            + Add Product
          </button>
        </div>
      </div>

      {spiked.length > 0 && (
        <div className="bg-crimson text-white border-2 border-obsidian p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] font-bold">
              AUTOMATED RETURN-RATE SPIKE ALERT • {spiked.length} SKU(S) ABOVE 20%
            </div>
            {spiked.map(it => (
              <p key={it.id} className="text-xs sm:text-sm mt-1">
                <strong>{it.name} ({it.id})</strong> spiked to <strong>{it.predictedReturnRate}%</strong> — {it.returnIssueNote || 'Sizing tightness flagged.'}
              </p>
            ))}
          </div>
          <button type="button" onClick={() => setSizeModalItem(spiked[0])} className="shrink-0 font-mono text-xs uppercase px-4 py-2 bg-white text-obsidian font-bold">
            Inspect Size Chart
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-obsidian/20 p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">AFFILIATE CLICKS</div>
          <div className="font-display font-extrabold text-3xl mt-1">{totalClicks.toLocaleString()}</div>
        </div>
        <div className="bg-white border border-obsidian/20 p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">DIRECT SALES</div>
          <div className="font-display font-extrabold text-3xl mt-1">{totalSales.toLocaleString()}</div>
        </div>
        <div className="bg-white border border-obsidian/20 p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">GROSS REVENUE</div>
          <div className="font-display font-extrabold text-3xl mt-1">${totalRevenue.toLocaleString()}</div>
        </div>
        <div className="bg-white border border-obsidian/20 p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">AVG RETURN RISK</div>
          <div className={`font-display font-extrabold text-3xl mt-1 ${Number(avgReturn) >= 18 ? 'text-crimson' : 'text-obsidian'}`}>{avgReturn}%</div>
        </div>
        <div className="bg-obsidian text-white p-4 col-span-2 lg:col-span-1">
          <div className="font-mono text-[10px] uppercase text-white/60">BOOSTED PRIORITY</div>
          <div className="font-display font-extrabold text-3xl text-vermilion mt-1">{boostedCount} / {storeItems.length}</div>
        </div>
      </div>

      <div className="bg-white border border-obsidian/20 p-4 flex flex-wrap gap-3">
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search product name or SKU ID (e.g. TG-201)..." className="flex-1 min-w-[220px] px-3 py-2 text-xs border border-hairline focus:border-obsidian outline-none" />
        <select value={catFilter} onChange={e => setCatFilter(e.target.value)} className="px-3 py-2 text-xs font-mono border border-hairline bg-white">
          <option value="all">All Categories</option>
          {['tops', 'bottoms', 'outerwear', 'shoes', 'accessories'].map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={stockFilter} onChange={e => setStockFilter(e.target.value)} className="px-3 py-2 text-xs font-mono border border-hairline bg-white">
          <option value="all">All Stock Status</option>
          <option value="in">In Stock (&gt;5)</option>
          <option value="low">Low Stock (1–5)</option>
          <option value="out">Out of Stock (0)</option>
        </select>
      </div>

      <div className="bg-white border border-obsidian/20 overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[840px]">
          <thead>
            <tr className="border-b-2 border-obsidian bg-alabaster/70 font-mono text-[10px] uppercase text-neutral-600">
              <th className="p-3.5">Product / SKU</th>
              <th className="p-3.5">Stretch &amp; Chart</th>
              <th className="p-3.5">Price &amp; Perf.</th>
              <th className="p-3.5">Stock</th>
              <th className="p-3.5">Predicted Return</th>
              <th className="p-3.5 text-right">Stylist Boost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline text-xs">
            {filtered.map(item => {
              const isSpike = item.predictedReturnRate >= 20;
              const hasRealPhoto = isRealGarmentImage(item.image);
              const hasBack = Boolean(item.backImage && isRealGarmentImage(item.backImage));
              return (
                <tr key={item.id} className={isSpike ? 'bg-crimson/[0.03]' : 'hover:bg-chalk/70'}>
                  <td className="p-3.5">
                    <div className="flex items-center gap-3">
                      <img src={item.image} alt="" className="w-14 h-14 bg-chalk border border-hairline p-1.5 object-contain shrink-0" />
                      <div>
                        <div className="font-mono text-[10px] text-neutral-500 flex flex-wrap items-center gap-1">
                          <span>{item.id}</span>
                          {item.boosted && <span className="text-vermilion font-bold">★ BOOSTED</span>}
                          {hasRealPhoto && <span className="px-1 bg-jade/15 text-jade font-bold text-[8px]">REAL UV</span>}
                          {hasBack && <span className="px-1 bg-obsidian/10 text-obsidian font-bold text-[8px]">F+B</span>}
                          {item.model3dUrl && (
                            <button
                              type="button"
                              onClick={() => setTurntableItem(item)}
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-obsidian text-white hover:bg-vermilion font-bold text-[8px] uppercase"
                            >
                              <Box className="w-2.5 h-2.5" /> 3D .GLB
                            </button>
                          )}
                        </div>
                        <div className="font-semibold text-sm">{item.name}</div>
                        <div className="text-[11px] text-neutral-500 capitalize">{item.category} • {item.color} • {item.vibe}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-3.5 font-mono text-[11px]">
                    <div>Stretch: <strong>{item.stretchPct}%</strong></div>
                    <button type="button" onClick={() => setSizeModalItem(item)} className="underline text-[10px] hover:text-vermilion mt-1">View Size Chart</button>
                  </td>
                  <td className="p-3.5 font-mono">
                    <div className="font-bold text-sm">${item.price}</div>
                    <div className="text-[10px] text-neutral-500">{item.clicks} clicks • {item.sales} sales</div>
                  </td>
                  <td className="p-3.5">
                    <div className="flex flex-col items-start gap-1">
                      <span className={`px-2 py-0.5 font-mono font-bold text-[10px] ${item.stock === 0 ? 'bg-crimson/15 text-crimson' : item.stock <= 5 ? 'bg-amberpop/15 text-amberpop' : 'bg-jade/15 text-jade'}`}>
                        {item.stock === 0 ? 'OUT OF STOCK' : item.stock <= 5 ? `LOW (${item.stock})` : `IN STOCK (${item.stock})`}
                      </span>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => handleStock(item.id, -1)} className="w-6 h-6 border border-hairline hover:border-obsidian font-mono">-</button>
                        <button type="button" onClick={() => handleStock(item.id, 5)} className="px-2 h-6 border border-hairline hover:border-obsidian font-mono text-[10px]">+5</button>
                      </div>
                    </div>
                  </td>
                  <td className="p-3.5">
                    <div className="w-36">
                      <div className="flex justify-between font-mono text-[11px] mb-1">
                        <span className={`font-bold ${isSpike ? 'text-crimson' : 'text-jade'}`}>{item.predictedReturnRate}%</span>
                        {isSpike && <span className="bg-crimson text-white text-[9px] px-1 font-bold">SPIKE</span>}
                      </div>
                      <div className="w-full h-1.5 bg-hairline">
                        <div className={`h-full ${isSpike ? 'bg-crimson' : 'bg-jade'}`} style={{ width: `${Math.min(100, item.predictedReturnRate * 2.5)}%` }} />
                      </div>
                    </div>
                  </td>
                  <td className="p-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleBoost(item)}
                      className={`font-mono text-[11px] uppercase px-3.5 py-2 border font-semibold ${
                        item.boosted ? 'bg-vermilion text-white border-vermilion' : 'bg-white border-obsidian hover:bg-obsidian hover:text-white'
                      }`}
                    >
                      {item.boosted ? '★ Boost Active' : 'Boost Priority'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 3D .GLB TURNTABLE MODAL FOR STORE PRODUCTS */}
      <GarmentTurntableModal item={turntableItem} onClose={() => setTurntableItem(null)} />

      {/* SIZE CHART INSPECTOR MODAL */}
      {sizeModalItem && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian max-w-xl w-full p-6 space-y-4">
            <div className="flex justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] text-vermilion uppercase">{sizeModalItem.id} • SIZE CHART</div>
                <h3 className="font-editorial text-2xl font-bold">{sizeModalItem.name}</h3>
              </div>
              <button type="button" onClick={() => setSizeModalItem(null)} className="text-2xl">&times;</button>
            </div>
            {sizeModalItem.returnIssueNote && (
              <div className="p-3 bg-crimson/10 border border-crimson text-xs text-crimson">{sizeModalItem.returnIssueNote}</div>
            )}
            <table className="w-full text-left font-mono text-xs border-collapse">
              <thead>
                <tr className="border-b-2 border-obsidian bg-alabaster">
                  <th className="p-2">Size</th><th className="p-2">Chest</th><th className="p-2">Waist</th><th className="p-2">Hips</th><th className="p-2">Len/Ins</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {Object.entries(sizeModalItem.sizeChart || { [sizeModalItem.sizeLabel]: sizeModalItem.dimensions }).map(([sz, d]) => (
                  <tr key={sz}>
                    <td className="p-2 font-bold">{sz}</td><td className="p-2">{d.chest ?? '—'}</td><td className="p-2">{d.waist ?? '—'}</td><td className="p-2">{d.hips ?? '—'}</td><td className="p-2">{d.inseam ?? d.length ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADD PRODUCT MODAL (Multi-View Front+Back SOD Cutout + UV/Bump Prep + Optional .GLB) */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-obsidian max-w-3xl w-full p-6 max-h-[92vh] overflow-y-auto space-y-4">
            <div className="flex justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                  PARTNER CATALOG • MULTI-VIEW 3D GARMENT DIGITIZATION
                </div>
                <h2 className="font-editorial text-3xl font-bold">Add Official Product ({store.name})</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  resetAddModal();
                }}
                className="text-2xl"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleAddProduct} className="space-y-4">
              {/* Multi-View Product Photo Upload + UV Baking */}
              <div className="p-3.5 bg-chalk border border-obsidian/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-mono text-xs uppercase px-3 py-1.5 bg-obsidian text-white hover:bg-vermilion cursor-pointer font-bold">
                      1. Front Photo *
                      <input type="file" accept="image/*" className="hidden" onChange={e => handleProductPhoto('front', e)} />
                    </label>
                    <label className="font-mono text-xs uppercase px-3 py-1.5 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer">
                      2. Back Photo (Rec.)
                      <input type="file" accept="image/*" className="hidden" onChange={e => handleProductPhoto('back', e)} />
                    </label>
                    <label className="font-mono text-[11px] uppercase px-2.5 py-1.5 border border-obsidian/40 bg-white hover:border-obsidian cursor-pointer">
                      3. Side (Opt.)
                      <input type="file" accept="image/*" className="hidden" onChange={e => handleProductPhoto('side', e)} />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={handleStoreSamplePhotos}
                    className="inline-flex items-center gap-1 font-mono text-[10px] uppercase px-2.5 py-1.5 border border-obsidian bg-white hover:bg-obsidian hover:text-white"
                  >
                    <Sparkles className="w-3 h-3 text-vermilion" /> Load Sample Front+Back
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <div className="font-mono text-[9px] uppercase text-neutral-600 mb-1">
                      {prodProcessing ? 'Segmenting...' : prodFrontImg ? '✓ Front Cutout' : 'Front Preview'}
                    </div>
                    <div className="h-28 cutout-checker border border-obsidian/30 flex items-center justify-center p-1.5">
                      <img
                        src={prodFrontImg || createGarmentSVG(garmentType, color, silhouette)}
                        alt="Front"
                        className="max-h-24 object-contain"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-[9px] uppercase text-neutral-600 mb-1">
                      {prodBackImg ? '✓ Back Cutout' : 'Back (Optional)'}
                    </div>
                    <div className="h-28 cutout-checker border border-dashed border-obsidian/30 flex items-center justify-center p-1.5">
                      {prodBackImg ? (
                        <img src={prodBackImg} alt="Back" className="max-h-24 object-contain" />
                      ) : (
                        <span className="font-mono text-[9px] text-neutral-400 text-center px-1">Auto-mirrored back if omitted</span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-[9px] uppercase text-neutral-600 mb-1 flex items-center gap-1">
                      <Layers className="w-2.5 h-2.5 text-vermilion" /> UV Atlas + Bump
                    </div>
                    <div className="h-28 bg-white border border-hairline p-1 flex flex-col justify-between gap-1">
                      {prodTexturePrep ? (
                        <>
                          <img src={prodTexturePrep.textureAtlasUrl} alt="UV Atlas" className="h-12 w-full object-cover border border-hairline" />
                          <img src={prodTexturePrep.bumpMapUrl} alt="Bump Map" className="h-12 w-full object-cover border border-hairline" />
                        </>
                      ) : (
                        <span className="m-auto font-mono text-[9px] text-neutral-400 text-center">Baked automatically on photo upload</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Free Local 1:1 .GLB Mesh + Live Preview */}
                <div className="bg-white border border-obsidian/15 p-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono text-[10px]">
                      <span className="font-bold uppercase text-obsidian">1:1 3D .GLB: </span>
                      <span className="text-neutral-500">
                        {prodReconNote || 'Generates a real textured .GLB immediately (no GPU needed) for 3D Turntable or rigid anchoring.'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!prodFrontImg || prodReconstructing}
                        onClick={handleStoreReconstruct3d}
                        className="font-mono text-[10px] uppercase px-2.5 py-1 bg-vermilion text-white hover:bg-obsidian font-bold disabled:opacity-40"
                      >
                        {prodReconstructing ? 'Building 3D...' : prodModel3dUrl ? 'Rebuild .GLB' : 'Generate Free .GLB'}
                      </button>
                      <label className="font-mono text-[10px] uppercase px-2.5 py-1 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer">
                        {prodModel3dUrl ? 'Replace .GLB' : 'Attach .GLB'}
                        <input type="file" accept=".glb" className="hidden" onChange={handleStoreGlbUpload} />
                      </label>
                    </div>
                  </div>
                  {prodModel3dUrl && (
                    <div className="border border-obsidian/30 overflow-hidden">
                      <GarmentTurntable3D model3dUrl={prodModel3dUrl} itemName={name || 'Product 3D Preview'} compact />
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Product Name *</label>
                  <input required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Sculpted Wool Trench" className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Category</label>
                  <select value={category} onChange={e => setCategory(e.target.value as GarmentCategory)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white">
                    {['tops', 'bottoms', 'outerwear', 'shoes', 'accessories'].map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Color</label>
                  <select value={color} onChange={e => setColor(e.target.value)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {Object.keys(COLOR_PALETTE).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Vibe</label>
                  <select value={vibe} onChange={e => setVibe(e.target.value as GarmentVibe)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {['minimalist', 'formal', 'streetwear', 'casual', 'avant-garde', 'smart-casual'].map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Silhouette</label>
                  <select value={silhouette} onChange={e => setSilhouette(e.target.value as GarmentSilhouette)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {['fitted', 'tailored', 'relaxed', 'oversized'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block font-mono text-[10px] uppercase mb-1">Price $</label>
                    <input type="number" min={10} value={price} onChange={e => setPrice(Number(e.target.value))} className="w-full px-2 py-2 border border-obsidian/30 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] uppercase mb-1">Stock</label>
                    <input type="number" min={0} value={stock} onChange={e => setStock(Number(e.target.value))} className="w-full px-2 py-2 border border-obsidian/30 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] uppercase mb-1">Stretch %</label>
                    <input type="number" min={0} max={40} value={stretchPct} onChange={e => setStretchPct(Number(e.target.value))} className="w-full px-2 py-2 border border-obsidian/30 font-mono text-xs" />
                  </div>
                </div>
              </div>

              <div className="border border-hairline p-3 bg-chalk">
                <div className="font-mono text-[10px] uppercase font-bold mb-2">Size Chart (cm)</div>
                <div className="grid grid-cols-4 gap-2 font-mono text-[10px]">
                  <div className="font-bold">SIZE</div><div className="font-bold">CHEST</div><div className="font-bold">WAIST</div><div className="font-bold">HIPS</div>
                  {(['S', 'M', 'L'] as const).map(sz => (
                    <React.Fragment key={sz}>
                      <div className="flex items-center font-bold">{sz}</div>
                      <input type="number" value={chart[sz].chest} onChange={e => setChart({ ...chart, [sz]: { ...chart[sz], chest: Number(e.target.value) } })} className="px-2 py-1 border bg-white" />
                      <input type="number" value={chart[sz].waist} onChange={e => setChart({ ...chart, [sz]: { ...chart[sz], waist: Number(e.target.value) } })} className="px-2 py-1 border bg-white" />
                      <input type="number" value={chart[sz].hips} onChange={e => setChart({ ...chart, [sz]: { ...chart[sz], hips: Number(e.target.value) } })} className="px-2 py-1 border bg-white" />
                    </React.Fragment>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(false);
                    resetAddModal();
                  }}
                  className="font-mono text-xs uppercase px-4 py-2 border border-obsidian"
                >
                  Cancel
                </button>
                <button type="submit" disabled={prodProcessing} className="font-mono text-xs uppercase px-6 py-2 bg-obsidian text-white hover:bg-vermilion font-bold disabled:opacity-50">
                  Publish Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
