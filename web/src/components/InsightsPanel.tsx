'use client';

import React, { useState } from 'react';
import { Sparkles, Send, Plus, ArrowRight } from 'lucide-react';
import type { ClothingItem, InsightsResponse, RankedPreset } from '@/lib/types';

interface InsightsPanelProps {
  insights: InsightsResponse | null;
  loading: boolean;
  allItems: ClothingItem[];
  presets: RankedPreset[];
  onAskInsights: (prompt: string) => void;
  onAddRecommendedItem: (itemId: string) => void;
  onLoadPreset: (presetId: string) => void;
}

const QUICK_PROMPTS = [
  'Critique this fit',
  'Make it budget / Pre-Loved',
  'Use what I already own',
  'Add a warmer layer',
];

/**
 * THE GREATEST AI — INSIGHTS (Generative AI Assistant — PRD Page 3 Wireframe)
 * Displays editorial outfit critique, conversational prompt input, and clickable
 * recommended garment cards + preset shortcut directly underneath the insight box.
 */
export default function InsightsPanel({
  insights,
  loading,
  allItems,
  presets,
  onAskInsights,
  onAddRecommendedItem,
  onLoadPreset,
}: InsightsPanelProps) {
  const [prompt, setPrompt] = useState('');

  const itemMap = new Map(allItems.map(i => [i.id, i]));
  const recItems = (insights?.recommendedItemIds || [])
    .map(id => itemMap.get(id))
    .filter((x): x is ClothingItem => Boolean(x));
  const recPreset = insights?.recommendedPresetId
    ? presets.find(p => p.id === insights.recommendedPresetId) || null
    : null;

  const submitPrompt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    onAskInsights(prompt.trim());
    setPrompt('');
  };

  return (
    <div className="bg-white border-2 border-obsidian p-4 sm:p-5 space-y-3.5">
      {/* Header matching Page 3 Wireframe ("Insight" badge + AI status) */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-hairline">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 bg-obsidian text-white px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.2em] font-bold">
            <Sparkles className="w-3 h-3 text-vermilion" />
            THE GREATEST AI • INSIGHT
          </span>
          {insights && (
            <span className="font-mono text-[9px] uppercase text-neutral-500">
              {insights.provider === 'editorial-nlg' ? 'Grounded Rules+NLG' : `Live ${insights.provider.toUpperCase()}`}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onAskInsights('Critique my current outfit and suggest the best upgrade.')}
          disabled={loading}
          className="font-mono text-[10px] uppercase tracking-wider px-2.5 py-1 border border-obsidian hover:bg-obsidian hover:text-white transition-colors disabled:opacity-50"
        >
          {loading ? 'Analyzing...' : 'Refresh Insight'}
        </button>
      </div>

      {/* Main Critique Body */}
      {loading ? (
        <div className="py-6 space-y-2.5 animate-pulse">
          <div className="h-4 bg-alabaster w-2/3" />
          <div className="h-3 bg-alabaster w-full" />
          <div className="h-3 bg-alabaster w-5/6" />
        </div>
      ) : insights ? (
        <div className="space-y-3">
          <div>
            <h3 className="font-editorial text-2xl font-bold leading-tight text-obsidian">{insights.headline}</h3>
            <p className="text-xs sm:text-sm text-neutral-700 mt-1.5 leading-relaxed">{insights.critique}</p>
          </div>

          {insights.actionItems.length > 0 && (
            <ul className="space-y-1.5 bg-chalk border border-hairline p-3 text-xs text-neutral-700">
              {insights.actionItems.map((tip, i) => (
                <li key={i} className="flex items-start gap-2 leading-snug">
                  <span className="font-mono text-[10px] font-bold text-vermilion mt-0.5">0{i + 1}</span>
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          )}

          {/* Wireframe Page 3: Recommended Garment Tiles Directly Beneath Insight */}
          {recItems.length > 0 && (
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-neutral-500 mb-2">
                AI Recommended Pieces (Click to Wear)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {recItems.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onAddRecommendedItem(item.id)}
                    className="group text-left bg-chalk border border-hairline hover:border-obsidian p-2 transition-all flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-[8px] font-mono uppercase">
                      <span className={item.source === 'wardrobe' ? 'bg-obsidian text-white px-1' : 'text-vermilion font-bold'}>
                        {item.source === 'wardrobe' ? 'UPLOADED' : item.brand}
                      </span>
                      <Plus className="w-3 h-3 opacity-50 group-hover:opacity-100 group-hover:text-vermilion" />
                    </div>
                    <div className="h-14 my-1.5 flex items-center justify-center bg-white p-1">
                      <img src={item.image} alt={item.name} className="max-h-12 object-contain garment-cutout-shadow" />
                    </div>
                    <div className="text-[10px] font-semibold leading-tight line-clamp-1">{item.name}</div>
                    <div className="font-mono text-[9px] text-neutral-500 mt-0.5">
                      {item.price === 0 ? 'Owned • $0' : `$${item.price}`}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {recPreset && (
            <button
              type="button"
              onClick={() => onLoadPreset(recPreset.id)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-obsidian text-white hover:bg-vermilion transition-colors text-left"
            >
              <div className="min-w-0">
                <div className="font-mono text-[9px] uppercase tracking-widest opacity-75">SUGGESTED PRESET</div>
                <div className="text-xs font-semibold truncate">
                  {recPreset.name} — Match {recPreset.matchScore}% (G-Score {recPreset.gScore})
                </div>
              </div>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          )}
        </div>
      ) : null}

      {/* Conversational Stylist Prompt Input + Quick Chips */}
      <div className="pt-2 border-t border-hairline space-y-2">
        <div className="flex flex-wrap gap-1">
          {QUICK_PROMPTS.map(chip => (
            <button
              key={chip}
              type="button"
              onClick={() => onAskInsights(chip)}
              className="font-mono text-[10px] px-2 py-1 bg-alabaster hover:bg-obsidian hover:text-white transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
        <form onSubmit={submitPrompt} className="flex gap-1.5">
          <input
            type="text"
            value={prompt}
            onChange={e => setPrompt(e.target.value)}
            placeholder="Ask THE GREATEST AI (e.g. 'Rooftop date under $150')..."
            className="flex-1 text-xs px-3 py-2 border border-obsidian/30 focus:border-obsidian outline-none"
          />
          <button
            type="submit"
            disabled={loading || !prompt.trim()}
            className="px-3 py-2 bg-obsidian text-white hover:bg-vermilion transition-colors disabled:opacity-40"
            title="Ask AI Stylist"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </form>
      </div>
    </div>
  );
}
