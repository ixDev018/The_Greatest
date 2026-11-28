'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Link2, SlidersHorizontal, Sparkles, Trash2, X } from 'lucide-react';
import {
  computeSmartEdgeGeometry,
  getPortCoords,
  getValidRelationsForPair,
  MODIFIER_CATALOG,
  RELATION_CATALOG,
  type HydratedEntry,
  type PortSide,
} from '@/lib/styling-graph';
import type {
  ConnectionEvaluation,
  StylingConnection,
  StylingModifier,
  StylingRelationType,
} from '@/lib/types';

export interface DraftWireState {
  sourceInstanceId: string;
  sourceSide: PortSide;
  x: number;
  y: number;
  hoverTargetId: string | null;
}

interface FlatlayConnectorLayerProps {
  artboardW: number;
  artboardH: number;
  cardW: number;
  cardH: number;
  entries: HydratedEntry[];
  livePositions: Record<string, { x: number; y: number }>;
  connections: StylingConnection[];
  diagnostics: ConnectionEvaluation[];
  activeConnectionId: string | null;
  draftWire: DraftWireState | null;
  onSelectConnection: (id: string | null) => void;
  onUpdateConnection: (
    id: string,
    patch: Partial<Pick<StylingConnection, 'relation' | 'modifiers' | 'note'>>
  ) => void;
  onFlipConnection: (id: string) => void;
  onDeleteConnection: (id: string) => void;
  onApplyQuickFix: (connId: string, fix: NonNullable<ConnectionEvaluation['quickFix']>) => void;
}

const ALL_RELATIONS = Object.keys(RELATION_CATALOG) as StylingRelationType[];

function statusStrokeColor(status?: ConnectionEvaluation['status'], active?: boolean): string {
  if (active) return '#FF3B1F';
  switch (status) {
    case 'bonus':
      return '#059669';
    case 'caution':
      return '#D97706';
    case 'conflict':
      return '#E11D48';
    default:
      return '#18181B';
  }
}

function statusBadgeClasses(status?: ConnectionEvaluation['status'], active?: boolean): string {
  if (active) {
    return 'bg-obsidian text-white border-vermilion ring-2 ring-vermilion/30 shadow-lg';
  }
  switch (status) {
    case 'bonus':
      return 'bg-white text-obsidian border-jade hover:bg-jade/5 shadow-sm';
    case 'caution':
      return 'bg-amber-50 text-amber-900 border-amberpop hover:bg-amber-100/70 shadow-sm';
    case 'conflict':
      return 'bg-rose-50 text-crimson border-crimson hover:bg-rose-100/70 shadow-sm';
    default:
      return 'bg-white text-obsidian border-obsidian/35 hover:border-obsidian shadow-sm';
  }
}

function statusDotColor(status?: ConnectionEvaluation['status']): string {
  switch (status) {
    case 'bonus':
      return 'bg-jade';
    case 'caution':
      return 'bg-amberpop';
    case 'conflict':
      return 'bg-crimson';
    default:
      return 'bg-obsidian';
  }
}

export default function FlatlayConnectorLayer({
  artboardW,
  artboardH,
  cardW,
  cardH,
  entries,
  livePositions,
  connections,
  diagnostics,
  activeConnectionId,
  draftWire,
  onSelectConnection,
  onUpdateConnection,
  onFlipConnection,
  onDeleteConnection,
  onApplyQuickFix,
}: FlatlayConnectorLayerProps) {
  const [showAllRelations, setShowAllRelations] = useState(false);

  const entryMap = useMemo(() => new Map(entries.map(e => [e.instanceId, e])), [entries]);
  const diagMap = useMemo(() => new Map(diagnostics.map(d => [d.connectionId, d])), [diagnostics]);

  const getRect = (entry: HydratedEntry) => {
    const live = livePositions[entry.instanceId];
    return {
      x: live ? live.x : entry.x,
      y: live ? live.y : entry.y,
      w: cardW,
      h: cardH,
    };
  };

  const renderedEdges = useMemo(() => {
    return connections
      .map(conn => {
        const src = entryMap.get(conn.sourceInstanceId);
        const tgt = entryMap.get(conn.targetInstanceId);
        if (!src || !tgt) return null;
        const geo = computeSmartEdgeGeometry(getRect(src), getRect(tgt));
        const diag = diagMap.get(conn.id);
        return { conn, src, tgt, geo, diag };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connections, entryMap, diagMap, livePositions, cardW, cardH]);

  // Live draft wire path while dragging from a port
  const draftPath = useMemo(() => {
    if (!draftWire) return null;
    const src = entryMap.get(draftWire.sourceInstanceId);
    if (!src) return null;
    const p0 = getPortCoords(getRect(src), draftWire.sourceSide);
    const p3 = draftWire.hoverTargetId && entryMap.get(draftWire.hoverTargetId)
      ? computeSmartEdgeGeometry(getRect(src), getRect(entryMap.get(draftWire.hoverTargetId)!))
      : null;
    if (p3) return p3.path;

    const dx = draftWire.x - p0.x;
    const dy = draftWire.y - p0.y;
    const dist = Math.hypot(dx, dy);
    const h = Math.max(28, Math.min(110, dist * 0.38));
    const nx = draftWire.sourceSide === 'right' ? 1 : draftWire.sourceSide === 'left' ? -1 : 0;
    const ny = draftWire.sourceSide === 'bottom' ? 1 : draftWire.sourceSide === 'top' ? -1 : 0;
    const c1x = p0.x + nx * h;
    const c1y = p0.y + ny * h;
    const c2x = draftWire.x - (Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) * h : 0);
    const c2y = draftWire.y - (Math.abs(dy) >= Math.abs(dx) ? Math.sign(dy) * h : 0);
    return `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${draftWire.x.toFixed(1)} ${draftWire.y.toFixed(1)}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftWire, entryMap, livePositions, cardW, cardH]);

  const activeEdge = activeConnectionId
    ? renderedEdges.find(e => e.conn.id === activeConnectionId) || null
    : null;

  const toggleModifier = (conn: StylingConnection, mod: StylingModifier) => {
    const current = conn.modifiers || [];
    const next = current.includes(mod) ? current.filter(m => m !== mod) : [...current, mod];
    onUpdateConnection(conn.id, { modifiers: next });
  };

  return (
    <>
      {/* 1. SVG CURVED CHAIN WIRES LAYER (Sits cleanly beneath cards so thumbnails never get crossed over) */}
      <svg
        width={artboardW}
        height={artboardH}
        viewBox={`0 0 ${artboardW} ${artboardH}`}
        className="absolute inset-0 pointer-events-none"
        style={{ zIndex: 6, overflow: 'visible' }}
      >
        <defs>
          {(
            [
              ['obs', '#18181B'],
              ['jade', '#059669'],
              ['amber', '#D97706'],
              ['crimson', '#E11D48'],
              ['vermilion', '#FF3B1F'],
            ] as const
          ).map(([key, fill]) => (
            <marker
              key={key}
              id={`chain-arrow-${key}`}
              viewBox="0 0 10 10"
              refX="8.2"
              refY="5"
              markerWidth="6.5"
              markerHeight="6.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.4 L 9 5 L 0 8.6 z" fill={fill} />
            </marker>
          ))}
        </defs>

        {renderedEdges.map(({ conn, geo, diag }) => {
          const isActive = conn.id === activeConnectionId;
          const stroke = statusStrokeColor(diag?.status, isActive);
          const markerKey = isActive
            ? 'vermilion'
            : diag?.status === 'bonus'
              ? 'jade'
              : diag?.status === 'caution'
                ? 'amber'
                : diag?.status === 'conflict'
                  ? 'crimson'
                  : 'obs';
          const isAccent = conn.relation === 'paired-with';

          return (
            <g key={conn.id}>
              {/* Soft outer glow for active or flagged wire */}
              {(isActive || diag?.status === 'conflict') && (
                <path
                  d={geo.path}
                  fill="none"
                  stroke={stroke}
                  strokeOpacity={0.18}
                  strokeWidth={8}
                  strokeLinecap="round"
                />
              )}
              {/* Invisible wider hit target so users can click anywhere on the chain wire */}
              <path
                d={geo.path}
                fill="none"
                stroke="transparent"
                strokeWidth={18}
                className="pointer-events-auto cursor-pointer"
                onPointerDown={e => e.stopPropagation()}
                onClick={e => {
                  e.stopPropagation();
                  setShowAllRelations(false);
                  onSelectConnection(isActive ? null : conn.id);
                }}
              />
              {/* Visible precision chain wire */}
              <path
                d={geo.path}
                fill="none"
                stroke={stroke}
                strokeWidth={isActive ? 2.6 : 2}
                strokeDasharray={isAccent ? '5 4' : isActive ? '7 3' : undefined}
                strokeLinecap="round"
                markerEnd={`url(#chain-arrow-${markerKey})`}
              />
              {/* Origin anchor dot */}
              <circle cx={geo.sx} cy={geo.sy} r={3.5} fill={stroke} />
            </g>
          );
        })}
      </svg>

      {/* 2. LIVE DRAGGING PREVIEW WIRE (Renders above cards while dragging a new link) */}
      {draftPath && (
        <svg
          width={artboardW}
          height={artboardH}
          viewBox={`0 0 ${artboardW} ${artboardH}`}
          className="absolute inset-0 pointer-events-none"
          style={{ zIndex: 95, overflow: 'visible' }}
        >
          <path
            d={draftPath}
            fill="none"
            stroke="#FF3B1F"
            strokeWidth={2.5}
            strokeDasharray="6 4"
            strokeLinecap="round"
          />
          {draftWire && (
            <circle cx={draftWire.x} cy={draftWire.y} r={5} fill="#FF3B1F" fillOpacity={0.9} />
          )}
        </svg>
      )}

      {/* 3. CONFIGURABLE IN-BETWEEN JUNCTION PILLS (Sit crisp & clickable at curve midpoints) */}
      {renderedEdges.map(({ conn, geo, diag }) => {
        const isActive = conn.id === activeConnectionId;
        const meta = RELATION_CATALOG[conn.relation];
        const mods = conn.modifiers || [];
        return (
          <div
            key={`pill-${conn.id}`}
            style={{
              left: geo.mx,
              top: geo.my,
              zIndex: isActive ? 115 : 85,
              transform: 'translate(-50%, -50%)',
            }}
            onPointerDown={e => e.stopPropagation()}
            className="absolute"
          >
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                setShowAllRelations(false);
                onSelectConnection(isActive ? null : conn.id);
              }}
              title="Click to configure this styling link"
              className={`group flex flex-col items-center px-2.5 py-1 border transition-all cursor-pointer whitespace-nowrap ${statusBadgeClasses(
                diag?.status,
                isActive
              )}`}
            >
              <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-wider leading-none">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isActive ? 'bg-vermilion' : statusDotColor(diag?.status)}`} />
                <span>{meta?.shortLabel || conn.relation}</span>
                {diag && diag.scoreDelta !== 0 && (
                  <span
                    className={`text-[8px] font-bold ${
                      isActive
                        ? 'text-vermilion'
                        : diag.scoreDelta > 0
                          ? 'text-jade'
                          : 'text-crimson'
                    }`}
                  >
                    {diag.scoreDelta > 0 ? `+${diag.scoreDelta}` : diag.scoreDelta}
                  </span>
                )}
                <SlidersHorizontal className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
              </span>
              {(mods.length > 0 || conn.note) && (
                <span
                  className={`mt-0.5 font-mono text-[8px] uppercase tracking-wide max-w-[138px] truncate ${
                    isActive ? 'text-white/75' : 'text-neutral-500'
                  }`}
                >
                  {mods.map(m => MODIFIER_CATALOG[m]?.shortLabel || m).join(' • ')}
                  {mods.length > 0 && conn.note ? ' · ' : ''}
                  {conn.note || ''}
                </span>
              )}
            </button>
          </div>
        );
      })}

      {/* 4. FLOATING IN-BETWEEN APPROACH CONFIGURATOR POPOVER */}
      {activeEdge && (() => {
        const { conn, src, tgt, geo, diag } = activeEdge;
        const validRelations = getValidRelationsForPair(src.item, tgt.item);
        const shownRelations = showAllRelations
          ? ALL_RELATIONS
          : [...new Set([...validRelations, conn.relation])];
        const meta = RELATION_CATALOG[conn.relation];
        const popW = 296;
        const popLeft = Math.max(18, Math.min(artboardW - popW - 18, geo.mx - popW / 2));
        const popTop = geo.my + 26 + 320 > artboardH ? Math.max(18, geo.my - 325) : geo.my + 24;

        return (
          <div
            style={{ left: popLeft, top: popTop, width: popW, zIndex: 130 }}
            onPointerDown={e => e.stopPropagation()}
            onClick={e => e.stopPropagation()}
            className="absolute bg-white border-2 border-obsidian shadow-2xl p-3 space-y-2.5 text-left"
          >
            {/* Header: Source -> Target + Flip + Close */}
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-hairline">
              <div className="min-w-0">
                <div className="font-mono text-[8px] uppercase tracking-[0.18em] text-vermilion font-bold flex items-center gap-1">
                  <Link2 className="w-2.5 h-2.5" /> CONFIGURE CHAIN LINK
                </div>
                <div className="text-[11px] font-semibold leading-snug mt-0.5 text-obsidian">
                  <span className="truncate">{src.item.name.split(' ').slice(0, 3).join(' ')}</span>
                  <span className="mx-1 text-vermilion font-mono">&rarr;</span>
                  <span className="truncate">{tgt.item.name.split(' ').slice(0, 3).join(' ')}</span>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onFlipConnection(conn.id)}
                  title="Reverse chain direction"
                  className="inline-flex items-center gap-1 px-1.5 py-1 border border-obsidian/25 hover:bg-obsidian hover:text-white font-mono text-[9px] uppercase transition-colors"
                >
                  <ArrowLeftRight className="w-3 h-3" /> Flip
                </button>
                <button
                  type="button"
                  onClick={() => onSelectConnection(null)}
                  className="p-1 text-neutral-400 hover:text-obsidian"
                  title="Close"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Approach Picker */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="font-mono text-[9px] uppercase tracking-wider text-neutral-500">
                  Styling Approach
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllRelations(v => !v)}
                  className="font-mono text-[9px] underline text-neutral-500 hover:text-obsidian"
                >
                  {showAllRelations ? 'Context only' : 'All approaches'}
                </button>
              </div>
              <div className="flex flex-wrap gap-1">
                {shownRelations.map(relId => {
                  const rMeta = RELATION_CATALOG[relId];
                  const selected = conn.relation === relId;
                  return (
                    <button
                      key={relId}
                      type="button"
                      onClick={() => {
                        const allowedMods = new Set(rMeta.availableModifiers);
                        const keptMods = (conn.modifiers || []).filter(m => allowedMods.has(m));
                        onUpdateConnection(conn.id, { relation: relId, modifiers: keptMods });
                      }}
                      className={`px-2 py-1 font-mono text-[9px] uppercase border transition-colors ${
                        selected
                          ? 'bg-obsidian text-white border-obsidian font-bold'
                          : 'bg-chalk border-hairline text-obsidian hover:border-obsidian'
                      }`}
                    >
                      {rMeta.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-neutral-500 mt-1.5 leading-snug">{meta.description}</p>
            </div>

            {/* Optional In-Between Detail Modifiers */}
            {meta.availableModifiers.length > 0 && (
              <div>
                <div className="font-mono text-[9px] uppercase tracking-wider text-neutral-500 mb-1">
                  In-Between Details
                </div>
                <div className="flex flex-wrap gap-1">
                  {meta.availableModifiers.map(mod => {
                    const active = (conn.modifiers || []).includes(mod);
                    return (
                      <button
                        key={mod}
                        type="button"
                        onClick={() => toggleModifier(conn, mod)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[9px] uppercase border transition-colors ${
                          active
                            ? 'bg-vermilion/10 border-vermilion text-vermilion font-bold'
                            : 'bg-white border-hairline text-neutral-600 hover:border-obsidian'
                        }`}
                      >
                        {active && <Check className="w-2.5 h-2.5" />}
                        {MODIFIER_CATALOG[mod].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Custom Styling Note */}
            <div>
              <label className="block font-mono text-[9px] uppercase tracking-wider text-neutral-500 mb-1">
                Custom Styling Note (Optional)
              </label>
              <input
                type="text"
                value={conn.note || ''}
                onChange={e => onUpdateConnection(conn.id, { note: e.target.value })}
                placeholder="e.g. 2cm white tee hem peek, pushed cuffs..."
                maxLength={60}
                className="w-full text-[11px] px-2 py-1.5 bg-chalk border border-hairline focus:border-obsidian outline-none"
              />
            </div>

            {/* Live G-Score & Physics Diagnostic */}
            {diag && (
              <div
                className={`p-2 border text-[10px] space-y-1.5 ${
                  diag.status === 'conflict'
                    ? 'bg-rose-50 border-crimson/40 text-crimson'
                    : diag.status === 'caution'
                      ? 'bg-amber-50 border-amberpop/50 text-amber-900'
                      : diag.status === 'bonus'
                        ? 'bg-emerald-50/70 border-jade/40 text-emerald-900'
                        : 'bg-chalk border-hairline text-neutral-700'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[9px] uppercase font-bold">
                  <span>{diag.label}</span>
                  <span>{diag.scoreDelta > 0 ? `+${diag.scoreDelta}` : diag.scoreDelta} G-SCORE</span>
                </div>
                <p className="leading-snug">{diag.detail}</p>
                {diag.quickFix && (
                  <button
                    type="button"
                    onClick={() => onApplyQuickFix(conn.id, diag.quickFix!)}
                    className="inline-flex items-center gap-1 px-2 py-1 bg-obsidian text-white hover:bg-vermilion font-mono text-[9px] uppercase font-bold transition-colors"
                  >
                    <Sparkles className="w-2.5 h-2.5" /> Quick Fix: {diag.quickFix.label}
                  </button>
                )}
              </div>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between pt-2 border-t border-hairline">
              <button
                type="button"
                onClick={() => onDeleteConnection(conn.id)}
                className="inline-flex items-center gap-1 font-mono text-[9px] uppercase px-2 py-1 text-crimson border border-crimson/30 hover:bg-crimson hover:text-white transition-colors"
              >
                <Trash2 className="w-3 h-3" /> Disconnect
              </button>
              <button
                type="button"
                onClick={() => onSelectConnection(null)}
                className="font-mono text-[9px] uppercase px-3 py-1 bg-obsidian text-white hover:bg-vermilion font-bold transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        );
      })()}
    </>
  );
}
