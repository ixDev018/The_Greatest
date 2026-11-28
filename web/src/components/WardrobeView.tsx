'use client';

import React, { useState } from 'react';
import { Box, FlipHorizontal2, Layers, Sparkles, Tag, Trash2, Upload } from 'lucide-react';
import { COLOR_PALETTE } from '@/lib/svg-studio';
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
  SegmentResponse,
  TexturePrepResponse,
  UserAccount,
} from '@/lib/types';

interface WardrobeViewProps {
  user: UserAccount;
  items: ClothingItem[];
  onStyleItem: (itemId: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'dark' | 'success' | 'accent' | 'danger') => void;
}

export default function WardrobeView({ user, items, onStyleItem, onRefresh, onToast }: WardrobeViewProps) {
  const myItems = items.filter(i => i.source === 'wardrobe' && i.ownerId === user.id);
  const myListed = items.filter(i => i.source === 'preloved' && i.ownerId === user.id);

  // Per-card visual toggles (2D photo vs 1:1 .glb turntable, and Front vs Back photo)
  const [closetTab, setClosetTab] = useState<'owned' | 'preloved'>('owned');
  const [cardViewMode, setCardViewMode] = useState<Record<string, '2d' | '3d'>>({});
  const [cardAngle, setCardAngle] = useState<Record<string, 'front' | 'back'>>({});
  const [turntableModalItem, setTurntableModalItem] = useState<ClothingItem | null>(null);

  // Multi-view Upload & Clothe AI modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [rawFront, setRawFront] = useState<string | null>(null);
  const [frontCutout, setFrontCutout] = useState<string | null>(null);
  const [rawBack, setRawBack] = useState<string | null>(null);
  const [backCutout, setBackCutout] = useState<string | null>(null);
  const [sideCutout, setSideCutout] = useState<string | null>(null);
  const [texturePrep, setTexturePrep] = useState<TexturePrepResponse | null>(null);
  const [model3dUrl, setModel3dUrl] = useState<string | null>(null);
  const [reconStatus, setReconStatus] = useState<string | null>(null);
  const [reconstructing, setReconstructing] = useState(false);
  const [uploadingGlb, setUploadingGlb] = useState(false);

  const [tolerance, setTolerance] = useState(42);
  const [segInfo, setSegInfo] = useState<SegmentResponse | null>(null);
  const [segmenting, setSegmenting] = useState(false);

  const [name, setName] = useState('');
  const [nameWasEdited, setNameWasEdited] = useState(false);
  const [brand, setBrand] = useState('Uploaded');
  const [category, setCategory] = useState<GarmentCategory>('tops');
  const [garmentType, setGarmentType] = useState<string>('tee');
  const [color, setColor] = useState('cobalt');
  const [vibe, setVibe] = useState<GarmentVibe>('minimalist');
  const [silhouette, setSilhouette] = useState<GarmentSilhouette>('tailored');
  const [sizeLabel, setSizeLabel] = useState('S');
  const [chest, setChest] = useState(92);
  const [waist, setWaist] = useState(70);
  const [stretchPct, setStretchPct] = useState(5);

  // Sell to Pre-Loved modal state (also allows adding/upgrading Front + Back + .GLB!)
  const [sellTarget, setSellTarget] = useState<ClothingItem | null>(null);
  const [sellPrice, setSellPrice] = useState(95);
  const [sellCond, setSellCond] = useState('Like New');
  const [sellSize, setSellSize] = useState('S');
  const [sellPreviewMode, setSellPreviewMode] = useState<'2d' | '3d'>('2d');
  const [sellFrontImg, setSellFrontImg] = useState<string | null>(null);
  const [sellBackImg, setSellBackImg] = useState<string | null>(null);
  const [sellAtlasUrl, setSellAtlasUrl] = useState<string | null>(null);
  const [sellBumpUrl, setSellBumpUrl] = useState<string | null>(null);
  const [sellSwatchUrl, setSellSwatchUrl] = useState<string | null>(null);
  const [sellModel3dUrl, setSellModel3dUrl] = useState<string | null>(null);
  const [sellBusy, setSellBusy] = useState(false);

  const resetUploadModal = () => {
    setRawFront(null);
    setFrontCutout(null);
    setRawBack(null);
    setBackCutout(null);
    setSideCutout(null);
    setTexturePrep(null);
    setModel3dUrl(null);
    setReconStatus(null);
    setSegInfo(null);
    setName('');
    setNameWasEdited(false);
  };

  const makeSmartAutoName = (fileHint: string, detColor: string, detSil: string, detType: string): string => {
    const clean = fileHint.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    const isGeneric =
      !clean ||
      /^(img|dsc|pxl|photo|image|screenshot|capture|media|download|untitled|file|pic|whatsapp|snap)[\s0-9a-f]*$/i.test(clean) ||
      /^[0-9a-f\s]{6,}$/i.test(clean);
    if (!isGeneric && clean.length >= 3) {
      return clean.replace(/\b\w/g, c => c.toUpperCase());
    }
    const colorLabel = (COLOR_PALETTE[detColor]?.label || detColor).split(' ').pop() || detColor;
    const typeLabel =
      detType === 'tee'
        ? 'Crewneck Tee'
        : detType === 'trousers'
          ? 'Tailored Trousers'
          : detType === 'jeans'
            ? 'Straight Denim'
            : detType.charAt(0).toUpperCase() + detType.slice(1);
    const silLabel = detSil.charAt(0).toUpperCase() + detSil.slice(1);
    return `${silLabel} ${colorLabel} ${typeLabel}`;
  };

  const segmentSingleAngle = async (
    rawDataUrl: string,
    tol: number,
    hint = ''
  ): Promise<{ cutout: string; seg: SegmentResponse | null; dominantHex: string }> => {
    const downscaled = await downscaleImageDataUrl(rawDataUrl, 1024, false);
    const local = await clientStudioCutout(downscaled, tol, hint);
    let finalCutout = local.cutoutUrl;
    let seg: SegmentResponse | null = null;
    try {
      const res = await fetch('/api/ai/segment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: downscaled,
          tolerance: tol,
          hintName: hint,
          clientAnalysis: local.analysis,
        }),
      });
      if (res.ok) {
        seg = (await res.json()) as SegmentResponse;
        if (seg.cutoutImage && seg.cutoutImage.startsWith('data:image/') && seg.engine.includes('FastAPI')) {
          finalCutout = seg.cutoutImage;
        }
      }
    } catch {
      // Keep studio-framed local cutout & real pixel classification
    }
    if (!seg) {
      seg = {
        engine: 'Local Clothe-AI Pixel Vision',
        cutoutImage: finalCutout,
        ...local.analysis,
        stages: [
          { name: 'Salient Object Detection (SOD) + Studio Framing', status: 'done', detail: 'Tight-cropped & centered transparent studio PNG.' },
          { name: 'Silhouette Anatomy Classifier', status: 'done', detail: `Detected ${local.analysis.deepFashionClass} (${local.analysis.suggestedCategory}/${local.analysis.suggestedGarmentType}).` },
          { name: 'HSV Perceptual Color Extraction', status: 'done', detail: `Sampled ${local.analysis.dominantHex} -> ${local.analysis.suggestedColor}.` },
        ],
      };
    }
    return { cutout: finalCutout, seg, dominantHex: seg.dominantHex || local.dominantHex };
  };

  const bakeTextures = async (frontUrl: string, backUrl?: string | null) => {
    const prep = await prepareGarmentTexturesAuto(frontUrl, backUrl);
    setTexturePrep(prep);
    return prep;
  };

  const processFrontAngle = async (
    rawUrl: string,
    tol: number,
    fileHint = '',
    existingBack?: string | null,
    allowAutoName = false
  ) => {
    setSegmenting(true);
    try {
      const { cutout, seg, dominantHex } = await segmentSingleAngle(rawUrl, tol, fileHint);
      setFrontCutout(cutout);
      if (seg) {
        setSegInfo({ ...seg, dominantHex });
        setCategory(seg.suggestedCategory);
        setGarmentType(seg.suggestedGarmentType);
        if (COLOR_PALETTE[seg.suggestedColor]) setColor(seg.suggestedColor);
        setSilhouette(seg.suggestedSilhouette);
        if (allowAutoName && !nameWasEdited) {
          setName(makeSmartAutoName(fileHint, seg.suggestedColor, seg.suggestedSilhouette, seg.suggestedGarmentType));
        }
      }
      await bakeTextures(cutout, existingBack !== undefined ? existingBack : backCutout);
    } finally {
      setSegmenting(false);
    }
  };

  const processBackAngle = async (rawUrl: string, tol: number, existingFront?: string | null) => {
    setSegmenting(true);
    try {
      const { cutout } = await segmentSingleAngle(rawUrl, tol, name);
      setBackCutout(cutout);
      const frontRef = existingFront !== undefined ? existingFront : frontCutout;
      if (frontRef) {
        await bakeTextures(frontRef, cutout);
      }
    } finally {
      setSegmenting(false);
    }
  };

  const processSideAngle = async (rawUrl: string, tol: number) => {
    setSegmenting(true);
    try {
      const { cutout } = await segmentSingleAngle(rawUrl, tol, name);
      setSideCutout(cutout);
    } finally {
      setSegmenting(false);
    }
  };

  const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = ev => resolve(String(ev.target?.result || ''));
      reader.onerror = err => reject(err);
      reader.readAsDataURL(file);
    });

  const handleFrontFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await readFileAsDataUrl(file);
    setRawFront(url);
    await processFrontAngle(url, tolerance, file.name, undefined, true);
  };

  const handleBackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await readFileAsDataUrl(file);
    setRawBack(url);
    await processBackAngle(url, tolerance);
  };

  const handleSideFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await readFileAsDataUrl(file);
    await processSideAngle(url, tolerance);
  };

  const handleSampleMultiView = async () => {
    const { front, back } = createSampleFrontBackPhotos();
    setRawFront(front);
    setRawBack(back);
    setName('Vermilion Twill Studio Blazer');
    setNameWasEdited(false);
    setSegmenting(true);
    try {
      const [frontRes, backRes] = await Promise.all([
        segmentSingleAngle(front, tolerance, 'Vermilion Twill Studio Blazer'),
        segmentSingleAngle(back, tolerance, 'Vermilion Twill Studio Blazer'),
      ]);
      setFrontCutout(frontRes.cutout);
      setBackCutout(backRes.cutout);
      if (frontRes.seg) {
        setSegInfo({ ...frontRes.seg, dominantHex: frontRes.dominantHex });
        setCategory(frontRes.seg.suggestedCategory);
        setGarmentType(frontRes.seg.suggestedGarmentType);
        if (COLOR_PALETTE[frontRes.seg.suggestedColor]) setColor(frontRes.seg.suggestedColor);
        setSilhouette(frontRes.seg.suggestedSilhouette);
      }
      await bakeTextures(frontRes.cutout, backRes.cutout);
      onToast('Front + Back sample photos segmented & UV Atlas + Sobel Bump baked!', 'success');
    } finally {
      setSegmenting(false);
    }
  };

  const handleToleranceChange = async (nextTol: number) => {
    setTolerance(nextTol);
    if (!rawFront) return;
    setSegmenting(true);
    try {
      const f = await segmentSingleAngle(rawFront, nextTol, name);
      setFrontCutout(f.cutout);
      let bUrl = backCutout;
      if (rawBack) {
        const b = await segmentSingleAngle(rawBack, nextTol, name);
        bUrl = b.cutout;
        setBackCutout(b.cutout);
      }
      await bakeTextures(f.cutout, bUrl);
    } finally {
      setSegmenting(false);
    }
  };

  const uploadGlbFile = async (file: File, idSeed: string): Promise<string | null> => {
    const form = new FormData();
    form.append('file', file);
    form.append('itemId', idSeed);
    const res = await fetch('/api/models', { method: 'POST', body: form });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'GLB upload failed' }));
      onToast(err.error || 'Could not upload .glb file.', 'danger');
      return null;
    }
    const out = await res.json();
    return out.model3dUrl || null;
  };

  const handleUploadGlb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingGlb(true);
    try {
      const url = await uploadGlbFile(file, name || 'wardrobe');
      if (url) {
        setModel3dUrl(url);
        setReconStatus(`Attached local 1:1 .GLB (${file.name}).`);
        onToast('1:1 .GLB attached — ready for 3D Turntable / rigid mannequin anchoring!', 'success');
      }
    } finally {
      setUploadingGlb(false);
    }
  };

  const handleReconstruct3d = async () => {
    if (!frontCutout || reconstructing) return;
    setReconstructing(true);
    setReconStatus('Generating 1:1 3D .GLB mesh...');
    try {
      const data = await reconstructGarment3dAuto({
        frontImage: frontCutout,
        backImage: backCutout || undefined,
        sideImage: sideCutout || undefined,
        category,
        garmentType: segInfo?.suggestedGarmentType || garmentType,
        itemId: name || 'wardrobe',
      });
      if (data.available && data.model3dUrl) {
        setModel3dUrl(data.model3dUrl);
        setReconStatus(data.message);
        onToast(`1:1 3D .GLB ready (${data.triangleCount ? `${data.triangleCount.toLocaleString()} tris` : 'Turntable ready'})!`, 'success');
      } else {
        setReconStatus(data.message);
        onToast(data.message, 'dark');
      }
    } catch (err) {
      setReconStatus(`Could not build .GLB (${String(err)}). Tier 1/2 photo-textured 3D mannequin remains active.`);
    } finally {
      setReconstructing(false);
    }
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
        garmentType: segInfo?.suggestedGarmentType || garmentType,
        color,
        vibe,
        silhouette,
        sizeLabel,
        chest,
        waist,
        stretchPct,
        image: frontCutout || undefined,
        backImage: backCutout || undefined,
        sideImage: sideCutout || undefined,
        textureAtlasUrl: texturePrep?.textureAtlasUrl || undefined,
        bumpMapUrl: texturePrep?.bumpMapUrl || undefined,
        fabricSwatchUrl: texturePrep?.fabricSwatchUrl || undefined,
        textureAtlasVersion: texturePrep?.atlasVersion || 3,
        model3dUrl: model3dUrl || undefined,
        aiTagMeta: segInfo
          ? {
              deepFashionClass: segInfo.deepFashionClass,
              confidence: segInfo.confidence,
              dominantHex: texturePrep?.dominantHex || segInfo.dominantHex,
            }
          : texturePrep?.dominantHex
            ? { deepFashionClass: garmentType, confidence: 0.9, dominantHex: texturePrep.dominantHex }
            : undefined,
      }),
    });
    if (res.ok) {
      setUploadOpen(false);
      resetUploadModal();
      await onRefresh();
      onToast('Garment digitized with 3D UV textures & saved to My Closet!', 'success');
    }
  };

  // Open Sell Pre-Loved modal pre-populated with existing multi-view assets
  const openSellModal = (item: ClothingItem) => {
    setSellTarget(item);
    setSellSize(item.sizeLabel);
    setSellPrice(item.price > 0 ? item.price : 95);
    setSellFrontImg(isRealGarmentImage(item.image) ? item.image : null);
    setSellBackImg(item.backImage || null);
    setSellAtlasUrl(item.textureAtlasUrl || null);
    setSellBumpUrl(item.bumpMapUrl || null);
    setSellSwatchUrl(item.fabricSwatchUrl || null);
    setSellModel3dUrl(item.model3dUrl || null);
    setSellPreviewMode('2d');
  };

  const handleSellPhotoUpload = async (angle: 'front' | 'back', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSellBusy(true);
    try {
      const raw = await readFileAsDataUrl(file);
      const { cutout } = await segmentSingleAngle(raw, 42, sellTarget?.name || file.name);
      const nextFront = angle === 'front' ? cutout : sellFrontImg || (sellTarget && isRealGarmentImage(sellTarget.image) ? sellTarget.image : null);
      const nextBack = angle === 'back' ? cutout : sellBackImg;
      if (angle === 'front') setSellFrontImg(cutout);
      else setSellBackImg(cutout);
      if (nextFront) {
        const prep = await prepareGarmentTexturesAuto(nextFront, nextBack);
        setSellAtlasUrl(prep.textureAtlasUrl);
        setSellBumpUrl(prep.bumpMapUrl);
        setSellSwatchUrl(prep.fabricSwatchUrl || null);
      }
      onToast(`Processed ${angle.toUpperCase()} cutout & updated 3D UV texture atlas!`, 'success');
    } finally {
      setSellBusy(false);
    }
  };

  const handleSellGenerateGlb = async () => {
    if (!sellTarget || sellBusy) return;
    const frontSrc = sellFrontImg || (isRealGarmentImage(sellTarget.image) ? sellTarget.image : null);
    if (!frontSrc) {
      onToast('Upload a Front photo first to generate a 1:1 3D .GLB.', 'dark');
      return;
    }
    setSellBusy(true);
    try {
      const data = await reconstructGarment3dAuto({
        frontImage: frontSrc,
        backImage: sellBackImg || sellTarget.backImage || undefined,
        category: sellTarget.category,
        garmentType: sellTarget.garmentType,
        itemId: sellTarget.id,
      });
      if (data.available && data.model3dUrl) {
        setSellModel3dUrl(data.model3dUrl);
        setSellPreviewMode('3d');
        onToast('Generated 1:1 3D .GLB for Pre-Loved buyer turntable!', 'success');
      }
    } finally {
      setSellBusy(false);
    }
  };

  const handleSellGlbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !sellTarget) return;
    setSellBusy(true);
    try {
      const url = await uploadGlbFile(file, sellTarget.id);
      if (url) {
        setSellModel3dUrl(url);
        setSellPreviewMode('3d');
        onToast('Attached 1:1 .GLB to Pre-Loved listing!', 'success');
      }
    } finally {
      setSellBusy(false);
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
        image: sellFrontImg || undefined,
        backImage: sellBackImg || undefined,
        textureAtlasUrl: sellAtlasUrl || undefined,
        bumpMapUrl: sellBumpUrl || undefined,
        fabricSwatchUrl: sellSwatchUrl || undefined,
        textureAtlasVersion: sellAtlasUrl ? 3 : undefined,
        model3dUrl: sellModel3dUrl || undefined,
      }),
    });
    if (res.ok) {
      const targetName = sellTarget.name;
      setSellTarget(null);
      await onRefresh();
      onToast(`Listed "${targetName}" for $${sellPrice} on Pre-Loved Marketplace!`, 'accent');
    }
  };

  const handleDeleteItem = async (item: ClothingItem) => {
    const res = await fetch(`/api/items?itemId=${encodeURIComponent(item.id)}`, { method: 'DELETE' });
    if (res.ok) {
      await onRefresh();
      onToast(`Removed "${item.name}" from My Closet.`, 'dark');
    }
  };

  const handleQuickAttachGlbToCard = async (item: ClothingItem, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = await uploadGlbFile(file, item.id);
    if (!url) return;
    const res = await fetch('/api/items', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ itemId: item.id, action: 'update_media', model3dUrl: url }),
    });
    if (res.ok) {
      await onRefresh();
      setCardViewMode(prev => ({ ...prev, [item.id]: '3d' }));
      onToast(`Attached 1:1 .GLB to "${item.name}"!`, 'success');
    }
  };

  const visibleItems = closetTab === 'owned' ? myItems : myListed;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-obsidian">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">DIGITAL WARDROBE + REAL-GARMENT 3D</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">My Closet</h1>
          <p className="text-sm text-neutral-600 mt-1">
            Upload Front &amp; Back photos for free SOD cutouts, UV texture + Sobel bump baking, optional 1:1 .GLB turntable inspection, or sell Pre-Loved.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider px-5 py-3 bg-obsidian text-white hover:bg-vermilion transition-colors font-bold"
        >
          <Upload className="w-4 h-4" /> Digitize Garment (Multi-View)
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => setClosetTab('owned')}
          className={`text-left bg-white border p-4 transition-colors ${
            closetTab === 'owned' ? 'border-2 border-obsidian' : 'border-hairline hover:border-obsidian/50'
          }`}
        >
          <div className="font-mono text-[10px] uppercase text-neutral-500">OWNED PIECES</div>
          <div className="font-display font-bold text-2xl mt-1">{myItems.length}</div>
        </button>
        <div className="bg-white border border-hairline p-4">
          <div className="font-mono text-[10px] uppercase text-neutral-500">REAL PHOTO / 3D ASSETS</div>
          <div className="font-display font-bold text-2xl mt-1 text-jade">
            {myItems.filter(i => isRealGarmentImage(i.image) || i.model3dUrl).length}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setClosetTab('preloved')}
          className={`text-left bg-white border p-4 transition-colors ${
            closetTab === 'preloved' ? 'border-2 border-vermilion' : 'border-hairline hover:border-obsidian/50'
          }`}
        >
          <div className="font-mono text-[10px] uppercase text-neutral-500">MY PRE-LOVED LISTINGS</div>
          <div className="font-display font-bold text-2xl mt-1 text-vermilion">{myListed.length}</div>
        </button>
      </div>

      {visibleItems.length === 0 ? (
        <div className="bg-white border-2 border-dashed border-hairline py-16 text-center px-6">
          <div className="font-editorial text-3xl italic text-neutral-400">
            {closetTab === 'owned' ? 'Your digital closet is empty' : 'No active Pre-Loved listings yet'}
          </div>
          {closetTab === 'owned' ? (
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="mt-4 font-mono text-xs uppercase px-5 py-2.5 bg-obsidian text-white hover:bg-vermilion"
            >
              Upload First Garment
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setClosetTab('owned')}
              className="mt-4 font-mono text-xs uppercase px-5 py-2.5 bg-obsidian text-white hover:bg-vermilion"
            >
              Browse Owned Pieces to Sell
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
          {visibleItems.map(item => {
            const hasRealPhoto = isRealGarmentImage(item.image);
            const hasBack = Boolean(item.backImage && isRealGarmentImage(item.backImage));
            const hasGlb = Boolean(item.model3dUrl);
            const activeMode = hasGlb && cardViewMode[item.id] === '3d' ? '3d' : '2d';
            const showingBack = hasBack && cardAngle[item.id] === 'back';
            const displaySrc = showingBack ? item.backImage! : item.image;

            return (
              <div key={item.id} className="bg-white border border-obsidian/20 hover:border-obsidian flex flex-col justify-between transition-colors">
                <div className="p-4">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase mb-2 gap-1">
                    <span className="px-2 py-0.5 bg-alabaster">{item.category}</span>
                    <div className="flex flex-wrap justify-end gap-1">
                      {hasRealPhoto && <span className="px-1.5 py-0.5 bg-jade/15 text-jade font-bold">REAL UV</span>}
                      {hasBack && <span className="px-1.5 py-0.5 bg-obsidian/10 text-obsidian font-bold">F+B</span>}
                      {hasGlb && <span className="px-1.5 py-0.5 bg-vermilion text-white font-bold">3D .GLB</span>}
                      {item.purchasedViaPlatform && <span className="px-1.5 py-0.5 bg-jade/15 text-jade font-bold">PURCHASED</span>}
                      {item.listedForSale && <span className="px-1.5 py-0.5 bg-vermilion/15 text-vermilion font-bold">LISTED</span>}
                      {item.source === 'preloved' && <span className="px-1.5 py-0.5 bg-vermilion/15 text-vermilion font-bold">${item.price}</span>}
                    </div>
                  </div>

                  {/* Interactive 2D Photo (Front/Back) OR Live 1:1 .GLB 3D Turntable Toggle */}
                  <div className="relative border border-hairline/60 overflow-hidden">
                    {activeMode === '3d' && item.model3dUrl ? (
                      <GarmentTurntable3D
                        model3dUrl={item.model3dUrl}
                        itemName={item.name}
                        compact
                        onExpand={() => setTurntableModalItem(item)}
                      />
                    ) : (
                      <div className="h-44 cutout-checker flex items-center justify-center p-3">
                        <img
                          src={displaySrc}
                          alt={`${item.name} (${showingBack ? 'Back' : 'Front'})`}
                          className="max-h-36 object-contain garment-cutout-shadow"
                        />
                      </div>
                    )}

                    {/* Floating 2D / 3D .GLB + Front/Back Switchers */}
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 pointer-events-none">
                      {hasBack && activeMode === '2d' ? (
                        <button
                          type="button"
                          onClick={() =>
                            setCardAngle(prev => ({ ...prev, [item.id]: prev[item.id] === 'back' ? 'front' : 'back' }))
                          }
                          className="pointer-events-auto inline-flex items-center gap-1 bg-white/95 hover:bg-obsidian hover:text-white border border-obsidian/25 px-1.5 py-0.5 font-mono text-[9px] uppercase transition-colors"
                          title="Flip between Front & Back cutout"
                        >
                          <FlipHorizontal2 className="w-2.5 h-2.5" /> {showingBack ? 'Back' : 'Front'}
                        </button>
                      ) : (
                        <span />
                      )}

                      {hasGlb ? (
                        <div className="pointer-events-auto inline-flex bg-white/95 border border-obsidian/30 p-0.5">
                          <button
                            type="button"
                            onClick={() => setCardViewMode(prev => ({ ...prev, [item.id]: '2d' }))}
                            className={`px-1.5 py-0.5 font-mono text-[8px] uppercase ${
                              activeMode === '2d' ? 'bg-obsidian text-white font-bold' : 'text-neutral-600'
                            }`}
                          >
                            2D
                          </button>
                          <button
                            type="button"
                            onClick={() => setCardViewMode(prev => ({ ...prev, [item.id]: '3d' }))}
                            className={`px-1.5 py-0.5 font-mono text-[8px] uppercase ${
                              activeMode === '3d' ? 'bg-vermilion text-white font-bold' : 'text-neutral-600'
                            }`}
                          >
                            3D .GLB
                          </button>
                        </div>
                      ) : (
                        <label
                          className="pointer-events-auto inline-flex items-center gap-1 bg-white/90 hover:bg-obsidian hover:text-white border border-obsidian/20 px-1.5 py-0.5 font-mono text-[8px] uppercase cursor-pointer transition-colors"
                          title="Attach a 1:1 .glb 3D mesh for turntable / rigid mannequin rendering"
                        >
                          <Box className="w-2.5 h-2.5" /> +.GLB
                          <input
                            type="file"
                            accept=".glb"
                            className="hidden"
                            onChange={e => handleQuickAttachGlbToCard(item, e)}
                          />
                        </label>
                      )}
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2 mt-3">
                    <h3 className="font-semibold text-sm leading-snug">{item.name}</h3>
                    {item.source === 'wardrobe' && (
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        title="Delete from My Closet"
                        className="p-1 text-neutral-400 hover:text-crimson transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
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

                <div className={`grid ${item.source === 'wardrobe' ? 'grid-cols-2' : 'grid-cols-1'} border-t border-hairline`}>
                  <button
                    type="button"
                    onClick={() => onStyleItem(item.id)}
                    className={`py-2.5 text-xs font-mono uppercase hover:bg-obsidian hover:text-white transition-colors ${
                      item.source === 'wardrobe' ? 'border-r border-hairline' : ''
                    }`}
                  >
                    Wear in 3D
                  </button>
                  {item.source === 'wardrobe' && (
                    <button
                      type="button"
                      onClick={() => openSellModal(item)}
                      className="py-2.5 text-xs font-mono uppercase font-bold text-vermilion hover:bg-vermilion hover:text-white transition-colors"
                    >
                      {item.listedForSale ? 'Listed ✓' : 'Sell'}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* FULL 1:1 .GLB TURNTABLE INSPECTOR MODAL */}
      <GarmentTurntableModal item={turntableModalItem} onClose={() => setTurntableModalItem(null)} />

      {/* MULTI-VIEW UPLOAD & CLOTHE AI SEGMENTATION + UV TEXTURE PREP MODAL */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-obsidian w-full max-w-3xl max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
                  CLOTHE AI • MULTI-VIEW SOD CUTOUT + UV ATLAS / SOBEL BUMP + OPTIONAL .GLB
                </div>
                <h2 className="font-editorial text-3xl font-bold">Digitize Wardrobe Piece</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setUploadOpen(false);
                  resetUploadModal();
                }}
                className="text-2xl"
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSaveUpload} className="space-y-4">
              {/* Multi-Angle Upload Slots */}
              <div className="bg-chalk border border-obsidian/20 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="font-mono text-xs uppercase px-3.5 py-2 bg-obsidian text-white hover:bg-vermilion cursor-pointer font-bold">
                      1. Front Photo *
                      <input type="file" accept="image/*" className="hidden" onChange={handleFrontFile} />
                    </label>
                    <label className="font-mono text-xs uppercase px-3 py-2 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer">
                      2. Back Photo <span className="opacity-60">(Rec.)</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleBackFile} />
                    </label>
                    <label className="font-mono text-[11px] uppercase px-2.5 py-2 border border-obsidian/40 bg-white hover:border-obsidian cursor-pointer text-neutral-700">
                      3. Side <span className="opacity-60">(Opt.)</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleSideFile} />
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleSampleMultiView}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase px-3 py-2 border border-obsidian bg-white hover:bg-obsidian hover:text-white"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-vermilion" /> Test Front+Back Sample
                  </button>
                </div>

                {(frontCutout || backCutout || sideCutout) && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <div className="font-mono text-[9px] uppercase text-jade font-bold mb-1">
                          {segmenting ? 'Segmenting...' : '✓ Front Cutout (Studio PNG)'}
                        </div>
                        <div className="h-36 cutout-checker border border-obsidian flex items-center justify-center p-2">
                          {frontCutout && (
                            <img src={frontCutout} alt="Front cutout" className="max-h-32 object-contain garment-cutout-shadow" />
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono text-[9px] uppercase text-neutral-600 font-bold mb-1">
                          {backCutout ? '✓ Back Cutout (Studio PNG)' : 'Back Photo (Optional)'}
                        </div>
                        <div className="h-36 cutout-checker border border-dashed border-obsidian/40 flex items-center justify-center p-2">
                          {backCutout ? (
                            <img src={backCutout} alt="Back cutout" className="max-h-32 object-contain garment-cutout-shadow" />
                          ) : (
                            <span className="font-mono text-[9px] text-neutral-400 text-center px-2">
                              Auto-mirrored fabric used on mannequin back unless uploaded
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <div className="font-mono text-[9px] uppercase text-obsidian font-bold mb-1 flex items-center gap-1">
                          <Layers className="w-3 h-3 text-vermilion" /> Baked 3D UV + Bump
                        </div>
                        <div className="h-36 bg-white border border-hairline p-1.5 flex flex-col justify-between gap-1">
                          {texturePrep ? (
                            <>
                              <img
                                src={texturePrep.textureAtlasUrl}
                                alt="UV Texture Atlas"
                                className="h-[62px] w-full object-cover border border-hairline"
                                title="Combined Front + Back UV Texture Sheet (<=1024px)"
                              />
                              <img
                                src={texturePrep.bumpMapUrl}
                                alt="Sobel Bump Map"
                                className="h-[58px] w-full object-cover border border-hairline"
                                title="Derived Sobel/Luminance Height & Bump Map"
                              />
                            </>
                          ) : (
                            <div className="flex-1 flex items-center justify-center font-mono text-[9px] text-neutral-400">
                              Baking UV + Sobel Bump...
                            </div>
                          )}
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
                        onChange={e => handleToleranceChange(Number(e.target.value))}
                        className="editorial-slider"
                      />
                      <span className="font-mono text-xs w-8 text-right">{tolerance}</span>
                    </div>

                    {/* Tier 3 Free Local 1:1 .GLB Reconstruction / Attachment + Live 360° Preview */}
                    <div className="bg-white border border-obsidian/15 p-2.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[10px] font-mono">
                          <div className="font-bold uppercase text-obsidian flex items-center gap-1">
                            <Box className="w-3 h-3 text-vermilion" /> 1:1 3D .GLB Mesh (100% Free Local CPU / GPU)
                          </div>
                          <div className="text-neutral-500">
                            {reconStatus ||
                              'Generates a real textured .GLB immediately (no GPU needed) for 3D Turntable & rigid mannequin anchoring.'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!frontCutout || reconstructing}
                            onClick={handleReconstruct3d}
                            className="font-mono text-[10px] uppercase px-2.5 py-1.5 bg-vermilion text-white hover:bg-obsidian font-bold disabled:opacity-40 transition-colors"
                          >
                            {reconstructing ? 'Building 3D...' : model3dUrl ? 'Rebuild .GLB' : 'Generate Free .GLB'}
                          </button>
                          <label className="font-mono text-[10px] uppercase px-2.5 py-1.5 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer transition-colors">
                            {uploadingGlb ? 'Uploading...' : model3dUrl ? 'Replace .GLB' : 'Attach .GLB'}
                            <input type="file" accept=".glb" className="hidden" onChange={handleUploadGlb} />
                          </label>
                        </div>
                      </div>
                      {model3dUrl && (
                        <div className="border border-obsidian/30 overflow-hidden">
                          <GarmentTurntable3D model3dUrl={model3dUrl} itemName={name || 'Generated 3D Garment'} compact />
                        </div>
                      )}
                    </div>

                    {segInfo && (
                      <div className="bg-white border border-hairline p-2.5 text-[11px] space-y-1">
                        <div className="font-mono text-[9px] uppercase text-vermilion font-bold">
                          ENGINE: {segInfo.engine} • CLASS: {segInfo.deepFashionClass} ({Math.round(segInfo.confidence * 100)}%)
                        </div>
                        {segInfo.stages.map((st, idx) => (
                          <div key={idx} className="text-neutral-600">
                            ✓ <strong>{st.name}:</strong> {st.detail}
                          </div>
                        ))}
                        {texturePrep && (
                          <div className="text-jade font-mono text-[10px]">
                            ✓ <strong>3D UV &amp; Bump Prep:</strong> {texturePrep.atlasWidth}x{texturePrep.atlasHeight} atlas ({texturePrep.hasBackView ? 'Real Front+Back' : 'Front + Synthesized Back'}) + Sobel height map ready.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Garment Name *</label>
                  <input
                    required
                    value={name}
                    onChange={e => {
                      setName(e.target.value);
                      setNameWasEdited(e.target.value.trim().length > 0);
                    }}
                    placeholder="e.g. Relaxed Cobalt Crewneck Tee"
                    className="w-full px-3 py-2 border border-obsidian/30 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Label</label>
                  <input value={brand} onChange={e => setBrand(e.target.value)} className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Category</label>
                  <select
                    value={category}
                    onChange={e => {
                      const nextCat = e.target.value as GarmentCategory;
                      setCategory(nextCat);
                      const defMap: Record<GarmentCategory, string> = {
                        tops: 'tee',
                        bottoms: 'trousers',
                        outerwear: 'blazer',
                        shoes: 'boots',
                        accessories: 'bag',
                      };
                      setGarmentType(defMap[nextCat]);
                    }}
                    className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white"
                  >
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
                    {Object.keys(COLOR_PALETTE).map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Vibe</label>
                  <select value={vibe} onChange={e => setVibe(e.target.value as GarmentVibe)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {['minimalist', 'streetwear', 'formal', 'casual', 'avant-garde', 'smart-casual'].map(v => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10px] uppercase mb-1">Silhouette</label>
                  <select value={silhouette} onChange={e => setSilhouette(e.target.value as GarmentSilhouette)} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white capitalize">
                    {['fitted', 'tailored', 'relaxed', 'oversized'].map(s => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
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
                <button
                  type="button"
                  onClick={() => {
                    setUploadOpen(false);
                    resetUploadModal();
                  }}
                  className="font-mono text-xs uppercase px-4 py-2 border border-obsidian"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={segmenting}
                  className="font-mono text-xs uppercase px-5 py-2 bg-obsidian text-white hover:bg-vermilion font-bold disabled:opacity-50"
                >
                  Save to Closet
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SELL TO PRE-LOVED MODAL (With Multi-View Front+Back Upload & 1:1 .GLB Turntable Toggle!) */}
      {sellTarget && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border-2 border-obsidian w-full max-w-xl max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-obsidian">
              <div>
                <div className="inline-flex items-center gap-1 font-mono text-[10px] uppercase text-vermilion font-bold">
                  <Tag className="w-3 h-3" /> PEER-TO-PEER PRE-LOVED LISTING • MULTI-VIEW 3D
                </div>
                <h2 className="font-editorial text-3xl font-bold">Sell on Marketplace</h2>
              </div>
              <button type="button" onClick={() => setSellTarget(null)} className="text-2xl">&times;</button>
            </div>

            <form onSubmit={handleSellSubmit} className="space-y-4">
              <div className="p-3 bg-chalk border border-hairline space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-sm">{sellTarget.name}</div>
                    <div className="font-mono text-xs text-neutral-500">
                      {sellTarget.color} • {sellTarget.stretchPct}% stretch • {sellTarget.silhouette}
                    </div>
                  </div>
                  {sellModel3dUrl && (
                    <div className="inline-flex bg-white border border-obsidian p-0.5">
                      <button
                        type="button"
                        onClick={() => setSellPreviewMode('2d')}
                        className={`px-2 py-0.5 font-mono text-[9px] uppercase ${
                          sellPreviewMode === '2d' ? 'bg-obsidian text-white font-bold' : 'text-obsidian'
                        }`}
                      >
                        2D Photos
                      </button>
                      <button
                        type="button"
                        onClick={() => setSellPreviewMode('3d')}
                        className={`px-2 py-0.5 font-mono text-[9px] uppercase ${
                          sellPreviewMode === '3d' ? 'bg-vermilion text-white font-bold' : 'text-obsidian'
                        }`}
                      >
                        3D .GLB Turntable
                      </button>
                    </div>
                  )}
                </div>

                {sellPreviewMode === '3d' && sellModel3dUrl ? (
                  <GarmentTurntable3D model3dUrl={sellModel3dUrl} itemName={sellTarget.name} compact />
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-white border border-hairline p-2 space-y-1.5">
                      <div className="font-mono text-[9px] uppercase text-neutral-500">Front Photo</div>
                      <div className="h-28 cutout-checker flex items-center justify-center p-1">
                        <img src={sellFrontImg || sellTarget.image} alt="Front" className="max-h-24 object-contain" />
                      </div>
                      <label className="block text-center font-mono text-[9px] uppercase py-1 bg-obsidian text-white hover:bg-vermilion cursor-pointer">
                        {sellBusy ? 'Processing...' : 'Upload Front'}
                        <input type="file" accept="image/*" className="hidden" onChange={e => handleSellPhotoUpload('front', e)} />
                      </label>
                    </div>
                    <div className="bg-white border border-hairline p-2 space-y-1.5">
                      <div className="font-mono text-[9px] uppercase text-neutral-500">Back Photo (Rec.)</div>
                      <div className="h-28 cutout-checker flex items-center justify-center p-1">
                        {sellBackImg ? (
                          <img src={sellBackImg} alt="Back" className="max-h-24 object-contain" />
                        ) : (
                          <span className="font-mono text-[9px] text-neutral-400">No back angle yet</span>
                        )}
                      </div>
                      <label className="block text-center font-mono text-[9px] uppercase py-1 border border-obsidian hover:bg-obsidian hover:text-white cursor-pointer">
                        {sellBusy ? 'Processing...' : sellBackImg ? 'Replace Back' : 'Add Back Photo'}
                        <input type="file" accept="image/*" className="hidden" onChange={e => handleSellPhotoUpload('back', e)} />
                      </label>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[9px] text-neutral-500">
                    {sellModel3dUrl ? '✓ 1:1 .GLB ready for 360° buyer inspection' : 'Generate or attach a 1:1 .GLB for 360° buyer inspection'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={sellBusy}
                      onClick={handleSellGenerateGlb}
                      className="font-mono text-[9px] uppercase px-2.5 py-1 bg-vermilion text-white hover:bg-obsidian font-bold disabled:opacity-40"
                    >
                      {sellBusy ? 'Building...' : sellModel3dUrl ? 'Rebuild .GLB' : 'Generate Free .GLB'}
                    </button>
                    <label className="font-mono text-[9px] uppercase px-2.5 py-1 border border-obsidian bg-white hover:bg-obsidian hover:text-white cursor-pointer">
                      {sellModel3dUrl ? 'Replace .GLB' : '+ Attach .GLB'}
                      <input type="file" accept=".glb" className="hidden" onChange={handleSellGlbUpload} />
                    </label>
                  </div>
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
                <button type="button" onClick={() => setSellTarget(null)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">
                  Cancel
                </button>
                <button type="submit" disabled={sellBusy} className="font-mono text-xs uppercase px-5 py-2 bg-vermilion text-white font-bold disabled:opacity-50">
                  Publish Listing
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
