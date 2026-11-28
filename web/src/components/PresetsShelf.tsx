'use client';

import React from 'react';
import { Heart, Sparkles } from 'lucide-react';
import type { RankedPreset } from '@/lib/types';

interface PresetsShelfProps {
  presets: RankedPreset[];
  activePresetId: string | null;
  onLoadPreset: (presetId: string) => void;
  onToggleLikePreset: (presetId: string) => void;
}

/**
 * PRESETS RECOMMENDATION ENGINE SHELF (PRD Page 4 Wireframe)
 * Displays algorithmically ranked outfits combining "Uploaded" wardrobe items
 * with Official Brands (UNIQLO, ATELIER NOIR, etc.) and Pre-Loved pieces.
 * Liking a preset trains the user's SQLite taste vector and re-ranks live.
 */
export default function PresetsShelf({
  presets,
  activePresetId,
  onLoadPreset,
  onToggleLikePreset,
}: PresetsShelfProps) {
  return (
    <section className="bg-white border border-obsidian/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-hairline">
        <div>
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.22em] text-vermilion font-bold">
            <Sparkles className="w-3 h-3" />
            PRESETS • ALGORITHMIC RECOMMENDATION ENGINE
          </div>
          <p className="text-xs text-neutral-500 mt-0.5">
            Ranked live by your cm body fit, uploaded closet overlap, and liked taste signals (click ♥ to train recommendations).
          </p>
        </div>
        <span className="font-mono text-[10px] uppercase text-neutral-500">{presets.length} CURATED PRESETS</span>
      </div>

      <div className="mt-3.5 flex gap-3 overflow-x-auto pb-2 snap-x">
        {presets.map(preset => {
          const isActive = activePresetId === preset.id;
          return (
            <div
              key={preset.id}
              className={`snap-start min-w-[270px] max-w-[295px] shrink-0 border transition-all flex flex-col justify-between p-3.5 ${
                isActive ? 'border-2 border-vermilion bg-vermilion/[0.03]' : 'border-hairline bg-chalk/60 hover:border-obsidian'
              }`}
            >
              <div>
                {/* Top Match + Like Bar */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 font-mono text-[10px]">
                    <span className="px-1.5 py-0.5 bg-obsidian text-white font-bold">{preset.matchScore}% MATCH</span>
                    <span className="px-1.5 py-0.5 bg-jade/15 text-jade font-bold">G-{preset.gScore}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleLikePreset(preset.id)}
                    className={`p-1.5 border transition-colors ${
                      preset.liked
                        ? 'bg-vermilion text-white border-vermilion'
                        : 'bg-white border-hairline text-neutral-500 hover:border-obsidian hover:text-obsidian'
                    }`}
                    title={preset.liked ? 'Liked (Trained into recommendation engine)' : 'Like to personalize future presets'}
                  >
                    <Heart className={`w-3.5 h-3.5 ${preset.liked ? 'fill-current' : ''}`} />
                  </button>
                </div>

                {/* Wireframe Page 4 Garment Strip with Source Pills ("Uploaded", "UNIQLO", etc.) */}
                <div className="grid grid-cols-4 gap-1.5 my-2">
                  {preset.items.slice(0, 4).map(item => (
                    <div key={item.id} className="bg-white border border-hairline p-1.5 flex flex-col items-center">
                      <span
                        className={`text-[7px] font-mono uppercase px-1 py-0.5 truncate max-w-full leading-none mb-1 ${
                          item.source === 'wardrobe'
                            ? 'bg-obsidian text-white'
                            : item.brand === 'UNIQLO'
                              ? 'bg-[#ED1C24] text-white font-bold'
                              : item.source === 'preloved'
                                ? 'bg-vermilion/15 text-vermilion font-bold'
                                : 'bg-alabaster text-obsidian'
                        }`}
                      >
                        {item.source === 'wardrobe' ? 'Uploaded' : item.brand.split(' ')[0]}
                      </span>
                      <img src={item.image} alt={item.name} className="h-11 object-contain garment-cutout-shadow" />
                    </div>
                  ))}
                </div>

                <h3 className="font-editorial text-xl font-bold leading-tight mt-2">{preset.name}</h3>
                <p className="text-[11px] text-neutral-600 mt-1 line-clamp-2 leading-snug">{preset.tagline}</p>

                {/* Why Recommended Badges */}
                <div className="mt-2 flex flex-wrap gap-1">
                  {preset.matchReasons.slice(0, 2).map((reason, idx) => (
                    <span key={idx} className="font-mono text-[9px] px-1.5 py-0.5 bg-white border border-hairline text-neutral-600">
                      ✓ {reason}
                    </span>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => onLoadPreset(preset.id)}
                className={`mt-3 w-full py-2 font-mono text-[10px] uppercase tracking-wider font-bold transition-colors ${
                  isActive
                    ? 'bg-vermilion text-white'
                    : 'bg-obsidian text-white hover:bg-vermilion'
                }`}
              >
                {isActive ? 'Loaded on Mannequin ✓' : 'Wear Preset in 3D / Canvas'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
