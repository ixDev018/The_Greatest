import type {
  CanvasEntry,
  ClothingItem,
  FashionRules,
  GarmentCategory,
  GarmentDimensions,
  GarmentFitResult,
  OutfitEvaluation,
  PresetOutfit,
  RankedPreset,
  UpgradeCandidate,
  UpgradeSuggestions,
  UserAccount,
  UserProfile,
} from './types';

export const DEFAULT_RULES: FashionRules = {
  weights: { technical: 0.4, contextual: 0.3, physicalFit: 0.3 },
  thresholds: { notItBelow: 50, publishAbove: 80 },
  colorTheory: {
    neutrals: ['black', 'white', 'ivory', 'charcoal', 'navy', 'camel', 'silver'],
    complementaryPairs: [
      ['vermilion', 'cobalt'],
      ['navy', 'camel'],
      ['emerald', 'burgundy'],
      ['olive', 'burgundy'],
      ['cobalt', 'mustard'],
      ['blush', 'olive'],
    ],
    analogousPairs: [
      ['vermilion', 'burgundy'],
      ['vermilion', 'blush'],
      ['cobalt', 'navy'],
      ['emerald', 'olive'],
      ['camel', 'mustard'],
      ['charcoal', 'black'],
      ['white', 'ivory'],
    ],
    clashingPairs: [
      ['vermilion', 'neon-lime'],
      ['vermilion', 'emerald'],
      ['burgundy', 'neon-lime'],
      ['mustard', 'blush'],
      ['cobalt', 'olive'],
      ['mustard', 'neon-lime'],
    ],
    maxAccentColors: 2,
    clashPenalty: 34,
    harmonyBonus: 14,
  },
  silhouetteRules: {
    balancedCombos: [
      ['oversized', 'fitted'],
      ['relaxed', 'fitted'],
      ['fitted', 'oversized'],
      ['fitted', 'relaxed'],
      ['tailored', 'tailored'],
      ['tailored', 'fitted'],
      ['tailored', 'relaxed'],
    ],
    imbalancedCombos: [['oversized', 'oversized']],
    balanceBonus: 14,
    imbalancePenalty: 18,
  },
  occasions: {
    casual: {
      label: 'Casual',
      idealVibes: ['casual', 'streetwear', 'minimalist'],
      discouragedVibes: ['formal'],
      requiredCategories: ['tops', 'bottoms'],
    },
    work: {
      label: 'Work / Studio',
      idealVibes: ['minimalist', 'smart-casual', 'formal'],
      discouragedVibes: ['streetwear'],
      requiredCategories: ['tops', 'bottoms'],
    },
    'date-night': {
      label: 'Date Night',
      idealVibes: ['minimalist', 'avant-garde', 'smart-casual', 'formal'],
      discouragedVibes: [],
      requiredCategories: ['tops', 'bottoms'],
    },
    formal: {
      label: 'Formal / Gala',
      idealVibes: ['formal', 'minimalist', 'avant-garde'],
      discouragedVibes: ['streetwear', 'casual'],
      requiredCategories: ['tops', 'bottoms', 'shoes'],
    },
    party: {
      label: 'Party / Afterhours',
      idealVibes: ['avant-garde', 'streetwear', 'smart-casual'],
      discouragedVibes: [],
      requiredCategories: ['tops', 'bottoms'],
    },
  },
  fitTolerance: {
    tightMinRatio: 0.97,
    idealMinEaseCm: 0,
    idealMaxEaseCm: 14,
    looseMaxEaseCm: 22,
  },
};

const SILHOUETTE_LOOSENESS: Record<string, number> = {
  fitted: 18,
  tailored: 44,
  relaxed: 72,
  oversized: 94,
};

function pairMatches(list: [string, string][] | undefined, a: string, b: string): boolean {
  if (!Array.isArray(list)) return false;
  return list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
}

export function getGarmentDimensionsForSize(item: ClothingItem, selectedSize?: string): GarmentDimensions {
  if (item.sizeChart && selectedSize && item.sizeChart[selectedSize]) {
    return item.sizeChart[selectedSize];
  }
  return item.dimensions || {};
}

export function evaluateSingleGarmentFit(
  item: ClothingItem,
  selectedSize: string,
  userProfile: UserProfile,
  rules: FashionRules = DEFAULT_RULES
): GarmentFitResult {
  const tol = rules.fitTolerance || DEFAULT_RULES.fitTolerance;
  const dims = getGarmentDimensionsForSize(item, selectedSize);
  const stretch = Number(item.stretchPct) || 0;
  const stretchMult = 1 + stretch / 100;
  const styleOffset = (((userProfile.styleSlider ?? 50) - 50) / 50) * 6;
  const silhouetteExtra = item.silhouette === 'oversized' ? 8 : item.silhouette === 'relaxed' ? 4 : 0;

  if (item.category === 'accessories' || item.category === 'shoes') {
    return {
      status: 'ideal',
      score: 96,
      metricLabel: item.category === 'shoes' ? 'Footwear Size' : 'Universal',
      effectiveCm: null,
      userCm: null,
      detail:
        item.category === 'shoes'
          ? `Size ${selectedSize || item.sizeLabel} ready for styling.`
          : 'One-size sculptural accessory — zero sizing friction.',
    };
  }

  if ((item.category === 'tops' || item.category === 'outerwear') && dims.chest && userProfile.chest) {
    const effective = +(dims.chest * stretchMult).toFixed(1);
    const body = Number(userProfile.chest);
    const ratio = effective / body;
    const ease = +(effective - body).toFixed(1);
    const layerBonus = item.category === 'outerwear' ? 7 : 0;
    const maxLoose = tol.looseMaxEaseCm + layerBonus + silhouetteExtra + Math.max(0, styleOffset);

    if (ratio < tol.tightMinRatio) {
      const deficit = +(body - effective).toFixed(1);
      return {
        status: 'tight',
        score: Math.max(12, Math.round(44 - deficit * 4.5)),
        metricLabel: 'Chest',
        effectiveCm: effective,
        userCm: body,
        detail: `${item.name}: Effective chest ${effective}cm (${dims.chest}cm + ${stretch}% stretch) is ${deficit}cm too tight for your ${body}cm chest.`,
      };
    }

    if (ease > maxLoose) {
      const excess = +(ease - maxLoose).toFixed(1);
      return {
        status: 'loose',
        score: Math.max(24, Math.round(58 - excess * 2.4)),
        metricLabel: 'Chest',
        effectiveCm: effective,
        userCm: body,
        detail: `${item.name}: Effective chest ${effective}cm adds +${ease}cm ease over your ${body}cm chest — risks overwhelming your frame.`,
      };
    }

    return {
      status: 'ideal',
      score: ease >= tol.idealMinEaseCm && ease <= tol.idealMaxEaseCm + layerBonus + silhouetteExtra ? 98 : 88,
      metricLabel: 'Chest',
      effectiveCm: effective,
      userCm: body,
      detail: `${item.name}: Ideal fit (${effective}cm effective vs ${body}cm chest, +${ease}cm drape).`,
    };
  }

  if (item.category === 'bottoms' && (dims.waist || dims.hips)) {
    const checks: Array<{ label: string; effective: number; raw: number; body: number; ratio: number; ease: number }> = [];
    if (dims.waist && userProfile.waist) {
      const effW = +(dims.waist * stretchMult).toFixed(1);
      const bodyW = Number(userProfile.waist);
      checks.push({ label: 'Waist', effective: effW, raw: dims.waist, body: bodyW, ratio: effW / bodyW, ease: +(effW - bodyW).toFixed(1) });
    }
    if (dims.hips && userProfile.hips) {
      const effH = +(dims.hips * stretchMult).toFixed(1);
      const bodyH = Number(userProfile.hips);
      checks.push({ label: 'Hips', effective: effH, raw: dims.hips, body: bodyH, ratio: effH / bodyH, ease: +(effH - bodyH).toFixed(1) });
    }

    const tightest = checks.find(c => c.ratio < tol.tightMinRatio);
    if (tightest) {
      const deficit = +(tightest.body - tightest.effective).toFixed(1);
      return {
        status: 'tight',
        score: Math.max(12, Math.round(42 - deficit * 4.5)),
        metricLabel: tightest.label,
        effectiveCm: tightest.effective,
        userCm: tightest.body,
        detail: `${item.name}: Effective ${tightest.label.toLowerCase()} ${tightest.effective}cm (${tightest.raw}cm + ${stretch}% stretch) is ${deficit}cm too tight for your ${tightest.body}cm measurement.`,
      };
    }

    const maxLooseBottom = tol.looseMaxEaseCm - 4 + silhouetteExtra + Math.max(0, styleOffset);
    const loosest = checks.find(c => c.ease > maxLooseBottom);
    if (loosest) {
      const excess = +(loosest.ease - maxLooseBottom).toFixed(1);
      return {
        status: 'loose',
        score: Math.max(24, Math.round(56 - excess * 2.5)),
        metricLabel: loosest.label,
        effectiveCm: loosest.effective,
        userCm: loosest.body,
        detail: `${item.name}: Effective ${loosest.label.toLowerCase()} ${loosest.effective}cm runs +${loosest.ease}cm over your ${loosest.body}cm measurement — too loose / gaping risk.`,
      };
    }

    if (checks.length > 0) {
      const primary = checks[0];
      let inseamNote = '';
      if (dims.inseam && userProfile.inseam) {
        const diff = dims.inseam - userProfile.inseam;
        if (Math.abs(diff) > 5) {
          inseamNote = diff > 0 ? ` (inseam +${diff}cm long — pair with heels or tailor)` : ` (cropped ${Math.abs(diff)}cm above ankle)`;
        }
      }
      return {
        status: 'ideal',
        score: 97,
        metricLabel: primary.label,
        effectiveCm: primary.effective,
        userCm: primary.body,
        detail: `${item.name}: Precision fit (${primary.effective}cm effective ${primary.label.toLowerCase()} vs ${primary.body}cm)${inseamNote}.`,
      };
    }
  }

  return {
    status: 'ideal',
    score: 90,
    metricLabel: 'Fit',
    effectiveCm: null,
    userCm: null,
    detail: `${item.name}: Compatible fit.`,
  };
}

export function evaluateOutfit(
  canvasEntries: Array<CanvasEntry & { item: ClothingItem }>,
  userProfile: UserProfile,
  occasionKey: string,
  rules: FashionRules = DEFAULT_RULES
): OutfitEvaluation {
  const weights = rules.weights || DEFAULT_RULES.weights;
  const thresholds = rules.thresholds || DEFAULT_RULES.thresholds;
  const ct = rules.colorTheory || DEFAULT_RULES.colorTheory;
  const sr = rules.silhouetteRules || DEFAULT_RULES.silhouetteRules;
  const occRule = rules.occasions?.[occasionKey] || DEFAULT_RULES.occasions.casual;

  if (!canvasEntries || canvasEntries.length === 0) {
    return {
      empty: true,
      score: 0,
      isNotIt: false,
      canPublish: false,
      layers: {
        technical: { score: 0, weight: weights.technical, notes: [], issues: [] },
        contextual: { score: 0, weight: weights.contextual, notes: [], issues: [] },
        physicalFit: { score: 0, weight: weights.physicalFit, notes: [], issues: [], itemFits: {} },
      },
      failureReasons: [],
      weakestEntry: null,
      missingCategories: [],
    };
  }

  const failureReasons: { tag: string; text: string }[] = [];
  const itemPenaltyMap: Record<string, number> = {};
  canvasEntries.forEach(e => { itemPenaltyMap[e.instanceId] = 0; });

  // LAYER 1: TECHNICAL
  let techScore = 74;
  const techNotes: string[] = [];
  const techIssues: string[] = [];
  const neutrals = ct.neutrals || [];
  const uniqueColors = [...new Set(canvasEntries.map(e => e.item.color))];
  const nonNeutrals = uniqueColors.filter(c => !neutrals.includes(c));

  let clashCount = 0;
  let harmonyHits = 0;
  for (let i = 0; i < canvasEntries.length; i++) {
    for (let j = i + 1; j < canvasEntries.length; j++) {
      const a = canvasEntries[i].item.color;
      const b = canvasEntries[j].item.color;
      if (a === b) continue;
      if (pairMatches(ct.clashingPairs, a, b)) {
        clashCount++;
        techScore -= ct.clashPenalty ?? 30;
        itemPenaltyMap[canvasEntries[i].instanceId] += 28;
        itemPenaltyMap[canvasEntries[j].instanceId] += 28;
        const msg = `Color clash: ${a.toUpperCase()} (${canvasEntries[i].item.name}) fights against ${b.toUpperCase()} (${canvasEntries[j].item.name}).`;
        techIssues.push(msg);
        failureReasons.push({ tag: 'COLOR', text: msg });
      } else if (pairMatches(ct.complementaryPairs, a, b)) {
        harmonyHits++;
        techNotes.push(`Complementary pairing: ${a} + ${b} delivers intentional contrast.`);
      } else if (pairMatches(ct.analogousPairs, a, b)) {
        harmonyHits++;
        techNotes.push(`Analogous palette: ${a} + ${b} reads refined and cohesive.`);
      }
    }
  }

  if (nonNeutrals.length > (ct.maxAccentColors ?? 2)) {
    const overflow = nonNeutrals.length - (ct.maxAccentColors ?? 2);
    techScore -= overflow * 15;
    const msg = `Too many competing accent colors (${nonNeutrals.join(', ')}) — anchor with a neutral piece.`;
    techIssues.push(msg);
    failureReasons.push({ tag: 'COLOR', text: msg });
  } else if (clashCount === 0) {
    if (harmonyHits > 0) {
      techScore += Math.min(18, ct.harmonyBonus ?? 14);
    } else if (nonNeutrals.length <= 1 && canvasEntries.length >= 2) {
      techScore += 12;
      techNotes.push(
        nonNeutrals.length === 0
          ? 'Monochrome neutral palette — timeless gallery cohesion.'
          : `Single focal accent (${nonNeutrals[0]}) cleanly grounded by neutrals.`
      );
    }
  }

  const uppers = canvasEntries.filter(e => e.item.category === 'tops' || e.item.category === 'outerwear');
  const lowers = canvasEntries.filter(e => e.item.category === 'bottoms');
  if (uppers.length > 0 && lowers.length > 0) {
    const mainUpper = uppers.find(e => e.item.category === 'outerwear') || uppers[0];
    const mainLower = lowers[0];
    const sTop = mainUpper.item.silhouette;
    const sBot = mainLower.item.silhouette;
    if (pairMatches(sr.balancedCombos, sTop, sBot)) {
      techScore += sr.balanceBonus ?? 14;
      techNotes.push(`Balanced silhouette: ${sTop} upper + ${sBot} lower builds architectural proportion.`);
    } else if (pairMatches(sr.imbalancedCombos, sTop, sBot)) {
      techScore -= sr.imbalancePenalty ?? 18;
      itemPenaltyMap[mainUpper.instanceId] += 14;
      itemPenaltyMap[mainLower.instanceId] += 14;
      const msg = `Heavy volume imbalance: ${sTop} upper + ${sBot} lower obscures waistline definition.`;
      techIssues.push(msg);
      failureReasons.push({ tag: 'SILHOUETTE', text: msg });
    } else {
      techScore += 4;
      techNotes.push(`Clean ${sTop}/${sBot} silhouette pairing.`);
    }
  } else if (canvasEntries.length === 1) {
    techScore -= 12;
    techIssues.push('Incomplete silhouette — pair with a top or bottom to evaluate balance.');
  }

  const cats = new Set(canvasEntries.map(e => e.item.category));
  if (cats.has('tops') && cats.has('bottoms') && (cats.has('outerwear') || cats.has('shoes') || cats.has('accessories'))) {
    techScore += 6;
  }
  techScore = Math.max(0, Math.min(100, Math.round(techScore)));

  // LAYER 2: CONTEXTUAL
  let ctxScore = 76;
  const ctxNotes: string[] = [];
  const ctxIssues: string[] = [];
  let idealMatches = 0;
  let discouragedHits = 0;

  canvasEntries.forEach(entry => {
    const vibe = entry.item.vibe;
    if ((occRule.idealVibes || []).includes(vibe)) {
      idealMatches++;
    } else if ((occRule.discouragedVibes || []).includes(vibe)) {
      discouragedHits++;
      ctxScore -= 24;
      itemPenaltyMap[entry.instanceId] += 26;
      const msg = `Occasion mismatch: "${entry.item.name}" (${vibe}) conflicts with ${occRule.label || occasionKey} dress code.`;
      ctxIssues.push(msg);
      failureReasons.push({ tag: 'OCCASION', text: msg });
    }
  });

  if (idealMatches > 0 && discouragedHits === 0) {
    ctxScore += Math.min(16, idealMatches * 6);
    ctxNotes.push(`Strong dress-code alignment for ${occRule.label || occasionKey} (${idealMatches}/${canvasEntries.length} pieces on-brief).`);
  }

  const missingCats = (occRule.requiredCategories || []).filter(cat => !cats.has(cat as GarmentCategory));
  if (missingCats.length > 0) {
    ctxScore -= missingCats.length * 12;
    const msg = `Missing ${missingCats.join(' & ')} for a complete ${occRule.label || occasionKey} look.`;
    ctxIssues.push(msg);
    if (missingCats.includes('tops') || missingCats.includes('bottoms')) {
      failureReasons.push({ tag: 'OCCASION', text: msg });
    }
  }

  const sizedSilhouettes = canvasEntries.filter(e => e.item.category !== 'accessories' && e.item.category !== 'shoes');
  if (sizedSilhouettes.length > 0) {
    const avgLooseness =
      sizedSilhouettes.reduce((sum, e) => sum + (SILHOUETTE_LOOSENESS[e.item.silhouette] ?? 50), 0) / sizedSilhouettes.length;
    const userPref = Number(userProfile.styleSlider ?? 50);
    const diff = Math.abs(avgLooseness - userPref);
    if (diff <= 18) {
      ctxScore += 10;
      ctxNotes.push(`Aligned with your style preference (${userPref <= 33 ? 'Fitted' : userPref >= 67 ? 'Loose/Baggy' : 'Balanced'}).`);
    } else if (diff >= 38) {
      ctxScore -= 14;
      const prefLabel = userPref <= 33 ? 'Tight/Fitted' : userPref >= 67 ? 'Loose/Baggy' : 'Tailored';
      const msg = `Silhouette looseness (${Math.round(avgLooseness)}/100) drifts far from your ${prefLabel} preference (${userPref}/100).`;
      ctxIssues.push(msg);
      failureReasons.push({ tag: 'OCCASION', text: msg });
    } else {
      ctxNotes.push('Moderate alignment with your style looseness slider.');
    }
  }
  ctxScore = Math.max(0, Math.min(100, Math.round(ctxScore)));

  // LAYER 3: PHYSICAL FIT
  const itemFits: Record<string, GarmentFitResult> = {};
  const fitScores: number[] = [];
  const fitNotes: string[] = [];
  const fitIssues: string[] = [];

  canvasEntries.forEach(entry => {
    const f = evaluateSingleGarmentFit(entry.item, entry.selectedSize || entry.item.sizeLabel, userProfile, rules);
    itemFits[entry.instanceId] = f;
    fitScores.push(f.score);
    if (f.status === 'tight' || f.status === 'loose') {
      itemPenaltyMap[entry.instanceId] += f.status === 'tight' ? 35 : 24;
      fitIssues.push(f.detail);
      failureReasons.push({ tag: 'FIT', text: f.detail });
    } else {
      fitNotes.push(f.detail);
    }
  });

  const fitScore = fitScores.length > 0 ? Math.max(0, Math.min(100, Math.round(fitScores.reduce((a, b) => a + b, 0) / fitScores.length))) : 90;

  const totalWeight = (Number(weights.technical) || 0) + (Number(weights.contextual) || 0) + (Number(weights.physicalFit) || 0) || 1;
  const finalScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        (techScore * (Number(weights.technical) || 0) +
          ctxScore * (Number(weights.contextual) || 0) +
          fitScore * (Number(weights.physicalFit) || 0)) /
          totalWeight
      )
    )
  );

  let weakestEntry: (CanvasEntry & { item: ClothingItem }) | null = null;
  let maxPen = 0;
  canvasEntries.forEach(entry => {
    if (itemPenaltyMap[entry.instanceId] > maxPen) {
      maxPen = itemPenaltyMap[entry.instanceId];
      weakestEntry = entry;
    }
  });

  return {
    empty: false,
    score: finalScore,
    isNotIt: finalScore < (thresholds.notItBelow ?? 50),
    canPublish: finalScore > (thresholds.publishAbove ?? 80),
    layers: {
      technical: { score: techScore, weight: weights.technical, notes: techNotes, issues: techIssues },
      contextual: { score: ctxScore, weight: weights.contextual, notes: ctxNotes, issues: ctxIssues },
      physicalFit: { score: fitScore, weight: weights.physicalFit, notes: fitNotes, issues: fitIssues, itemFits },
    },
    failureReasons,
    weakestEntry,
    missingCategories: missingCats,
  };
}

export function findBestFittingSize(
  item: ClothingItem,
  userProfile: UserProfile,
  rules: FashionRules = DEFAULT_RULES
): { fits: boolean; bestSize: string | null; fitResult: GarmentFitResult | null } {
  if (item.source === 'brand' && item.stock <= 0) {
    return { fits: false, bestSize: null, fitResult: null };
  }
  const candidateSizes = item.sizeChart ? Object.keys(item.sizeChart) : [item.sizeLabel || 'M'];
  let best: { fits: boolean; bestSize: string; fitResult: GarmentFitResult } | null = null;
  for (const sz of candidateSizes) {
    const res = evaluateSingleGarmentFit(item, sz, userProfile, rules);
    if (res.status === 'ideal') {
      if (!best || res.score > best.fitResult.score) {
        best = { fits: true, bestSize: sz, fitResult: res };
      }
    }
  }
  return best || { fits: false, bestSize: null, fitResult: null };
}

export function getUpgradeSuggestions(
  canvasEntries: Array<CanvasEntry & { item: ClothingItem }>,
  evalResult: OutfitEvaluation,
  allItems: ClothingItem[],
  currentUser: UserAccount,
  occasionKey: string,
  rules: FashionRules = DEFAULT_RULES
): UpgradeSuggestions | null {
  if (!canvasEntries || canvasEntries.length === 0) return null;
  const userProfile = currentUser.profile;
  const placedIds = new Set(canvasEntries.map(e => e.itemId));

  let mode: 'swap' | 'add' = 'add';
  let targetCategory: GarmentCategory = 'outerwear';
  let targetEntry: (CanvasEntry & { item: ClothingItem }) | null = null;

  if (evalResult.weakestEntry) {
    mode = 'swap';
    targetEntry = evalResult.weakestEntry;
    targetCategory = targetEntry.item.category;
  } else if (evalResult.missingCategories.length > 0) {
    mode = 'add';
    targetCategory = evalResult.missingCategories[0] as GarmentCategory;
  } else {
    const presentCats = new Set(canvasEntries.map(e => e.item.category));
    const order: GarmentCategory[] = ['outerwear', 'shoes', 'accessories', 'tops', 'bottoms'];
    targetCategory = order.find(c => !presentCats.has(c)) || 'outerwear';
    mode = presentCats.has(targetCategory) ? 'swap' : 'add';
    if (mode === 'swap') {
      targetEntry = canvasEntries.find(e => e.item.category === targetCategory) || canvasEntries[0];
    }
  }

  const simulate = (candItem: ClothingItem, candSize: string) => {
    const simulated =
      mode === 'swap' && targetEntry
        ? canvasEntries.map(e =>
            e.instanceId === targetEntry!.instanceId
              ? { ...e, itemId: candItem.id, item: candItem, selectedSize: candSize }
              : e
          )
        : [...canvasEntries, { instanceId: 'sim', itemId: candItem.id, item: candItem, x: 0, y: 0, z: 1, selectedSize: candSize }];
    return evaluateOutfit(simulated, userProfile, occasionKey, rules).score;
  };

  const pool = allItems.filter(i => i.category === targetCategory && !placedIds.has(i.id));

  const ownedCandidates: UpgradeCandidate[] = [];
  pool
    .filter(i => i.source === 'wardrobe' && i.ownerId === currentUser.id)
    .forEach(item => {
      const sz = findBestFittingSize(item, userProfile, rules);
      if (!sz.fits || !sz.bestSize) return;
      const projectedScore = simulate(item, sz.bestSize);
      ownedCandidates.push({ item, bestSize: sz.bestSize, projectedScore, delta: projectedScore - evalResult.score });
    });
  ownedCandidates.sort((a, b) => b.projectedScore - a.projectedScore);
  const bestOwned = ownedCandidates.find(c => c.delta > 0) || null;

  const brandCandidates: UpgradeCandidate[] = [];
  pool
    .filter(i => i.source === 'brand' && i.stock > 0)
    .forEach(item => {
      const sz = findBestFittingSize(item, userProfile, rules);
      if (!sz.fits || !sz.bestSize) return;
      const projectedScore = simulate(item, sz.bestSize);
      brandCandidates.push({
        item,
        bestSize: sz.bestSize,
        projectedScore,
        priorityScore: projectedScore + (item.boosted ? 12 : 0),
        delta: projectedScore - evalResult.score,
      });
    });
  brandCandidates.sort((a, b) => (b.priorityScore ?? 0) - (a.priorityScore ?? 0));
  const bestBrand = brandCandidates[0] || null;

  const prelovedCandidates: UpgradeCandidate[] = [];
  pool
    .filter(i => i.source === 'preloved' && i.stock > 0)
    .forEach(item => {
      const sz = findBestFittingSize(item, userProfile, rules);
      if (!sz.fits || !sz.bestSize) return;
      const projectedScore = simulate(item, sz.bestSize);
      prelovedCandidates.push({ item, bestSize: sz.bestSize, projectedScore, delta: projectedScore - evalResult.score });
    });
  prelovedCandidates.sort((a, b) => b.projectedScore - a.projectedScore);
  const bestPreloved = prelovedCandidates[0] || null;

  const noSizeAvailable = !bestOwned && !bestBrand && !bestPreloved;
  const shapeTips: Record<string, string> = {
    Hourglass: 'Accentuate your natural waist with structured outerwear or a French tuck, favoring 4–8% elastane weaves for clean contour without pulling.',
    Rectangle: 'Build waist definition by pairing cropped or belted layers over high-rise pleated bottoms.',
    'Inverted Triangle': 'Balance strong shoulders with fluid wide-leg trousers and clean open necklines.',
    'Pear / Triangle': 'Draw visual weight upward using sharp lapels or an editorial accent top anchored by dark tailored bottoms.',
    'Apple / Oval': 'Create an elongated vertical column with an open trench or blazer over monochrome knits.',
    Athletic: 'Pair structured technical layers with high-stretch rib knits (12%+) for shoulder ease and sharp waist taper.',
  };

  return {
    mode,
    targetCategory,
    targetEntry,
    bestOwned,
    bestBrand,
    bestPreloved,
    noSizeAvailable,
    styleTip: noSizeAvailable
      ? `No ready-to-ship ${targetCategory} currently fit your measurements (Chest ${userProfile.chest}cm / Waist ${userProfile.waist}cm). Stylist Tip for ${userProfile.bodyShape}: ${shapeTips[userProfile.bodyShape] || shapeTips.Hourglass}`
      : null,
  };
}

/**
 * PRESETS RECOMMENDATION ENGINE (PRD Page 4)
 * Ranks outfits using G-Score fit, owned/uploaded wardrobe overlap,
 * occasion relevance, and the user's learned taste signals (liked vibes/colors/brands).
 */
export function rankPresetsForUser(
  presets: PresetOutfit[],
  allItems: ClothingItem[],
  user: UserAccount,
  activeOccasion: string,
  rules: FashionRules = DEFAULT_RULES
): RankedPreset[] {
  const itemMap = new Map(allItems.map(i => [i.id, i]));
  const taste = user.taste || { likedVibes: {}, likedColors: {}, likedBrands: {}, likedPresetIds: [] };

  return presets
    .map(preset => {
      const items = preset.itemIds.map(id => itemMap.get(id)).filter((x): x is ClothingItem => Boolean(x));
      const entries = items.map((item, idx) => {
        const bestSz = findBestFittingSize(item, user.profile, rules);
        return {
          instanceId: `pr-${idx}`,
          itemId: item.id,
          item,
          x: 0,
          y: 0,
          z: idx,
          selectedSize: bestSz.bestSize || item.sizeLabel,
        };
      });

      const evalRes = evaluateOutfit(entries, user.profile, preset.occasion, rules);
      const ownedCount = items.filter(i => i.source === 'wardrobe' && i.ownerId === user.id).length;
      const liked = taste.likedPresetIds.includes(preset.id);

      let affinity = 0;
      const matchReasons: string[] = [];

      if (preset.occasion === activeOccasion) {
        affinity += 12;
        matchReasons.push(`Built for ${rules.occasions[activeOccasion]?.label || activeOccasion}`);
      }
      if (ownedCount > 0) {
        affinity += ownedCount * 6;
        matchReasons.push(`Uses ${ownedCount} piece${ownedCount > 1 ? 's' : ''} from your closet`);
      }

      const vibeBoost = taste.likedVibes[preset.vibe] || 0;
      if (vibeBoost > 0) {
        affinity += Math.min(16, vibeBoost * 5);
        matchReasons.push(`Matches your liked ${preset.vibe} taste`);
      }

      const brandHit = items.find(i => (taste.likedBrands[i.brand] || 0) > 0);
      if (brandHit) {
        affinity += 8;
        matchReasons.push(`Features ${brandHit.brand}`);
      }

      const colorHit = items.find(i => (taste.likedColors[i.color] || 0) > 0);
      if (colorHit && matchReasons.length < 3) {
        affinity += 5;
        matchReasons.push(`Includes your preferred ${colorHit.color} palette`);
      }

      if (liked) {
        affinity += 10;
      }

      if (matchReasons.length === 0) {
        matchReasons.push(`G-Score ${evalRes.score} tailored to your ${user.profile.bodyShape} frame`);
      }

      const matchScore = Math.max(50, Math.min(99, Math.round(evalRes.score * 0.72 + Math.min(28, affinity))));

      return {
        ...preset,
        matchScore,
        gScore: evalRes.score,
        ownedCount,
        matchReasons: matchReasons.slice(0, 3),
        liked,
        items,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}
