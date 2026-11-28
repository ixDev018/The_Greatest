'use client';

import React, { useState } from 'react';
import { Upload, Sparkles, Tag } from 'lucide-react';
import { COLOR_PALETTE } from '@/lib/svg-studio';
import type { ClothingItem, GarmentCategory, GarmentSilhouette, GarmentVibe, SegmentResponse, UserAccount } from '@/lib/types';

interface WardrobeViewProps {
  user: UserAccount;
  items: ClothingItem[];
  onStyleItem: (itemId: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'dark' | 'success' | 'accent' | 'danger') => void;
}

function createSampleUploadPhoto(): string {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 360;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#EFECE6';
  ctx.fillRect(0, 0, 320, 360);
  ctx.fillStyle = '#FF3B1F';
  ctx.strokeStyle = '#18181B';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(95, 72); ctx.lineTo(135, 56); ctx.lineTo(160, 82); ctx.lineTo(185, 56); ctx.lineTo(225, 72);
  ctx.lineTo(272, 184); ctx.lineTo(234, 196); ctx.lineTo(214, 132); ctx.lineTo(216, 294);
  ctx.lineTo(104, 294); ctx.lineTo(106, 132); ctx.lineTo(86, 196); ctx.lineTo(48, 184);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  return c.toDataURL('image/png');
}

function clientCutout(dataUrl: string, tolerance: number): Promise<string> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 380 / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);
      const idata = ctx.getImageData(0, 0, w, h);
      const d = idata.data;
      const corners = [0, (w - 1) * 4, (h - 1) * w * 4, ((h - 1) * w + (w - 1)) * 4];
      let br = 0, bg = 0, bb = 0;
      corners.forEach(i => { br += d[i]; bg += d[i + 1]; bb += d[i + 2]; });
      br /= 4; bg /= 4; bb /= 4;
      const visited = new Uint8Array(w * h);
      const q = new Int32Array(w * h);
      let head = 0, tail = 0;
      const dist = (p: number) => {
        const i = p * 4;
        return Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
      };
      const push = (x: number, y: number) => {
        const p = y * w + x;
        if (!visited[p] && dist(p) <= tolerance * 1.45) {
          visited[p] = 1;
          q[tail++] = p;
        }
      };
      for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
      for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
      while (head < tail) {
        const p = q[head++];
        const x = p % w;
        const y = (p - x) / w;
        const dd = dist(p);
        d[p * 4 + 3] = dd < tolerance ? 0 : Math.round(d[p * 4 + 3] * Math.min(1, (dd - tolerance) / (tolerance * 0.45)));
        if (x > 0) push(x - 1, y);
        if (x < w - 1) push(x + 1, y);
        if (y > 0) push(x, y - 1);
        if (y < h - 1) push(x, y + 1);
      }
      ctx.putImageData(idata, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.src = dataUrl;
  });
}

export default function WardrobeView({ user, items, onStyleItem, onRefresh, onToast }: WardrobeViewProps) {
  const myItems = items.filter(i => i.source === 'wardrobe' && i.ownerId === user.id);
  const myListed = items.filter(i => i.source === 'preloved' && i.ownerId === user.id);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [rawImg, setRawImg] = useState<string | null>(null);
  const [cutoutImg, setCutoutImg] = useState<string | null>(null);
  const [tolerance, setTolerance] = useState(42);
  const [segInfo, setSegInfo] = useState<SegmentResponse | null>(null);
  const [segmenting, setSegmenting] = useState(false);

  const [name, setName] = useState('');
  const [brand, setBrand] = useState('Uploaded');
  const [category, setCategory] = useState<GarmentCategory>('outerwear');
  const [color, setColor] = useState('vermilion');
  const [vibe, setVibe] = useState<GarmentVibe>('minimalist');
  const [silhouette, setSilhouette] = useState<GarmentSilhouette>('tailored');
  const [sizeLabel, setSizeLabel] = useState('S');
  const [chest, setChest] = useState(92);
  const [waist, setWaist] = useState(70);
  const [stretchPct, setStretchPct] = useState(5);

  const [sellTarget, setSellTarget] = useState<ClothingItem | null>(null);
  const [sellPrice, setSellPrice] = useState(95);
  const [sellCond, setSellCond] = useState('Like New');
  const [sellSize, setSellSize] = useState('S');

  const runClotheAiSegmentation = async (dataUrl: string, tol: number, hint = '') => {
    setSegmenting(true);
    try {
      const localClean = await clientCutout(dataUrl, tol);
      setCutoutImg(localClean);
      const res = await fetch('/api/ai/segment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl: dataUrl, tolerance: tol, hintName: hint || name }),
      });
      if (res.ok) {
        const seg = (await res.json()) as SegmentResponse;
        setSegInfo(seg);
        if (seg.cutoutImage && seg.cutoutImage.startsWith('data:image/png') && seg.engine.includes('FastAPI')) {
          setCutoutImg(seg.cutoutImage);
        }
        setCategory(seg.suggestedCategory);
        if (COLOR_PALETTE[seg.suggestedColor]) setColor(seg.suggestedColor);
        setSilhouette(seg.suggestedSilhouette);
      }
    } finally {
      setSegmenting(false);
    }
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!name) setName(file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '));
    const reader = new FileReader();
    reader.onload = ev => {
      const url = String(ev.target?.result || '');
      setRawImg(url);
      runClotheAiSegmentation(url, tolerance, file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleSample = () => {
    const url = createSampleUploadPhoto();
    setRawImg(url);
    setName('Vermilion Cropped Studio Blazer');
    runClotheAiSegmentation(url, tolerance, 'Vermilion Cropped Studio Blazer');
    onToast('Sample photo segmented with Clothe AI SOD + DeepFashion2!', 'success');
  };

  const handleSaveUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const res = await fetch('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'wardrobe_upload',
        userId: user.id,
        name,
        brand,
        category,
        garmentType: segInfo?.suggestedGarmentType,
        color,
        vibe,
        silhouette,
        sizeLabel,
        chest,
        waist,
        stretchPct,
        image: cutoutImg || undefined,
        aiTagMeta: segInfo
          ? { deepFashionClass: segInfo.deepFashionClass, confidence: segInfo.confidence, dominantHex: segInfo.dominantHex }
          : undefined,
      }),
    });
    if (res.ok) {
      setUploadOpen(false);
      setRawImg(null);
      setCutoutImg(null);
      setSegInfo(null);
      setName('');
      await onRefresh();
      onToast('Garment digitized & saved to SQLite Digital Wardrobe!', 'success');
    }
  };

  const handleSellSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellTarget) return;
    const res = await fetch('/api/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'sell_preloved',
        userId: user.id,
        itemId: sellTarget.id,
        price: sellPrice,
        condition: sellCond,
        sizeLabel: sellSize,
      }),
    });
    if (res.ok) {
      const targetName = sellTarget.name;
      setSellTarget(null);
      await onRefresh();
      onToast(`Listed "${targetName}" for $${sellPrice} on Pre-Loved Marketplace!`, 'accent');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-obsidian">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">DIGITAL WARDROBE + CLOTHE AI</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">My Closet</h1>
          <p className="text-sm text-neutral-600 mt-1">
            Upload garments for Salient Object Detection (background removal) &amp; DeepFashion2 auto-tagging, or sell pieces peer-to-peer.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider px-5 py-3 bg-obsidian text-white hover:bg-vermilion transition-colors font-bold"
        >
          <Upload className="w-4 h-4" /> Digitize Garment (Clothe AI)
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="bg-white border border-hairline p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">OWNED PIECES</div>
          <div className="font-display font-bold text-2xl mt-1">{myItems.length}</div>
        </div>
        <div className="bg-white border border-hairline p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">AUTO-IMPORTED PURCHASES</div>
          <div className="font-display font-bold text-2xl mt-1">{myItems.filter(i => i.purchasedViaPlatform).length}</div>
        </div>
        <div className="bg-white border border-hairline p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">LISTED ON PRE-LOVED</div>
          <div className="font-display font-bold text-2xl mt-1 text-vermilion">{myListed.length}</div>
        </div>
      </div>

      {myItems.length === 0 ? (
        <div className="bg-white border-2 border-dashed border-hairline py-16 text-center px-6">
          <div className="font-editorial text-3xl italic text-neutral-400">Your digital closet is empty</div>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="mt-4 font-mono text-xs uppercase px-5 py-2.5 bg-obsidian text-white hover:bg-vermilion"
          >
            Upload First Garment
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {myItems.map(item => (
            <div key={item.id} className="bg-white border border-obsidian/20 hover:border-obsidian flex flex-col justify-between transition-colors">
              <div className="p-4">
                <div className="flex items-center justify-between text-[10px] font-mono uppercase mb-2">
                  <span className="px-2 py-0.5 bg-alabaster">{item.category}</span>
                  <div className="flex gap-1">
                    {item.purchasedViaPlatform && <span className="px-1.5 py-0.5 bg-jade/15 text-jade font-bold">PURCHASED</span>}
                    {item.listedForSale && <span className="px-1.5 py-0.5 bg-vermilion/15 text-vermilion font-bold">LISTED</span>}
                  </div>
                </div>
                <div className="h-44 cutout-checker flex items-center justify-center p-3 border border-hairline/60">
                  <img src={item.image} alt={item.name} className="max-h-36 object-contain garment-cutout-shadow" />
                </div>
                <h3 className="font-semibold text-sm mt-3">{item.name}</h3>
                <div className="font-mono text-[11px] text-neutral-500 mt-1 capitalize">
                  {item.brand} • {item.color} • {item.vibe}
                </div>
                <div className="font-mono text-[10px] text-neutral-400 mt-0.5">
                  SZ {item.sizeLabel} • {item.stretchPct}% stretch • {item.silhouette}
                </div>
                {item.aiTagMeta && (
                  <div className="mt-1.5 font-mono text-[9px] text-jade">
                    ✦ DeepFashion2: {item.aiTagMeta.deepFashionClass} ({Math.round(item.aiTagMeta.confidence * 100)}%)
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 border-t border-hairline">
                <button
                  type="button"
                  onClick={() => onStyleItem(item.id)}
                  className="py-2.5 text-xs font-mono uppercase hover:bg-obsidian hover:text-white transition-colors border-r border-hairline"
                >
                  Wear in 3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSellTarget(item);
                    setSellSize(item.sizeLabel);
                  }}
                  className="py-2.5 text-xs font-mono uppercase font-bold text-vermilion hover:bg-vermilion hover:text-white transition-colors"
                >
                  {item.listedForSale ? 'Listed ✓' : 'Sell'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* UPLOAD & CLOTHE AI SEGMENTATION MODAL */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-obsidian w-full max-w-2xl max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                  CLOTHE AI • SOD BACKGROUND CUTOUT + DEEPFASHION2 TAGGER
                </div>
                <h2 className="font-editorial text-3xl font-bold">Digitize Wardrobe Piece</h2>
              </div>
              <button type="button" onClick={() => setUploadOpen(false)} className="text-2xl">&times;</button>
            </div>

            <form onSubmit={handleSaveUpload} className="space-y-4">
              <div className="bg-chalk border border-obsidian/20 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-mono text-xs uppercase px-3.5 py-2 bg-obsidian text-white hover:bg-vermilion cursor-pointer">
                    Choose Garment Photo
                    <input type="file" accept="image/*" className="hidden" onChange={handleFile} />
                  </label>
                  <button
                    type="button"
                    onClick={handleSample}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase px-3 py-2 border border-obsidian bg-white hover:bg-obsidian hover:text-white"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Test Clothe AI with Sample Photo
                  </button>
                </div>

                {rawImg && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="font-mono text-[9px] uppercase text-neutral-500 mb-1">Original Input</div>
                        <div className="h-36 bg-white border border-hairline flex items-center justify-center p-2">
                          <img src={rawImg} alt="" className="max-h-32 object-contain" />
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[9px] uppercase text-jade font-bold mb-1">
                          {segmenting ? 'Segmenting...' : '✓ Isolated Transparent Cutout'}
                        </div>
                        <div className="h-36 cutout-checker border border-obsidian flex items-center justify-center p-2">
                          {cutoutImg && <img src={cutoutImg} alt="" className="max-h-32 object-contain garment-cutout-shadow" />}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[10px] uppercase shrink-0">SOD Tolerance</span>
                      <input
                        type="range"
                        min={15}
                        max={95}
                        value={tolerance}
                        onChange={e => {
                          const v = Number(e.target.value);
                          setTolerance(v);
                          if (rawImg) runClotheAiSegmentation(rawImg, v);
                        }}
                        className="editorial-slider"
                      />
                      <span className="font-mono text-xs w-8 text-right">{tolerance}</span>
                    </div>
                    {segInfo && (
                      <div className="bg-white border border-hairline p-2.5 text-[11px] space-y-1">
                        <div className="font-mono text-[9px] uppercase text-vermilion font-bold">
                          ENGINE: {segInfo.engine} • CLASS: {segInfo.deepFashionClass} ({Math.round(segInfo.confidence * 100)}%)
                        </div>
                        {segInfo.stages.map((st, idx) => (
                          <div key={idx} className="text-neutral-600">✓ <strong>{st.name}:</strong> {st.detail}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Garment Name *</label>
                  <input required value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Cropped Studio Blazer" className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Label</label>
                  <input value={brand} onChange={e => setBrand(e.target.value)} className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Category</label>
                  <select value={category} onChange={e => setCategory(e.target.value as GarmentCategory)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white">
                    <option value="tops">Tops</option>
                    <option value="bottoms">Bottoms</option>
                    <option value="outerwear">Outerwear</option>
                    <option value="shoes">Shoes</option>
                    <option value="accessories">Accessories</option>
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
                    {['minimalist', 'streetwear', 'formal', 'casual', 'avant-garde', 'smart-casual'].map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Silhouette</label>
                  <select value={silhouette} onChange={e => setSilhouette(e.target.value as GarmentSilhouette)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {['fitted', 'tailored', 'relaxed', 'oversized'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2.5">
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Size</label>
                  <input value={sizeLabel} onChange={e => setSizeLabel(e.target.value)} className="w-full px-2 py-1.5 border border-obsidian/30 font-mono text-xs" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Chest cm</label>
                  <input type="number" value={chest} onChange={e => setChest(Number(e.target.value))} className="w-full px-2 py-1.5 border border-obsidian/30 font-mono text-xs" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Waist cm</label>
                  <input type="number" value={waist} onChange={e => setWaist(Number(e.target.value))} className="w-full px-2 py-1.5 border border-obsidian/30 font-mono text-xs" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Stretch %</label>
                  <input type="number" value={stretchPct} onChange={e => setStretchPct(Number(e.target.value))} className="w-full px-2 py-1.5 border border-obsidian/30 font-mono text-xs" />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-hairline">
                <button type="button" onClick={() => setUploadOpen(false)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
                <button type="submit" className="font-mono text-xs uppercase px-5 py-2 bg-obsidian text-white hover:bg-vermilion font-bold">Save to Closet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SELL TO PRE-LOVED MODAL */}
      {sellTarget && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-vermilion font-bold">
                  <Tag className="w-3 h-3" /> PEER-TO-PEER PRE-LOVED LISTING
                </div>
                <h2 className="font-editorial text-3xl font-bold">Sell on Marketplace</h2>
              </div>
              <button type="button" onClick={() => setSellTarget(null)} className="text-2xl">&times;</button>
            </div>
            <form onSubmit={handleSellSubmit} className="space-y-4">
              <div className="flex items-center gap-3 p-3 bg-chalk border border-hairline">
                <img src={sellTarget.image} alt="" className="w-16 h-16 bg-white p-1 object-contain" />
                <div>
                  <div className="font-semibold text-sm">{sellTarget.name}</div>
                  <div className="font-mono text-xs text-neutral-500">{sellTarget.color} • {sellTarget.stretchPct}% stretch</div>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Price ($)</label>
                  <input type="number" min={5} required value={sellPrice} onChange={e => setSellPrice(Number(e.target.value))} className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Condition</label>
                  <select value={sellCond} onChange={e => setSellCond(e.target.value)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white">
                    <option value="New with Tags">New with Tags</option>
                    <option value="Like New">Like New</option>
                    <option value="Gently Worn">Gently Worn</option>
                    <option value="Vintage">Vintage</option>
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Size</label>
                  <input required value={sellSize} onChange={e => setSellSize(e.target.value)} className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setSellTarget(null)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
                <button type="submit" className="font-mono text-xs uppercase px-5 py-2 bg-vermilion text-white font-bold">Publish Listing</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
