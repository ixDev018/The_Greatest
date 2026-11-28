import type {
  CanvasEntry,
  ClothingItem,
  GarmentCategory,
  SerializedStylingConnection,
  StylingConnection,
  StylingModifier,
  StylingRelationType,
} from './types';

export type HydratedEntry = CanvasEntry & { item: ClothingItem };

export interface RelationMeta {
  id: StylingRelationType;
  label: string;
  shortLabel: string;
  group: 'layering' | 'waistline' | 'footwear' | 'accent';
  description: string;
  isStackingOrder: boolean;
  availableModifiers: StylingModifier[];
}

export const RELATION_CATALOG: Record<StylingRelationType, RelationMeta> = {
  'on-top-of': {
    id: 'on-top-of',
    label: 'On Top Of',
    shortLabel: 'ON TOP OF',
    group: 'layering',
    description: 'Closed full layer worn directly over the base piece.',
    isStackingOrder: true,
    availableModifiers: ['hem-peek', 'collar-peek', 'cuff-peek', 'sleeves-pushed'],
  },
  'worn-open-over': {
    id: 'worn-open-over',
    label: 'Open Over',
    shortLabel: 'OPEN OVER',
    group: 'layering',
    description: 'Unbuttoned or unzipped outer frame revealing the inner column.',
    isStackingOrder: true,
    availableModifiers: ['sleeves-rolled', 'cuff-peek', 'collar-peek'],
  },
  'draped-over': {
    id: 'draped-over',
    label: 'Draped Over Shoulders',
    shortLabel: 'DRAPED OVER',
    group: 'layering',
    description: 'Worn loosely across the shoulders — zero chest tightness friction.',
    isStackingOrder: true,
    availableModifiers: ['knotted-front'],
  },
  'tied-at-waist': {
    id: 'tied-at-waist',
    label: 'Tied at Waist',
    shortLabel: 'TIED WAIST',
    group: 'layering',
    description: 'Knotted around the waist to add texture and define the waistline.',
    isStackingOrder: false,
    availableModifiers: ['knotted-front'],
  },
  'tucked-into': {
    id: 'tucked-into',
    label: 'Full Tuck',
    shortLabel: 'FULL TUCK',
    group: 'waistline',
    description: 'Cleanly tucked inside the waistband to lock in a 1:2 golden ratio.',
    isStackingOrder: false,
    availableModifiers: ['bloused-out'],
  },
  'french-tuck': {
    id: 'french-tuck',
    label: 'French Tuck',
    shortLabel: 'FRENCH TUCK',
    group: 'waistline',
    description: 'Front-only casual tuck that reveals the waistline without bulk.',
    isStackingOrder: false,
    availableModifiers: ['bloused-out'],
  },
  'untucked-over': {
    id: 'untucked-over',
    label: 'Untucked Over',
    shortLabel: 'UNTUCKED',
    group: 'waistline',
    description: 'Hem drapes freely over the waistband for a relaxed vertical line.',
    isStackingOrder: false,
    availableModifiers: ['hem-peek'],
  },
  'belted-over': {
    id: 'belted-over',
    label: 'Belted Over',
    shortLabel: 'BELTED OVER',
    group: 'accent',
    description: 'Cinches waist directly over the connected garment or waistband.',
    isStackingOrder: false,
    availableModifiers: ['color-echo'],
  },
  'cuffed-above': {
    id: 'cuffed-above',
    label: 'Cuffed Above',
    shortLabel: 'CUFFED ABOVE',
    group: 'footwear',
    description: 'Hem rolled or cropped cleanly above footwear — resolves long inseams.',
    isStackingOrder: false,
    availableModifiers: [],
  },
  'tucked-into-boots': {
    id: 'tucked-into-boots',
    label: 'Tucked Into Boots',
    shortLabel: 'INTO BOOTS',
    group: 'footwear',
    description: 'Tapered lower hem tucked inside boot shaft for a clean silhouette.',
    isStackingOrder: false,
    availableModifiers: [],
  },
  'draped-over-shoe': {
    id: 'draped-over-shoe',
    label: 'Full Break Over',
    shortLabel: 'FULL BREAK',
    group: 'footwear',
    description: 'Relaxed or wide trouser hem pooling cleanly over the shoe vamp.',
    isStackingOrder: false,
    availableModifiers: [],
  },
  'paired-with': {
    id: 'paired-with',
    label: 'Paired / Accent With',
    shortLabel: 'ACCENT WITH',
    group: 'accent',
    description: 'Intentional editorial pairing, crossbody carry, or color echo.',
    isStackingOrder: false,
    availableModifiers: ['color-echo', 'crossbody'],
  },
};

export const MODIFIER_CATALOG: Record<StylingModifier, { label: string; shortLabel: string }> = {
  'hem-peek': { label: 'Hem Peek', shortLabel: 'HEM PEEK' },
  'collar-peek': { label: 'Collar Peek', shortLabel: 'COLLAR PEEK' },
  'cuff-peek': { label: 'Cuff Peek', shortLabel: 'CUFF PEEK' },
  'sleeves-pushed': { label: 'Sleeves Pushed', shortLabel: 'PUSHED' },
  'sleeves-rolled': { label: 'Sleeves Rolled', shortLabel: 'ROLLED' },
  'knotted-front': { label: 'Knotted Front', shortLabel: 'KNOTTED' },
  'bloused-out': { label: 'Bloused Out', shortLabel: 'BLOUSED' },
  crossbody: { label: 'Crossbody Carry', shortLabel: 'CROSSBODY' },
  'color-echo': { label: 'Color Echo', shortLabel: 'COLOR ECHO' },
};

const STACKING_RELATIONS = new Set<StylingRelationType>(['on-top-of', 'worn-open-over', 'draped-over']);

export function isStackingRelation(rel: StylingRelationType): boolean {
  return STACKING_RELATIONS.has(rel);
}

/**
 * Returns the set of canvas instanceIds participating in at least one valid chain link.
 * Only garments in this set are displayed on the 3D Mannequin.
 */
export function getConnectedInstanceIds(
  entries: Pick<CanvasEntry, 'instanceId'>[],
  connections: StylingConnection[]
): Set<string> {
  const validIds = new Set(entries.map(e => e.instanceId));
  const connected = new Set<string>();
  for (const conn of connections) {
    if (
      conn.sourceInstanceId !== conn.targetInstanceId &&
      validIds.has(conn.sourceInstanceId) &&
      validIds.has(conn.targetInstanceId)
    ) {
      connected.add(conn.sourceInstanceId);
      connected.add(conn.targetInstanceId);
    }
  }
  return connected;
}

/**
 * Context-aware valid approaches for a directed pair (source -> target).
 */
export function getValidRelationsForPair(source: ClothingItem, target: ClothingItem): StylingRelationType[] {
  const sCat = source.category;
  const tCat = target.category;

  if (sCat === 'outerwear' && (tCat === 'tops' || tCat === 'outerwear')) {
    return ['worn-open-over', 'on-top-of', 'draped-over', 'tied-at-waist'];
  }

  if (sCat === 'tops' && tCat === 'tops') {
    const out: StylingRelationType[] = ['on-top-of'];
    if (source.garmentType === 'shirt' || source.garmentType === 'hoodie') {
      out.push('worn-open-over');
    }
    if (source.garmentType === 'knit' || source.garmentType === 'shirt' || source.garmentType === 'hoodie') {
      out.push('draped-over', 'tied-at-waist');
    } else {
      out.push('draped-over');
    }
    return out;
  }

  if (sCat === 'tops' && tCat === 'outerwear') {
    // Allow unconventional editorial layering (e.g. knit draped over blazer or worn over)
    return ['draped-over', 'on-top-of', 'tied-at-waist'];
  }

  if (sCat === 'tops' && tCat === 'bottoms') {
    if (source.garmentType === 'hoodie') {
      return ['untucked-over', 'french-tuck', 'tucked-into', 'tied-at-waist'];
    }
    if (source.silhouette === 'fitted' || source.garmentType === 'shirt') {
      return ['tucked-into', 'french-tuck', 'untucked-over', 'tied-at-waist'];
    }
    return ['french-tuck', 'tucked-into', 'untucked-over', 'tied-at-waist'];
  }

  if (sCat === 'outerwear' && tCat === 'bottoms') {
    return ['untucked-over', 'tied-at-waist', 'paired-with'];
  }

  if (sCat === 'bottoms' && tCat === 'shoes') {
    if (target.garmentType === 'boots') {
      return ['tucked-into-boots', 'cuffed-above', 'draped-over-shoe'];
    }
    if (source.silhouette === 'oversized') {
      return ['draped-over-shoe', 'cuffed-above'];
    }
    return ['cuffed-above', 'draped-over-shoe', 'tucked-into-boots'];
  }

  if (sCat === 'accessories') {
    if (source.garmentType === 'belt' && (tCat === 'outerwear' || tCat === 'tops' || tCat === 'bottoms')) {
      return ['belted-over', 'paired-with'];
    }
    return ['paired-with'];
  }

  if (tCat === 'accessories') {
    return ['paired-with'];
  }

  return ['paired-with'];
}

/**
 * When a user connects A -> B, checks if the natural fashion direction should be preserved
 * or auto-flipped (e.g., dragging from Shoes -> Bottoms naturally means Bottoms -> Shoes,
 * whereas Tops -> Tops strictly honors the user's exact drag direction).
 */
export function resolveInitialConnection(
  source: HydratedEntry,
  target: HydratedEntry
): {
  sourceInstanceId: string;
  targetInstanceId: string;
  relation: StylingRelationType;
  modifiers: StylingModifier[];
} {
  const sCat = source.item.category;
  const tCat = target.item.category;

  const shouldFlip =
    (sCat === 'bottoms' && (tCat === 'tops' || tCat === 'outerwear')) ||
    (sCat === 'shoes' && tCat === 'bottoms') ||
    (tCat === 'accessories' && source.item.category !== 'accessories' && target.item.garmentType === 'belt');

  const actualSource = shouldFlip ? target : source;
  const actualTarget = shouldFlip ? source : target;

  const valid = getValidRelationsForPair(actualSource.item, actualTarget.item);
  const relation = valid[0] || 'paired-with';

  const modifiers: StylingModifier[] = [];
  if (relation === 'on-top-of' && actualTarget.item.garmentType === 'tee') {
    modifiers.push('hem-peek');
  } else if (relation === 'on-top-of' && actualTarget.item.garmentType === 'shirt') {
    modifiers.push('collar-peek');
  } else if (relation === 'paired-with' && actualSource.item.color === actualTarget.item.color) {
    modifiers.push('color-echo');
  }

  return {
    sourceInstanceId: actualSource.instanceId,
    targetInstanceId: actualTarget.instanceId,
    relation,
    modifiers,
  };
}

/**
 * DFS cycle guard for physical stacking relations (on-top-of, worn-open-over, draped-over).
 * Prevents physically impossible loops such as A over B over A.
 */
export function wouldCreateLayerCycle(
  connections: StylingConnection[],
  sourceInstanceId: string,
  targetInstanceId: string,
  relation: StylingRelationType,
  ignoreConnectionId?: string
): boolean {
  if (sourceInstanceId === targetInstanceId) return true;
  if (!isStackingRelation(relation)) return false;

  const adj = new Map<string, string[]>();
  const addEdge = (u: string, v: string) => {
    const arr = adj.get(u) || [];
    arr.push(v);
    adj.set(u, arr);
  };

  for (const c of connections) {
    if (ignoreConnectionId && c.id === ignoreConnectionId) continue;
    if (isStackingRelation(c.relation)) {
      addEdge(c.sourceInstanceId, c.targetInstanceId);
    }
  }
  addEdge(sourceInstanceId, targetInstanceId);

  // Check if targetInstanceId can reach sourceInstanceId
  const visited = new Set<string>();
  const stack = [targetInstanceId];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === sourceInstanceId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of adj.get(curr) || []) {
      stack.push(next);
    }
  }
  return false;
}

export interface UpperLayerNode {
  entry: HydratedEntry;
  layerIndex: number; // 0 = innermost base, increasing outward
  badge: string;
  wearMode: 'base' | 'layered-closed' | 'layered-open' | 'draped-shoulders' | 'tied-waist';
  modifiers: StylingModifier[];
  peekFromAbove: { hemPeek: boolean; collarPeek: boolean; cuffPeek: boolean };
  tuckMode: 'none' | 'full' | 'french' | 'untucked';
}

export interface StylingGraphSummary {
  upperStack: UpperLayerNode[]; // Ordered innermost -> outermost (excluding tied-at-waist / draped which sit at end)
  drapedLayers: UpperLayerNode[];
  waistTiedLayers: UpperLayerNode[];
  bottomHemModes: Record<string, { mode: 'default' | 'cuffed' | 'into-boots' | 'full-break'; modifiers: StylingModifier[] }>;
  beltTargets: Record<string, { targetInstanceId: string; targetCategory: GarmentCategory; modifiers: StylingModifier[] }>;
  bagModes: Record<string, 'handheld' | 'crossbody'>;
  cardBadges: Record<string, string>;
}

function defaultUpperWeight(item: ClothingItem): number {
  if (item.category === 'outerwear') {
    if (item.garmentType === 'trench') return 50;
    if (item.garmentType === 'blazer') return 44;
    return 40;
  }
  if (item.garmentType === 'hoodie') return 30;
  if (item.garmentType === 'knit') return 25;
  if (item.garmentType === 'shirt') return 18;
  return 10; // tee / base
}

/**
 * Computes topological layering order, tuck modes, cuff modes, belt targets, and card badges
 * shared across 2D Flatlay, G-Score, 3D Mannequin, AI Insights, and VTON.
 */
export function computeStylingGraphSummary(
  entries: HydratedEntry[],
  connections: StylingConnection[]
): StylingGraphSummary {
  const entryMap = new Map(entries.map(e => [e.instanceId, e]));
  const upperEntries = entries.filter(e => e.item.category === 'tops' || e.item.category === 'outerwear');

  // Identify draped & waist-tied upper pieces first
  const drapedIds = new Set<string>();
  const waistTiedIds = new Set<string>();
  const openOverIds = new Set<string>();
  const closedOverIds = new Set<string>();
  const modMap = new Map<string, Set<StylingModifier>>();
  const peekBelowMap = new Map<string, { hemPeek: boolean; collarPeek: boolean; cuffPeek: boolean }>();
  const tuckMap = new Map<string, 'none' | 'full' | 'french' | 'untucked'>();

  const bottomHemModes: StylingGraphSummary['bottomHemModes'] = {};
  const beltTargets: StylingGraphSummary['beltTargets'] = {};
  const bagModes: StylingGraphSummary['bagModes'] = {};

  const addMod = (id: string, mods?: StylingModifier[]) => {
    if (!mods?.length) return;
    const set = modMap.get(id) || new Set<StylingModifier>();
    mods.forEach(m => set.add(m));
    modMap.set(id, set);
  };

  for (const conn of connections) {
    const src = entryMap.get(conn.sourceInstanceId);
    const tgt = entryMap.get(conn.targetInstanceId);
    if (!src || !tgt) continue;

    addMod(conn.sourceInstanceId, conn.modifiers);

    if (conn.relation === 'draped-over') {
      drapedIds.add(conn.sourceInstanceId);
    } else if (conn.relation === 'tied-at-waist') {
      waistTiedIds.add(conn.sourceInstanceId);
    } else if (conn.relation === 'worn-open-over') {
      openOverIds.add(conn.sourceInstanceId);
    } else if (conn.relation === 'on-top-of') {
      closedOverIds.add(conn.sourceInstanceId);
      const prevPeek = peekBelowMap.get(conn.targetInstanceId) || { hemPeek: false, collarPeek: false, cuffPeek: false };
      const mods = conn.modifiers || [];
      peekBelowMap.set(conn.targetInstanceId, {
        hemPeek: prevPeek.hemPeek || mods.includes('hem-peek'),
        collarPeek: prevPeek.collarPeek || mods.includes('collar-peek'),
        cuffPeek: prevPeek.cuffPeek || mods.includes('cuff-peek'),
      });
    } else if (conn.relation === 'tucked-into') {
      tuckMap.set(conn.sourceInstanceId, 'full');
    } else if (conn.relation === 'french-tuck') {
      tuckMap.set(conn.sourceInstanceId, 'french');
    } else if (conn.relation === 'untucked-over') {
      tuckMap.set(conn.sourceInstanceId, 'untucked');
    } else if (conn.relation === 'cuffed-above') {
      bottomHemModes[conn.sourceInstanceId] = { mode: 'cuffed', modifiers: conn.modifiers || [] };
    } else if (conn.relation === 'tucked-into-boots') {
      bottomHemModes[conn.sourceInstanceId] = { mode: 'into-boots', modifiers: conn.modifiers || [] };
    } else if (conn.relation === 'draped-over-shoe') {
      bottomHemModes[conn.sourceInstanceId] = { mode: 'full-break', modifiers: conn.modifiers || [] };
    } else if (conn.relation === 'belted-over') {
      beltTargets[conn.sourceInstanceId] = {
        targetInstanceId: conn.targetInstanceId,
        targetCategory: tgt.item.category,
        modifiers: conn.modifiers || [],
      };
    } else if (conn.relation === 'paired-with' && src.item.garmentType === 'bag') {
      if ((conn.modifiers || []).includes('crossbody')) {
        bagModes[conn.sourceInstanceId] = 'crossbody';
      }
    }
  }

  // Topological sort for torso-worn upper pieces (innermost -> outermost)
  // Edge direction in UI: outer --(on-top-of / worn-open-over)--> inner.
  // So inner must appear BEFORE outer in `upperStack`!
  const torsoEntries = upperEntries.filter(e => !drapedIds.has(e.instanceId) && !waistTiedIds.has(e.instanceId));
  const torsoIds = new Set(torsoEntries.map(e => e.instanceId));

  const inDegree = new Map<string, number>();
  const outerOf = new Map<string, string[]>(); // inner -> [outers]
  torsoEntries.forEach(e => {
    inDegree.set(e.instanceId, 0);
    outerOf.set(e.instanceId, []);
  });

  for (const conn of connections) {
    if (
      (conn.relation === 'on-top-of' || conn.relation === 'worn-open-over') &&
      torsoIds.has(conn.sourceInstanceId) &&
      torsoIds.has(conn.targetInstanceId)
    ) {
      // target is INNER, source is OUTER
      outerOf.get(conn.targetInstanceId)!.push(conn.sourceInstanceId);
      inDegree.set(conn.sourceInstanceId, (inDegree.get(conn.sourceInstanceId) || 0) + 1);
    }
  }

  // Kahn's algorithm with natural garment-weight tie-breaking (tee < shirt < knit < hoodie < blazer < trench)
  const ready = torsoEntries
    .filter(e => (inDegree.get(e.instanceId) || 0) === 0)
    .sort((a, b) => defaultUpperWeight(a.item) - defaultUpperWeight(b.item));

  const orderedTorso: HydratedEntry[] = [];
  const seen = new Set<string>();

  while (ready.length > 0) {
    const curr = ready.shift()!;
    if (seen.has(curr.instanceId)) continue;
    seen.add(curr.instanceId);
    orderedTorso.push(curr);

    for (const nextId of outerOf.get(curr.instanceId) || []) {
      const deg = (inDegree.get(nextId) || 1) - 1;
      inDegree.set(nextId, deg);
      if (deg === 0) {
        const nextEntry = entryMap.get(nextId);
        if (nextEntry) {
          ready.push(nextEntry);
          ready.sort((a, b) => defaultUpperWeight(a.item) - defaultUpperWeight(b.item));
        }
      }
    }
  }
  // Safety fallback for any remaining nodes
  for (const e of torsoEntries) {
    if (!seen.has(e.instanceId)) orderedTorso.push(e);
  }

  const cardBadges: Record<string, string> = {};

  const upperStack: UpperLayerNode[] = orderedTorso.map((entry, idx) => {
    const isOuterCat = entry.item.category === 'outerwear';
    let wearMode: UpperLayerNode['wearMode'] = idx === 0 && !isOuterCat ? 'base' : 'layered-closed';
    if (openOverIds.has(entry.instanceId)) {
      wearMode = 'layered-open';
    } else if (closedOverIds.has(entry.instanceId)) {
      wearMode = 'layered-closed';
    } else if (isOuterCat) {
      wearMode = 'layered-open';
    }

    const badge =
      idx === 0 && orderedTorso.length === 1
        ? isOuterCat
          ? 'OUTER'
          : 'TOP'
        : idx === 0
          ? 'L1 BASE'
          : idx === orderedTorso.length - 1 && (isOuterCat || orderedTorso.length >= 3)
            ? `L${idx + 1} OUTER`
            : `L${idx + 1} MID`;

    cardBadges[entry.instanceId] = badge;

    return {
      entry,
      layerIndex: idx,
      badge,
      wearMode,
      modifiers: [...(modMap.get(entry.instanceId) || [])],
      peekFromAbove: peekBelowMap.get(entry.instanceId) || { hemPeek: false, collarPeek: false, cuffPeek: false },
      tuckMode: tuckMap.get(entry.instanceId) || 'none',
    };
  });

  const drapedLayers: UpperLayerNode[] = upperEntries
    .filter(e => drapedIds.has(e.instanceId))
    .map((entry, idx) => {
      cardBadges[entry.instanceId] = 'DRAPED';
      return {
        entry,
        layerIndex: upperStack.length + idx,
        badge: 'DRAPED',
        wearMode: 'draped-shoulders',
        modifiers: [...(modMap.get(entry.instanceId) || [])],
        peekFromAbove: { hemPeek: false, collarPeek: false, cuffPeek: false },
        tuckMode: 'none',
      };
    });

  const waistTiedLayers: UpperLayerNode[] = upperEntries
    .filter(e => waistTiedIds.has(e.instanceId))
    .map((entry, idx) => {
      cardBadges[entry.instanceId] = 'TIED WAIST';
      return {
        entry,
        layerIndex: upperStack.length + drapedLayers.length + idx,
        badge: 'TIED WAIST',
        wearMode: 'tied-waist',
        modifiers: [...(modMap.get(entry.instanceId) || [])],
        peekFromAbove: { hemPeek: false, collarPeek: false, cuffPeek: false },
        tuckMode: 'none',
      };
    });

  entries.forEach(e => {
    if (cardBadges[e.instanceId]) return;
    if (e.item.category === 'bottoms') cardBadges[e.instanceId] = 'BOTTOM';
    else if (e.item.category === 'shoes') cardBadges[e.instanceId] = 'FOOTWEAR';
    else if (e.item.category === 'accessories') cardBadges[e.instanceId] = 'ACC';
  });

  return {
    upperStack,
    drapedLayers,
    waistTiedLayers,
    bottomHemModes,
    beltTargets,
    bagModes,
    cardBadges,
  };
}

/**
 * Generates a smart default styling chain for any collection of garments on the canvas.
 */
export function autoWireOutfit(entries: HydratedEntry[]): StylingConnection[] {
  const conns: StylingConnection[] = [];
  let seq = 1;
  const push = (
    sourceInstanceId: string,
    targetInstanceId: string,
    relation: StylingRelationType,
    modifiers?: StylingModifier[]
  ) => {
    conns.push({
      id: `SC-AUTO-${Date.now().toString(36)}-${seq++}`,
      sourceInstanceId,
      targetInstanceId,
      relation,
      modifiers: modifiers && modifiers.length > 0 ? modifiers : undefined,
    });
  };

  // Sort uppers from outermost (heaviest) to innermost (lightest)
  const uppers = entries
    .filter(e => e.item.category === 'tops' || e.item.category === 'outerwear')
    .sort((a, b) => defaultUpperWeight(b.item) - defaultUpperWeight(a.item));

  for (let i = 0; i < uppers.length - 1; i++) {
    const outer = uppers[i];
    const inner = uppers[i + 1];
    if (outer.item.category === 'outerwear') {
      push(outer.instanceId, inner.instanceId, 'worn-open-over', outer.item.garmentType === 'blazer' ? ['cuff-peek'] : undefined);
    } else {
      const mods: StylingModifier[] =
        inner.item.garmentType === 'tee'
          ? ['hem-peek']
          : inner.item.garmentType === 'shirt'
            ? ['collar-peek']
            : [];
      push(outer.instanceId, inner.instanceId, 'on-top-of', mods);
    }
  }

  const bottom = entries.find(e => e.item.category === 'bottoms');
  const baseUpper = uppers[uppers.length - 1];
  if (baseUpper && bottom) {
    if (baseUpper.item.category === 'outerwear') {
      push(baseUpper.instanceId, bottom.instanceId, 'untucked-over');
    } else if (baseUpper.item.garmentType === 'hoodie') {
      push(baseUpper.instanceId, bottom.instanceId, 'untucked-over');
    } else if (baseUpper.item.silhouette === 'fitted' || baseUpper.item.garmentType === 'shirt') {
      push(baseUpper.instanceId, bottom.instanceId, 'tucked-into');
    } else {
      push(baseUpper.instanceId, bottom.instanceId, 'french-tuck');
    }
  }

  const shoe = entries.find(e => e.item.category === 'shoes');
  if (bottom && shoe) {
    if (shoe.item.garmentType === 'boots' && bottom.item.silhouette !== 'oversized') {
      push(bottom.instanceId, shoe.instanceId, 'tucked-into-boots');
    } else if (bottom.item.silhouette === 'oversized') {
      push(bottom.instanceId, shoe.instanceId, 'draped-over-shoe');
    } else {
      push(bottom.instanceId, shoe.instanceId, 'cuffed-above');
    }
  }

  const accessories = entries.filter(e => e.item.category === 'accessories');
  const outerMost = uppers[0];
  accessories.forEach(acc => {
    if (acc.item.garmentType === 'belt') {
      const target = outerMost?.item.garmentType === 'trench' ? outerMost : bottom || outerMost;
      if (target) push(acc.instanceId, target.instanceId, 'belted-over');
    } else {
      const colorAnchor =
        entries.find(e => e.instanceId !== acc.instanceId && e.item.color === acc.item.color) ||
        outerMost ||
        bottom ||
        shoe;
      if (colorAnchor) {
        const mods: StylingModifier[] = [];
        if (colorAnchor.item.color === acc.item.color) mods.push('color-echo');
        push(acc.instanceId, colorAnchor.instanceId, 'paired-with', mods);
      }
    }
  });

  return conns;
}

/**
 * Hydrates serialized Preset/Community connections (itemId-based) into live instanceId-based connections.
 */
export function hydrateSerializedConnections(
  entries: CanvasEntry[],
  serialized?: SerializedStylingConnection[]
): StylingConnection[] {
  if (!serialized || serialized.length === 0) return [];
  const itemToInstance = new Map(entries.map(e => [e.itemId, e.instanceId]));
  const result: StylingConnection[] = [];
  serialized.forEach((sc, idx) => {
    const srcId = itemToInstance.get(sc.sourceItemId);
    const tgtId = itemToInstance.get(sc.targetItemId);
    if (!srcId || !tgtId || srcId === tgtId) return;
    result.push({
      id: `SC-SER-${idx}-${srcId}`,
      sourceInstanceId: srcId,
      targetInstanceId: tgtId,
      relation: sc.relation,
      modifiers: sc.modifiers,
      note: sc.note,
    });
  });
  return result;
}

export function serializeConnections(
  entries: CanvasEntry[],
  connections: StylingConnection[]
): SerializedStylingConnection[] {
  const instToItem = new Map(entries.map(e => [e.instanceId, e.itemId]));
  const out: SerializedStylingConnection[] = [];
  connections.forEach(c => {
    const sItem = instToItem.get(c.sourceInstanceId);
    const tItem = instToItem.get(c.targetInstanceId);
    if (!sItem || !tItem) return;
    out.push({
      sourceItemId: sItem,
      targetItemId: tItem,
      relation: c.relation,
      modifiers: c.modifiers,
      note: c.note,
    });
  });
  return out;
}

/**
 * Hierarchy-aware 2D chain layout:
 * Places connected garments into a spacious editorial chain with generous gaps
 * so every configurable in-between junction pill sits cleanly in open whitespace.
 */
export function computeChainLayout(
  entries: HydratedEntry[],
  connections: StylingConnection[]
): Record<string, { x: number; y: number }> {
  const summary = computeStylingGraphSummary(entries, connections);
  const pos: Record<string, { x: number; y: number }> = {};

  const STEP_X = 278; // 152px card + 126px clear space for configurable junction pill
  const ROW1_Y = 74;
  const ROW2_Y = 342;

  // Row 1: Upper chain flowing Left (Outermost) -> Right (Innermost Base)
  const upperRow = [
    ...summary.drapedLayers.map(n => n.entry),
    ...[...summary.upperStack].reverse().map(n => n.entry),
    ...summary.waistTiedLayers.map(n => n.entry),
  ];

  const accessories = entries.filter(e => e.item.category === 'accessories');
  const bottoms = entries.filter(e => e.item.category === 'bottoms');
  const shoes = entries.filter(e => e.item.category === 'shoes');

  const hasLeftAcc = accessories.length > 0;
  const startX = hasLeftAcc ? 310 : 96;

  // Accessories column on the left (clean side-branch into the chain)
  accessories.forEach((acc, idx) => {
    pos[acc.instanceId] = { x: 46, y: ROW1_Y + idx * 240 };
  });

  upperRow.forEach((entry, idx) => {
    pos[entry.instanceId] = { x: startX + idx * STEP_X, y: ROW1_Y };
  });

  // Align Bottom directly beneath the base top (last upper item) so Tuck connector drops straight down!
  const baseIdx = Math.max(0, upperRow.length - 1);
  const bottomBaseX = upperRow.length > 0 ? startX + baseIdx * STEP_X : startX;

  bottoms.forEach((b, idx) => {
    pos[b.instanceId] = { x: bottomBaseX + idx * STEP_X, y: ROW2_Y };
  });

  // Place Shoes to the right of Bottom (or next slot) so Footwear connector flows smoothly horizontally!
  const shoeStartX = bottoms.length > 0 ? bottomBaseX + bottoms.length * STEP_X : startX + STEP_X;
  shoes.forEach((sh, idx) => {
    // Keep within artboard width 1400 safely
    const candX = shoeStartX + idx * STEP_X;
    if (candX <= 1200) {
      pos[sh.instanceId] = { x: candX, y: ROW2_Y };
    } else {
      pos[sh.instanceId] = { x: startX + idx * STEP_X, y: ROW2_Y + 250 };
    }
  });

  // Fallback for any unplaced item
  entries.forEach((e, idx) => {
    if (!pos[e.instanceId]) {
      pos[e.instanceId] = { x: 96 + (idx % 4) * STEP_X, y: ROW2_Y + 240 };
    }
  });

  return pos;
}

export type PortSide = 'top' | 'right' | 'bottom' | 'left';

export interface EdgeGeometry {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  mx: number;
  my: number;
  path: string;
  sourceSide: PortSide;
  targetSide: PortSide;
}

export function getPortCoords(
  rect: { x: number; y: number; w: number; h: number },
  side: PortSide
): { x: number; y: number } {
  switch (side) {
    case 'top':
      return { x: rect.x + rect.w / 2, y: rect.y };
    case 'right':
      return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
    case 'bottom':
      return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
    case 'left':
      return { x: rect.x, y: rect.y + rect.h / 2 };
  }
}

function sideNormal(side: PortSide): { nx: number; ny: number } {
  switch (side) {
    case 'top':
      return { nx: 0, ny: -1 };
    case 'right':
      return { nx: 1, ny: 0 };
    case 'bottom':
      return { nx: 0, ny: 1 };
    case 'left':
      return { nx: -1, ny: 0 };
  }
}

/**
 * Picks optimal facing card ports and returns a smooth cubic Bézier path + exact curve midpoint B(0.5).
 */
export function computeSmartEdgeGeometry(
  src: { x: number; y: number; w: number; h: number },
  tgt: { x: number; y: number; w: number; h: number }
): EdgeGeometry {
  const scx = src.x + src.w / 2;
  const scy = src.y + src.h / 2;
  const tcx = tgt.x + tgt.w / 2;
  const tcy = tgt.y + tgt.h / 2;

  const dx = tcx - scx;
  const dy = tcy - scy;

  let sourceSide: PortSide;
  let targetSide: PortSide;

  if (Math.abs(dx) >= Math.abs(dy) * 0.85) {
    if (dx >= 0) {
      sourceSide = 'right';
      targetSide = 'left';
    } else {
      sourceSide = 'left';
      targetSide = 'right';
    }
  } else {
    if (dy >= 0) {
      sourceSide = 'bottom';
      targetSide = 'top';
    } else {
      sourceSide = 'top';
      targetSide = 'bottom';
    }
  }

  const p0 = getPortCoords(src, sourceSide);
  const p3 = getPortCoords(tgt, targetSide);
  const n0 = sideNormal(sourceSide);
  const n3 = sideNormal(targetSide);

  const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const handleLen = Math.max(36, Math.min(130, dist * 0.42));

  const c1x = p0.x + n0.nx * handleLen;
  const c1y = p0.y + n0.ny * handleLen;
  const c2x = p3.x + n3.nx * handleLen;
  const c2y = p3.y + n3.ny * handleLen;

  // Exact cubic Bézier midpoint at t = 0.5: 0.125*P0 + 0.375*C1 + 0.375*C2 + 0.125*P3
  const mx = 0.125 * p0.x + 0.375 * c1x + 0.375 * c2x + 0.125 * p3.x;
  const my = 0.125 * p0.y + 0.375 * c1y + 0.375 * c2y + 0.125 * p3.y;

  const path = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p3.x.toFixed(1)} ${p3.y.toFixed(1)}`;

  return {
    sx: p0.x,
    sy: p0.y,
    tx: p3.x,
    ty: p3.y,
    mx,
    my,
    path,
    sourceSide,
    targetSide,
  };
}
