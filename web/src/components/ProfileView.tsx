'use client';

import React, { useState } from 'react';
import type { UserAccount, UserProfile } from '@/lib/types';

interface ProfileViewProps {
  user: UserAccount;
  onSaveProfile: (profile: UserProfile) => Promise<void>;
  onDeleteData: () => Promise<void>;
}

export default function ProfileView({ user, onSaveProfile, onDeleteData }: ProfileViewProps) {
  const [form, setForm] = useState<UserProfile>({ ...user.profile });
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const sliderLabel =
    form.styleSlider <= 25
      ? 'Sculpted / Tight Fitted'
      : form.styleSlider <= 45
        ? 'Tailored / Clean Fitted'
        : form.styleSlider <= 65
          ? 'Balanced / Modern Drape'
          : form.styleSlider <= 85
            ? 'Relaxed / Effortless Volume'
            : 'Oversized / Streetwear Baggy';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveProfile(form);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="pb-5 border-b border-obsidian flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">ONBOARDING &amp; 3D MANNEQUIN CALIBRATION</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">Profile, Sizing &amp; Privacy</h1>
          <p className="text-sm text-neutral-600 mt-1">
            Updating your cm measurements immediately morphs your 3D Mannequin and recalculates physical stretch fit across all outfits.
          </p>
        </div>
        <div className="font-mono text-xs bg-white border border-obsidian px-3 py-2">
          {user.name} ({user.handle})
        </div>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border-2 border-obsidian p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block font-mono text-[11px] uppercase mb-1">Height (cm)</label>
            <input type="number" min={120} max={230} required value={form.height} onChange={e => setForm({ ...form, height: Number(e.target.value) })} className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm" />
          </div>
          <div>
            <label className="block font-mono text-[11px] uppercase mb-1">Weight (kg)</label>
            <input type="number" min={35} max={200} required value={form.weight} onChange={e => setForm({ ...form, weight: Number(e.target.value) })} className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm" />
          </div>
          <div>
            <label className="block font-mono text-[11px] uppercase mb-1">Body Shape</label>
            <select value={form.bodyShape} onChange={e => setForm({ ...form, bodyShape: e.target.value })} className="w-full px-3 py-2 border border-obsidian/30 text-sm bg-white">
              {['Hourglass', 'Rectangle', 'Inverted Triangle', 'Pear / Triangle', 'Apple / Oval', 'Athletic'].map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {(
            [
              ['chest', 'Chest (cm)', 60, 160],
              ['waist', 'Waist (cm)', 50, 150],
              ['hips', 'Hips (cm)', 65, 165],
              ['inseam', 'Inseam (cm)', 55, 105],
            ] as const
          ).map(([field, label, min, max]) => (
            <div key={field}>
              <label className="block font-mono text-[11px] uppercase mb-1">{label}</label>
              <input
                type="number"
                min={min}
                max={max}
                required
                value={form[field]}
                onChange={e => setForm({ ...form, [field]: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm"
              />
            </div>
          ))}
        </div>

        <div className="pt-4 border-t border-hairline">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display font-bold text-lg uppercase">Style Silhouette Preference</h2>
              <p className="text-xs text-neutral-500">Directly tunes Contextual G-Score &amp; Presets ranking.</p>
            </div>
            <span className="font-mono text-xs px-3 py-1 bg-obsidian text-white">
              {sliderLabel} ({form.styleSlider}/100)
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={form.styleSlider}
            onChange={e => setForm({ ...form, styleSlider: Number(e.target.value) })}
            className="editorial-slider"
          />
          <div className="flex justify-between font-mono text-[11px] uppercase text-neutral-500 mt-2">
            <span>0 • Tight / Fitted</span>
            <span>50 • Balanced</span>
            <span>100 • Loose / Baggy</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-hairline">
          <span className="text-xs text-neutral-500">Tip: Set Chest to <code>140</code> to test the no-size-available Stylist Tip fallback.</span>
          <button type="submit" disabled={saving} className="font-mono text-xs uppercase tracking-widest px-6 py-3 bg-obsidian text-white hover:bg-vermilion font-bold">
            {saving ? 'Saving...' : 'Save Measurements & Morph 3D'}
          </button>
        </div>
      </form>

      {/* Privacy & Data Deletion Vault */}
      <section className="bg-white border border-crimson/40 p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-crimson font-bold">DATA PRIVACY &amp; SOVEREIGNTY</div>
          <h2 className="font-editorial text-2xl font-bold mt-1">How Your Measurements &amp; Selfies Are Stored</h2>
          <p className="text-xs sm:text-sm text-neutral-600 mt-2 leading-relaxed">
            Your body metrics, taste signals, digitized closet photos, and mirror selfies are stored in your local SQLite database (<code>data/the-greatest.db</code>) and never shared with external ad trackers. Clicking delete permanently purges all personal rows, uploads, and mirror scans immediately.
          </p>
        </div>
        <button type="button" onClick={() => setConfirmOpen(true)} className="font-mono text-xs uppercase px-5 py-3 bg-crimson text-white hover:bg-red-700 font-bold">
          Permanently Delete My Data
        </button>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian max-w-md w-full p-6 space-y-4">
            <div className="font-mono text-[10px] uppercase text-crimson font-bold">IRREVERSIBLE PRIVACY ACTION</div>
            <h3 className="font-editorial text-3xl font-bold">Delete All Personal Data?</h3>
            <p className="text-sm text-neutral-600">
              This wipes your SQLite body measurements, digitized wardrobe items, mirror check selfies, taste profile, and token balance.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setConfirmOpen(false)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmOpen(false);
                  await onDeleteData();
                }}
                className="font-mono text-xs uppercase px-5 py-2 bg-crimson text-white font-bold"
              >
                Yes, Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
