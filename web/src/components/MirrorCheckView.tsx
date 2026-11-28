'use client';

import React, { useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { MirrorCheckEntry, UserAccount } from '@/lib/types';

interface MirrorCheckViewProps {
  user: UserAccount;
  history: MirrorCheckEntry[];
  onRefresh: () => Promise<void>;
  onGoProfile: () => void;
  onToast: (msg: string, tone?: 'dark' | 'success' | 'accent' | 'danger') => void;
}

function createDemoMirrorPhoto(): string {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 480;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 480);
  grad.addColorStop(0, '#E8E6E0');
  grad.addColorStop(1, '#CFCBC2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 360, 480);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, 324, 444);
  ctx.fillStyle = '#27272A';
  ctx.beginPath(); ctx.arc(180, 90, 22, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#18181B';
  ctx.beginPath();
  ctx.moveTo(132, 124); ctx.lineTo(228, 124); ctx.lineTo(256, 225); ctx.lineTo(234, 232);
  ctx.lineTo(222, 174); ctx.lineTo(226, 268); ctx.lineTo(134, 268); ctx.lineTo(138, 174);
  ctx.lineTo(126, 232); ctx.lineTo(104, 225); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#4B4E56';
  ctx.beginPath();
  ctx.moveTo(140, 268); ctx.lineTo(220, 268); ctx.lineTo(228, 412); ctx.lineTo(188, 412);
  ctx.lineTo(180, 318); ctx.lineTo(172, 412); ctx.lineTo(132, 412); ctx.closePath(); ctx.fill();
  return c.toDataURL('image/png');
}

export default function MirrorCheckView({ user, history, onRefresh, onGoProfile, onToast }: MirrorCheckViewProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<MirrorCheckEntry | null>(null);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      setPreview(String(ev.target?.result || ''));
      setResult(null);
    };
    reader.readAsDataURL(file);
  };

  const handleScan = async () => {
    if (!preview || scanning) return;
    setScanning(true);
    try {
      await new Promise(r => setTimeout(r, 950));
      const res = await fetch('/api/ai/vton', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'mirror', userId: user.id, imageDataUrl: preview }),
      });
      if (res.ok) {
        const data = await res.json();
        setResult(data.entry);
        await onRefresh();
        onToast('Real-World Mirror Proportion Check complete!', 'success');
      }
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="pb-6 border-b border-obsidian flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">COMPUTER VISION PROPORTION CHECK</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">Real-World Mirror Check</h1>
          <p className="text-sm text-neutral-600 mt-1">
            Upload a full-length mirror selfie to inspect waistline break, 1:2 golden ratio, and trouser drape against your {user.profile.bodyShape} profile.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setPreview(createDemoMirrorPhoto());
            setResult(null);
          }}
          className="font-mono text-xs uppercase px-4 py-2.5 border border-obsidian bg-white hover:bg-obsidian hover:text-white transition-colors shrink-0"
        >
          Load Editorial Mirror Demo
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border-2 border-obsidian p-4 flex flex-col gap-4">
          <div className="relative bg-obsidian aspect-[3/4] flex items-center justify-center overflow-hidden">
            {preview ? (
              <>
                <img src={preview} alt="Mirror Selfie" className="w-full h-full object-cover" />
                {scanning && (
                  <div className="absolute inset-0 bg-obsidian/50 flex flex-col items-center justify-center text-white z-20">
                    <div className="ai-scan-beam" />
                    <div className="bg-obsidian/90 border border-vermilion px-4 py-2 font-mono text-xs uppercase">
                      Mapping 1:2 Waist Ratio...
                    </div>
                  </div>
                )}
                {result && !scanning && (
                  <div className="absolute inset-0 pointer-events-none z-10">
                    <div className="absolute left-0 right-0 border-t-2 border-dashed border-white/80 flex justify-end px-2" style={{ top: '24%' }}>
                      <span className="bg-obsidian text-white font-mono text-[9px] px-1.5 -mt-2.5">SHOULDER LINE</span>
                    </div>
                    <div className="absolute left-0 right-0 border-t-2 border-vermilion flex justify-between px-2" style={{ top: `${result.waistLinePct}%` }}>
                      <span className="bg-vermilion text-white font-mono text-[9px] px-1.5 -mt-2.5">CURRENT HEM</span>
                      <span className="bg-obsidian text-white font-mono text-[9px] px-1.5 -mt-2.5">RATIO {result.ratioLabel}</span>
                    </div>
                    <div className="absolute left-0 right-0 border-t-2 border-dashed border-jade flex justify-end px-2" style={{ top: '38%' }}>
                      <span className="bg-jade text-white font-mono text-[9px] px-1.5 -mt-2.5">IDEAL 1:2 BREAK</span>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center p-6 text-white/75">
                <ScanLine className="w-8 h-8 mx-auto mb-3 text-vermilion" />
                <div className="font-editorial text-3xl italic text-white">Full-Length Frame</div>
                <p className="text-xs mt-2">Upload a mirror selfie below or load the editorial demo.</p>
              </div>
            )}
          </div>

          <label className="block w-full text-center font-mono text-xs uppercase py-2.5 border border-dashed border-obsidian hover:bg-alabaster cursor-pointer">
            Upload Mirror Selfie
            <input type="file" accept="image/*" className="hidden" onChange={handleUpload} />
          </label>
          <button
            type="button"
            disabled={!preview || scanning}
            onClick={handleScan}
            className="w-full py-3 font-mono text-xs uppercase tracking-widest bg-vermilion text-white hover:bg-vermilion-dark font-bold disabled:bg-neutral-300 disabled:text-neutral-500"
          >
            {scanning ? 'Scanning Silhouette...' : 'Run AI Proportion Check'}
          </button>
        </div>

        <div className="lg:col-span-7 flex flex-col gap-5">
          {result ? (
            <div className="bg-white border-2 border-obsidian p-6 space-y-4">
              <div className="flex items-center justify-between pb-4 border-b border-hairline">
                <div>
                  <div className="font-mono text-[10px] uppercase text-vermilion font-bold">PROPORTION REPORT READY</div>
                  <h2 className="font-editorial text-3xl font-bold mt-0.5">{result.headline}</h2>
                </div>
                <div className="font-display font-extrabold text-3xl text-amberpop">{result.score}/100</div>
              </div>
              <div className="space-y-3">
                {result.findings.map((f, i) => (
                  <div key={i} className={`p-3.5 border-l-4 ${f.type === 'fix' ? 'border-l-vermilion bg-vermilion/[0.04]' : 'border-l-jade bg-jade/[0.04]'}`}>
                    <div className={`font-mono text-[10px] uppercase font-bold ${f.type === 'fix' ? 'text-vermilion' : 'text-jade'}`}>{f.zone}</div>
                    <p className="text-sm text-obsidian mt-1">{f.advice}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-hairline p-8">
              <div className="font-mono text-[10px] uppercase text-neutral-400">AWAITING CAPTURE</div>
              <h2 className="font-editorial text-3xl font-bold mt-1">Virtual Mirror Intelligence</h2>
              <p className="text-sm text-neutral-600 mt-2">
                Checks your real-life drape for 1:2 waistline balance, lapel/shoulder pitch, and ankle break against your {user.profile.height}cm / {user.profile.inseam}cm inseam.
              </p>
            </div>
          )}

          <div className="bg-white border border-hairline p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-mono text-xs uppercase font-bold">Saved Mirror History ({history.length})</h3>
              <button type="button" onClick={onGoProfile} className="font-mono text-[10px] uppercase underline text-crimson">
                Privacy &amp; Delete Controls
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-neutral-500">No scans stored yet. All mirror photos are deleted permanently when you clear your data in Profile.</p>
            ) : (
              <div className="space-y-2">
                {history.slice(0, 4).map(h => (
                  <div key={h.id} className="flex items-center gap-3 p-2.5 bg-chalk border border-hairline">
                    {h.thumb && <img src={h.thumb} alt="" className="w-12 h-14 object-cover border border-obsidian/20 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold truncate">{h.headline}</span>
                        <span className="font-mono font-bold">{h.score}/100</span>
                      </div>
                      <p className="text-[11px] text-neutral-600 truncate">{h.summary}</p>
                      <div className="font-mono text-[9px] text-neutral-400">{h.date}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
