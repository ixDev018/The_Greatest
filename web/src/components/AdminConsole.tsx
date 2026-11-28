'use client';

import React, { useEffect, useState } from 'react';
import { DEFAULT_RULES, evaluateOutfit } from '@/lib/gscore';
import type {
  CanvasEntry,
  ClothingItem,
  CommunityPost,
  Dispute,
  FashionRules,
  FitOfTheMonth,
  InvitedPartner,
  MarketGap,
  PartnerStore,
  UserAccount,
} from '@/lib/types';

interface AdminConsoleProps {
  activeTab: 'rules' | 'fotm' | 'moderation' | 'social' | 'predictive';
  onSetTab: (t: 'rules' | 'fotm' | 'moderation' | 'social' | 'predictive') => void;
  rules: FashionRules;
  users: UserAccount[];
  stores: PartnerStore[];
  items: ClothingItem[];
  posts: CommunityPost[];
  fitOfTheMonth: FitOfTheMonth;
  disputes: Dispute[];
  marketGaps: MarketGap[];
  invitedPartners: InvitedPartner[];
  canvasEntries: Array<CanvasEntry & { item: ClothingItem }>;
  occasion: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, tone?: 'dark' | 'success' | 'accent' | 'danger') => void;
}

export default function AdminConsole({
  activeTab,
  onSetTab,
  rules,
  users,
  stores,
  items,
  posts,
  fitOfTheMonth,
  disputes,
  marketGaps,
  invitedPartners,
  canvasEntries,
  occasion,
  onRefresh,
  onToast,
}: AdminConsoleProps) {
  const [rulesText, setRulesText] = useState(JSON.stringify(rules, null, 2));
  const [rulesError, setRulesError] = useState<string | null>(null);

  const [fotmForm, setFotmForm] = useState<FitOfTheMonth>({ ...fitOfTheMonth });
  const [acctSearch, setAcctSearch] = useState('');
  const [acctType, setAcctType] = useState<'all' | 'users' | 'stores'>('all');
  const [socialFilter, setSocialFilter] = useState<'all' | 'reported' | 'broken'>('all');
  const [gapLoc, setGapLoc] = useState('all');
  const [gapGen, setGapGen] = useState('all');
  const [gapSeas, setGapSeas] = useState('all');
  const [inviteSegment, setInviteSegment] = useState<string | null>(null);
  const [invBoutique, setInvBoutique] = useState('');
  const [invEmail, setInvEmail] = useState('');

  useEffect(() => {
    setRulesText(JSON.stringify(rules, null, 2));
  }, [rules]);

  useEffect(() => {
    setFotmForm({ ...fitOfTheMonth });
  }, [fitOfTheMonth]);

  // Live rules impact simulator
  const itemMap = new Map(items.map(i => [i.id, i]));
  const sampleEntries =
    canvasEntries.length > 0
      ? canvasEntries
      : ['TG-003', 'TG-211', 'TG-207']
          .map((id, idx) => {
            const it = itemMap.get(id);
            return it ? { instanceId: `sim-${idx}`, itemId: id, item: it, x: 0, y: 0, z: idx, selectedSize: it.sizeLabel } : null;
          })
          .filter((x): x is CanvasEntry & { item: ClothingItem } => Boolean(x));

  const liveEval = evaluateOutfit(sampleEntries, users[0].profile, canvasEntries.length > 0 ? occasion : 'formal', rules);

  const saveRulesJSON = async (overrideObj?: FashionRules) => {
    try {
      const parsed = overrideObj || (JSON.parse(rulesText) as FashionRules);
      if (!parsed.weights || !parsed.colorTheory || !parsed.occasions) {
        throw new Error('JSON must include weights, colorTheory, and occasions.');
      }
      const res = await fetch('/api/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rules: parsed }),
      });
      if (!res.ok) throw new Error('Server validation failed.');
      setRulesError(null);
      await onRefresh();
      onToast('Fashion Rules saved to SQLite — G-Score updated live!', 'success');
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : String(err));
      onToast('Invalid JSON rules — check syntax.', 'danger');
    }
  };

  const applyPresetRule = (mode: 'default' | 'fit-heavy' | 'strict-color') => {
    const next: FashionRules = JSON.parse(JSON.stringify(DEFAULT_RULES));
    if (mode === 'fit-heavy') next.weights = { technical: 0.2, contextual: 0.2, physicalFit: 0.6 };
    if (mode === 'strict-color') {
      next.weights = { technical: 0.55, contextual: 0.25, physicalFit: 0.2 };
      next.colorTheory.clashPenalty = 48;
    }
    setRulesText(JSON.stringify(next, null, 2));
    saveRulesJSON(next);
  };

  const saveFotm = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'fit_of_month', ...fotmForm }),
    });
    await onRefresh();
    onToast('Fit of the Month published to Front Page & Community!', 'success');
  };

  const adminPost = async (payload: Record<string, unknown>, msg: string) => {
    await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    await onRefresh();
    onToast(msg, 'success');
  };

  const q = acctSearch.trim().toLowerCase();
  const filteredUsers = acctType === 'stores' ? [] : users.filter(u => !q || `${u.name} ${u.handle} ${u.email}`.toLowerCase().includes(q));
  const filteredStores = acctType === 'users' ? [] : stores.filter(s => !q || `${s.name} ${s.city}`.toLowerCase().includes(q));

  const modPosts = posts.filter(p => (socialFilter === 'reported' ? p.reported : socialFilter === 'broken' ? p.brokenLink : true));
  const filteredGaps = marketGaps
    .filter(g => (gapLoc === 'all' || g.location === gapLoc) && (gapGen === 'all' || g.gender === gapGen) && (gapSeas === 'all' || g.season === gapSeas))
    .sort((a, b) => b.gapScore - a.gapScore);

  const selectedFotmPost = posts.find(p => p.id === fotmForm.postId) || posts[0];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="pb-5 border-b border-obsidian flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-vermilion">PLATFORM ARCHITECT CONSOLE</div>
          <h1 className="font-editorial text-4xl sm:text-5xl font-bold mt-1">Admin Command</h1>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['rules', 'Rules JSON'],
              ['fotm', 'Fit of Month'],
              ['moderation', `Disputes (${disputes.filter(d => d.status === 'Open').length})`],
              ['social', `Social Mod (${posts.filter(p => p.reported || p.brokenLink).length})`],
              ['predictive', 'Market Gaps'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => onSetTab(k)}
              className={`font-mono text-[11px] uppercase px-3.5 py-2 border ${
                activeTab === k ? 'bg-obsidian text-white border-obsidian font-semibold' : 'bg-white border-hairline hover:border-obsidian'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: LIVE FASHION RULES JSON EDITOR */}
      {activeTab === 'rules' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border-2 border-obsidian p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-bold text-lg uppercase">Live G-Score Fashion Rules JSON</h2>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => applyPresetRule('default')} className="font-mono text-[10px] uppercase px-2.5 py-1 border border-hairline hover:border-obsidian">Default</button>
                <button type="button" onClick={() => applyPresetRule('fit-heavy')} className="font-mono text-[10px] uppercase px-2.5 py-1 border border-hairline hover:border-obsidian">Fit-First 60%</button>
                <button type="button" onClick={() => applyPresetRule('strict-color')} className="font-mono text-[10px] uppercase px-2.5 py-1 border border-hairline hover:border-obsidian">Strict Color</button>
              </div>
            </div>
            <textarea
              rows={20}
              spellCheck={false}
              value={rulesText}
              onChange={e => setRulesText(e.target.value)}
              className="w-full font-mono text-xs bg-obsidian text-emerald-300 p-4 border border-obsidian outline-none"
            />
            {rulesError && <div className="text-xs font-mono text-crimson bg-crimson/10 border border-crimson p-2.5">{rulesError}</div>}
            <div className="flex justify-end">
              <button type="button" onClick={() => saveRulesJSON()} className="font-mono text-xs uppercase tracking-widest px-6 py-3 bg-vermilion text-white hover:bg-vermilion-dark font-bold">
                Save &amp; Apply Rules Live
              </button>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-obsidian p-5 space-y-4 h-fit">
            <div className="font-mono text-[10px] uppercase text-vermilion font-bold">REAL-TIME ENGINE MONITOR</div>
            <h3 className="font-editorial text-2xl font-bold">{canvasEntries.length > 0 ? 'Active User Canvas' : 'Stress-Test Benchmark'}</h3>
            <div className="bg-obsidian text-white p-4 flex items-center justify-between">
              <div>
                <div className="font-mono text-[10px] text-white/60">LIVE G-SCORE</div>
                <div className={`font-display font-extrabold text-4xl ${liveEval.isNotIt ? 'text-vermilion' : liveEval.canPublish ? 'text-jade' : 'text-amberpop'}`}>
                  {liveEval.score}
                </div>
              </div>
              <div className="text-right font-mono text-[11px] space-y-1">
                <div>Tech ({Math.round(rules.weights.technical * 100)}%): <strong>{liveEval.layers.technical.score}</strong></div>
                <div>Ctx ({Math.round(rules.weights.contextual * 100)}%): <strong>{liveEval.layers.contextual.score}</strong></div>
                <div>Fit ({Math.round(rules.weights.physicalFit * 100)}%): <strong>{liveEval.layers.physicalFit.score}</strong></div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs">
              {liveEval.failureReasons.slice(0, 3).map((r, i) => (
                <div key={i} className="bg-chalk p-2 border border-hairline">
                  <strong className="font-mono text-[10px]">[{r.tag}]</strong> {r.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: FIT OF THE MONTH CREATOR */}
      {activeTab === 'fotm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={saveFotm} className="lg:col-span-6 bg-white border-2 border-obsidian p-6 space-y-4">
            <h2 className="font-editorial text-3xl font-bold">Fit of the Month Creator</h2>
            <div>
              <label className="block font-mono text-[10px] uppercase mb-1">Featured Outfit</label>
              <select value={fotmForm.postId} onChange={e => setFotmForm({ ...fotmForm, postId: e.target.value })} className="w-full px-3 py-2 border border-obsidian/30 bg-white text-sm">
                {posts.map(p => <option key={p.id} value={p.id}>[{p.score} PTS] {p.title} — {p.authorHandle}</option>)}
              </select>
            </div>
            <div>
              <label className="block font-mono text-[10px] uppercase mb-1">Month / Issue Label</label>
              <input value={fotmForm.monthLabel} onChange={e => setFotmForm({ ...fotmForm, monthLabel: e.target.value })} className="w-full px-3 py-2 border border-obsidian/30 font-mono text-sm" />
            </div>
            <div>
              <label className="block font-mono text-[10px] uppercase mb-1">Headline</label>
              <input value={fotmForm.headline} onChange={e => setFotmForm({ ...fotmForm, headline: e.target.value })} className="w-full px-3 py-2 border border-obsidian/30 text-sm font-semibold" />
            </div>
            <div>
              <label className="block font-mono text-[10px] uppercase mb-1">Curator Note</label>
              <textarea rows={4} value={fotmForm.editorNote} onChange={e => setFotmForm({ ...fotmForm, editorNote: e.target.value })} className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
            </div>
            <button type="submit" className="w-full py-3 font-mono text-xs uppercase bg-obsidian text-white hover:bg-vermilion font-bold">
              Publish Fit of the Month Live
            </button>
          </form>

          <div className="lg:col-span-6 bg-obsidian text-white p-6 flex flex-col justify-between">
            <div>
              <div className="flex justify-between pb-3 border-b border-white/15">
                <span className="font-mono text-xs text-vermilion">{fotmForm.monthLabel}</span>
                {selectedFotmPost && <span className="font-display font-extrabold text-3xl text-vermilion">{selectedFotmPost.score}</span>}
              </div>
              <div className="my-5 grid grid-cols-3 gap-2">
                {(selectedFotmPost?.itemIds || []).slice(0, 6).map(id => {
                  const it = itemMap.get(id);
                  return it ? (
                    <div key={id} className="bg-white p-2 flex flex-col items-center">
                      <img src={it.image} alt="" className="w-14 h-14 object-contain" />
                      <span className="font-mono text-[9px] text-obsidian truncate w-full text-center mt-1">{it.name}</span>
                    </div>
                  ) : null;
                })}
              </div>
              <h3 className="font-editorial text-3xl font-bold">{fotmForm.headline}</h3>
              <p className="text-sm text-white/75 mt-2">{fotmForm.editorNote}</p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: ACCOUNT DIRECTORY & PEER DISPUTES */}
      {activeTab === 'moderation' && (
        <div className="space-y-6">
          <div className="bg-white border border-obsidian/20 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display font-bold text-lg uppercase">Accounts &amp; Stores Directory</h2>
              <div className="flex gap-2">
                <input value={acctSearch} onChange={e => setAcctSearch(e.target.value)} placeholder="Search users or stores..." className="px-3 py-2 text-xs border border-obsidian/30 w-52" />
                <select value={acctType} onChange={e => setAcctType(e.target.value as 'all' | 'users' | 'stores')} className="px-3 py-2 text-xs font-mono border border-obsidian/30 bg-white">
                  <option value="all">All</option>
                  <option value="users">Users</option>
                  <option value="stores">Stores</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {filteredUsers.map(u => (
                <div key={u.id} className="border border-hairline p-3.5 bg-chalk/60 flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className="bg-obsidian text-white px-1.5">USER</span>
                      <span className={u.status === 'Active' ? 'text-jade font-bold' : 'text-crimson font-bold'}>{u.status}</span>
                    </div>
                    <div className="font-semibold text-sm mt-2">{u.name} ({u.handle})</div>
                    <div className="font-mono text-[10px] text-neutral-500">⚡ {u.tokens} tokens</div>
                  </div>
                  <button type="button" onClick={() => adminPost({ action: 'toggle_user', userId: u.id }, `Updated ${u.handle} status.`)} className="mt-3 font-mono text-[10px] uppercase py-1.5 border border-obsidian/30 hover:bg-obsidian hover:text-white">
                    {u.status === 'Active' ? 'Suspend' : 'Reactivate'}
                  </button>
                </div>
              ))}
              {filteredStores.map(s => (
                <div key={s.id} className="border border-hairline p-3.5 bg-white flex flex-col justify-between">
                  <div>
                    <div className="flex justify-between font-mono text-[10px]">
                      <span className="bg-vermilion text-white px-1.5">STORE</span>
                      <span className={s.status === 'Verified' ? 'text-jade font-bold' : 'text-amberpop font-bold'}>{s.status}</span>
                    </div>
                    <div className="font-semibold text-sm mt-2">{s.name}</div>
                    <div className="font-mono text-[10px] text-neutral-500">{s.city} • {s.commissionRate}% comm.</div>
                  </div>
                  <button type="button" onClick={() => adminPost({ action: 'toggle_store', storeId: s.id }, `Updated ${s.name} status.`)} className="mt-3 font-mono text-[10px] uppercase py-1.5 border border-obsidian/30 hover:bg-obsidian hover:text-white">
                    {s.status === 'Verified' ? 'Pause Partner' : 'Verify Partner'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border-2 border-obsidian p-5 space-y-3">
            <h2 className="font-editorial text-3xl font-bold">Peer-to-Peer Disputes</h2>
            {disputes.map(d => {
              const isOpen = d.status === 'Open';
              return (
                <div key={d.id} className={`border p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${isOpen ? 'border-crimson/50 bg-crimson/[0.02]' : 'border-hairline bg-chalk'}`}>
                  <div>
                    <div className="flex flex-wrap gap-2 font-mono text-[10px]">
                      <span className="font-bold">{d.id}</span>
                      <span className={`px-2 py-0.5 text-white font-bold ${isOpen ? 'bg-crimson' : 'bg-jade'}`}>{d.status}</span>
                      <span>Escrow ${d.amount}</span>
                    </div>
                    <div className="font-semibold text-sm mt-1">{d.itemName} ({d.buyer} vs {d.seller})</div>
                    <p className="text-xs text-neutral-600">{d.reason}</p>
                  </div>
                  {isOpen && (
                    <div className="flex flex-wrap gap-2 shrink-0">
                      {['Refund Buyer', 'Release to Seller', '50/50 Split'].map(res => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => adminPost({ action: 'resolve_dispute', disputeId: d.id, resolution: res }, `Resolved ${d.id}: ${res}`)}
                          className="font-mono text-[10px] uppercase px-3 py-2 border border-obsidian hover:bg-obsidian hover:text-white font-semibold"
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: SOCIAL FEED MODERATION */}
      {activeTab === 'social' && (
        <div className="bg-white border-2 border-obsidian p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-hairline">
            <h2 className="font-editorial text-3xl font-bold">Social Feed Moderation</h2>
            <div className="flex gap-1.5">
              {(
                [
                  ['all', `All (${posts.length})`],
                  ['reported', `Reported (${posts.filter(p => p.reported).length})`],
                  ['broken', `Broken Links (${posts.filter(p => p.brokenLink).length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSocialFilter(k)}
                  className={`font-mono text-xs uppercase px-3 py-1.5 border ${
                    socialFilter === k ? 'bg-obsidian text-white border-obsidian' : 'bg-white border-hairline'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            {modPosts.map(p => (
              <div key={p.id} className="border border-hairline p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="flex gap-2 font-mono text-[10px]">
                    <span className="bg-obsidian text-white px-2">SCORE {p.score}</span>
                    <span>{p.authorHandle}</span>
                    {p.reported && <span className="bg-crimson text-white px-2 font-bold">REPORTED</span>}
                    {p.brokenLink && <span className="bg-amberpop text-white px-2 font-bold">BROKEN LINK</span>}
                  </div>
                  <div className="font-semibold text-base mt-1">{p.title}</div>
                  {p.reportReason && <div className="text-xs text-crimson mt-0.5">{p.reportReason}</div>}
                </div>
                <div className="flex gap-2 shrink-0">
                  {(p.reported || p.brokenLink) && (
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch('/api/community', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postId: p.id, action: 'approve' }) });
                        await onRefresh();
                        onToast(`Approved "${p.title}".`, 'success');
                      }}
                      className="font-mono text-[11px] uppercase px-3 py-2 bg-jade text-white font-semibold"
                    >
                      Approve
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch(`/api/community?postId=${encodeURIComponent(p.id)}`, { method: 'DELETE' });
                      await onRefresh();
                      onToast(`Removed "${p.title}".`, 'danger');
                    }}
                    className="font-mono text-[11px] uppercase px-3 py-2 border border-crimson text-crimson hover:bg-crimson hover:text-white font-semibold"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: PREDICTIVE MARKET INVENTORY GAPS */}
      {activeTab === 'predictive' && (
        <div className="space-y-6">
          <div className="bg-white border-2 border-obsidian p-6 space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-hairline">
              <div>
                <div className="font-mono text-[10px] uppercase text-vermilion font-bold">PREDICTIVE MERCHANDISING</div>
                <h2 className="font-editorial text-3xl font-bold">Market Inventory Gaps</h2>
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={gapLoc} onChange={e => setGapLoc(e.target.value)} className="font-mono text-xs border border-obsidian px-3 py-2 bg-white">
                  <option value="all">All Locations</option>
                  {[...new Set(marketGaps.map(g => g.location))].map(l => <option key={l} value={l}>{l}</option>)}
                </select>
                <select value={gapGen} onChange={e => setGapGen(e.target.value)} className="font-mono text-xs border border-obsidian px-3 py-2 bg-white">
                  <option value="all">All Genders</option>
                  {[...new Set(marketGaps.map(g => g.gender))].map(g => <option key={g} value={g}>{g}</option>)}
                </select>
                <select value={gapSeas} onChange={e => setGapSeas(e.target.value)} className="font-mono text-xs border border-obsidian px-3 py-2 bg-white">
                  <option value="all">All Seasons</option>
                  {[...new Set(marketGaps.map(g => g.season))].map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
            </div>

            <div className="space-y-4">
              {filteredGaps.map(g => (
                <div key={g.id} className="border border-hairline p-4 bg-chalk/60 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-base">{g.segment}</span>
                        <span className="font-mono text-[10px] px-2 py-0.5 bg-vermilion text-white font-bold">GAP +{g.gapScore}%</span>
                      </div>
                      <div className="font-mono text-[11px] text-neutral-500">
                        {g.location} • {g.gender} • {g.season} • Est. {g.estMonthlyGMV}/mo
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInviteSegment(g.segment)}
                      className="font-mono text-[11px] uppercase px-4 py-2 bg-obsidian text-white hover:bg-vermilion font-semibold shrink-0"
                    >
                      + Invite Boutique Partner
                    </button>
                  </div>
                  <div className="space-y-1 font-mono text-[10px]">
                    <div className="flex items-center gap-2">
                      <span className="w-16 text-neutral-500">DEMAND</span>
                      <div className="flex-1 h-3 bg-hairline"><div className="h-full bg-obsidian" style={{ width: `${g.demand}%` }} /></div>
                      <span className="w-8 text-right font-bold">{g.demand}%</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-16 text-neutral-500">SUPPLY</span>
                      <div className="flex-1 h-3 bg-hairline flex">
                        <div className="h-full bg-jade" style={{ width: `${g.supply}%` }} />
                        <div className="h-full bg-vermilion/80" style={{ width: `${Math.max(0, g.demand - g.supply)}%` }} />
                      </div>
                      <span className="w-8 text-right font-bold text-jade">{g.supply}%</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white border border-obsidian/20 p-5">
            <h3 className="font-mono text-xs uppercase font-bold mb-3">Invited Boutique Partners ({invitedPartners.length})</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {invitedPartners.map(inv => (
                <div key={inv.id} className="p-3 bg-chalk border border-hairline">
                  <div className="flex justify-between font-mono text-[10px]">
                    <span className="text-jade font-bold">✓ {inv.status}</span>
                    <span className="text-neutral-400">{inv.sentAt}</span>
                  </div>
                  <div className="font-semibold text-sm mt-1">{inv.boutique}</div>
                  <div className="font-mono text-[10px] text-neutral-500">{inv.email}</div>
                  <div className="text-[11px] text-vermilion mt-1 truncate">Gap: {inv.segment}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {inviteSegment && (
        <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4">
          <div className="bg-white border-2 border-obsidian max-w-md w-full p-6 space-y-4">
            <h3 className="font-editorial text-3xl font-bold">Invite Boutique Partner</h3>
            <form
              onSubmit={async e => {
                e.preventDefault();
                await adminPost({ action: 'invite_partner', boutique: invBoutique, email: invEmail, segment: inviteSegment }, `Invitation sent to ${invBoutique}!`);
                setInviteSegment(null);
                setInvBoutique('');
                setInvEmail('');
              }}
              className="space-y-3"
            >
              <div>
                <label className="block font-mono text-[10px] uppercase mb-1">Market Gap</label>
                <input readOnly value={inviteSegment} className="w-full px-3 py-2 bg-chalk border border-hairline font-mono text-xs" />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase mb-1">Boutique Name *</label>
                <input required value={invBoutique} onChange={e => setInvBoutique(e.target.value)} placeholder="e.g. Atelier Solis" className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase mb-1">Partner Email *</label>
                <input type="email" required value={invEmail} onChange={e => setInvEmail(e.target.value)} placeholder="buyers@boutique.com" className="w-full px-3 py-2 border border-obsidian/30 text-sm" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInviteSegment(null)} className="font-mono text-xs uppercase px-4 py-2 border border-obsidian">Cancel</button>
                <button type="submit" className="font-mono text-xs uppercase px-5 py-2 bg-obsidian text-white hover:bg-vermilion font-bold">Send Invite</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
