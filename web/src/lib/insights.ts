import { evaluateOutfit, findBestFittingSize, rankPresetsForUser } from './gscore';
import { RELATION_CATALOG } from './styling-graph';
import type {
  CanvasEntry,
  ClothingItem,
  FashionRules,
  InsightsResponse,
  PresetOutfit,
  StylingConnection,
  UserAccount,
} from './types';

interface InsightsInput {
  prompt: string;
  canvasEntries: Array<CanvasEntry & { item: ClothingItem }>;
  connections?: StylingConnection[];
  occasion: string;
  user: UserAccount;
  allItems: ClothingItem[];
  presets: PresetOutfit[];
  rules: FashionRules;
}

/**
 * THE GREATEST AI — INSIGHTS (Generative AI Assistant — PRD Page 3)
 * Grounded strictly on deterministic G-Score evaluation + real SQLite catalog IDs.
 * Plug-and-play: uses GEMINI_API_KEY or OPENAI_API_KEY if configured, otherwise
 * returns high-signal editorial critique + personalized preset/item recommendations.
 */
export async function generateStylistInsights(input: InsightsInput): Promise<InsightsResponse> {
  const { prompt, canvasEntries, connections = [], occasion, user, allItems, presets, rules } = input;
  const evalRes = evaluateOutfit(canvasEntries, user.profile, occasion, rules, connections);
  const rankedPresets = rankPresetsForUser(presets, allItems, user, occasion, rules);
  const entryMap = new Map(canvasEntries.map(e => [e.instanceId, e]));
  const stylingChainSummary = connections
    .map(c => {
      const src = entryMap.get(c.sourceInstanceId);
      const tgt = entryMap.get(c.targetInstanceId);
      if (!src || !tgt) return null;
      return {
        source: src.item.name,
        relation: RELATION_CATALOG[c.relation]?.label || c.relation,
        target: tgt.item.name,
        modifiers: c.modifiers || [],
        note: c.note || '',
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  // Pick grounded candidate items & preset based on prompt intent + G-Score needs
  const q = (prompt || '').toLowerCase();
  const placedIds = new Set(canvasEntries.map(e => e.itemId));

  let targetOccasion = occasion;
  if (q.includes('formal') || q.includes('gala') || q.includes('wedding')) targetOccasion = 'formal';
  else if (q.includes('date') || q.includes('dinner') || q.includes('rooftop')) targetOccasion = 'date-night';
  else if (q.includes('party') || q.includes('club') || q.includes('after')) targetOccasion = 'party';
  else if (q.includes('work') || q.includes('office') || q.includes('meeting')) targetOccasion = 'work';
  else if (q.includes('casual') || q.includes('coffee') || q.includes('weekend')) targetOccasion = 'casual';

  const preferBudget = q.includes('cheap') || q.includes('budget') || q.includes('thrift') || q.includes('second') || q.includes('pre-loved') || q.includes('sustain');
  const preferCloset = q.includes('closet') || q.includes('own') || q.includes('wardrobe') || q.includes('free');
  const preferWarm = q.includes('warm') || q.includes('coat') || q.includes('layer') || q.includes('cold') || q.includes('jacket');
  const preferStreet = q.includes('street') || q.includes('baggy') || q.includes('cool');

  const candidatePool = allItems
    .filter(item => !placedIds.has(item.id) && (item.source === 'wardrobe' ? item.ownerId === user.id : item.stock > 0))
    .filter(item => findBestFittingSize(item, user.profile, rules).fits)
    .map(item => {
      let score = 50;
      if (item.source === 'wardrobe') score += preferCloset ? 35 : 14;
      if (item.source === 'preloved' && preferBudget) score += 28;
      if (item.brand === 'UNIQLO' && preferBudget) score += 18;
      if (item.category === 'outerwear' && preferWarm) score += 26;
      if (item.vibe === 'streetwear' && preferStreet) score += 25;
      if (rules.occasions[targetOccasion]?.idealVibes.includes(item.vibe)) score += 16;
      if (item.boosted && item.source === 'brand') score += 10;
      if (evalRes.weakestEntry && item.category === evalRes.weakestEntry.item.category) score += 18;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  const recommendedItems = candidatePool.slice(0, 3).map(c => c.item);
  const bestPreset =
    rankedPresets.find(p => p.occasion === targetOccasion && (!preferBudget || p.tags.some(t => t.toLowerCase().includes('pre-loved') || t.toLowerCase().includes('under')))) ||
    rankedPresets[0] ||
    null;

  // Optional Live LLM Enhancement (Gemini or OpenAI) when API key is provided
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  const groundingContext = {
    userQuery: prompt || 'Critique my current look and suggest upgrades.',
    occasion: targetOccasion,
    userMeasurements: user.profile,
    currentOutfit: canvasEntries.map(e => ({ name: e.item.name, brand: e.item.brand, color: e.item.color, silhouette: e.item.silhouette, vibe: e.item.vibe, size: e.selectedSize, stretchPct: e.item.stretchPct })),
    stylingChain: stylingChainSummary,
    connectionDiagnostics: evalRes.connectionDiagnostics || [],
    gScore: evalRes.score,
    layerScores: {
      technical: evalRes.layers.technical.score,
      contextual: evalRes.layers.contextual.score,
      physicalFit: evalRes.layers.physicalFit.score,
    },
    issues: evalRes.failureReasons,
    groundedRecommendations: recommendedItems.map(i => ({ id: i.id, name: i.name, brand: i.brand, source: i.source, price: i.price })),
    bestPreset: bestPreset ? { id: bestPreset.id, name: bestPreset.name, tagline: bestPreset.tagline, gScore: bestPreset.gScore } : null,
  };

  if (geminiKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `You are THE GREATEST AI Virtual Stylist. Return strictly valid JSON with keys {"headline": string, "critique": string (2-3 crisp editorial sentences), "actionItems": string[] (3 concise actionable tips)}. Only reference garments from groundedRecommendations or currentOutfit.\nContext: ${JSON.stringify(groundingContext)}`,
                  },
                ],
              },
            ],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.5 },
          }),
        }
      );
      if (res.ok) {
        const json = await res.json();
        const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText) {
          const parsed = JSON.parse(rawText);
          return {
            provider: 'gemini',
            headline: parsed.headline || 'Editorial Stylist Insight',
            critique: parsed.critique || '',
            actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems.slice(0, 3) : [],
            recommendedItemIds: recommendedItems.map(i => i.id),
            recommendedPresetId: bestPreset?.id ?? null,
            timestamp: new Date().toLocaleTimeString(),
          };
        }
      }
    } catch {
      // Fall through to deterministic editorial engine gracefully
    }
  }

  if (openaiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'You are THE GREATEST AI Virtual Stylist. Return strictly valid JSON with keys {"headline": string, "critique": string, "actionItems": string[]}. Stay grounded on the provided G-Score and garment list.',
            },
            { role: 'user', content: JSON.stringify(groundingContext) },
          ],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const rawText = json?.choices?.[0]?.message?.content;
        if (rawText) {
          const parsed = JSON.parse(rawText);
          return {
            provider: 'openai',
            headline: parsed.headline || 'Editorial Stylist Insight',
            critique: parsed.critique || '',
            actionItems: Array.isArray(parsed.actionItems) ? parsed.actionItems.slice(0, 3) : [],
            recommendedItemIds: recommendedItems.map(i => i.id),
            recommendedPresetId: bestPreset?.id ?? null,
            timestamp: new Date().toLocaleTimeString(),
          };
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  // Deterministic Editorial Stylist NLG Fallback (Zero external API key needed!)
  let headline = '';
  let critique = '';
  const actionItems: string[] = [];

  if (evalRes.empty) {
    headline = bestPreset ? `Start with "${bestPreset.name}"` : 'Ready to Compose Your Look';
    critique = `Your 3D studio mannequin is calibrated to ${user.profile.height}cm (${user.profile.bodyShape}, Chest ${user.profile.chest}cm, Waist ${user.profile.waist}cm). ${
      prompt
        ? `For "${prompt}", I selected ${bestPreset ? `the "${bestPreset.name}" preset (${bestPreset.gScore}/100)` : 'balanced foundational pieces'} that honor your ${user.profile.styleSlider <= 35 ? 'fitted' : user.profile.styleSlider >= 65 ? 'relaxed' : 'tailored'} silhouette slider.`
        : `Drop a foundational piece onto the canvas or load "${bestPreset?.name}" to see instant color theory, stretch fit, and 3D drape analysis.`
    }`;
    actionItems.push(
      `Target 1:2 visual proportion by anchoring your ${user.profile.waist}cm waist with high-rise bottoms.`,
      recommendedItems[0] ? `Try "${recommendedItems[0].name}" (${recommendedItems[0].source === 'wardrobe' ? 'already owned' : `$${recommendedItems[0].price}`}) as a strong opening layer.` : 'Add a neutral anchor piece first.',
      bestPreset ? `One-click load the "${bestPreset.name}" preset below to preview it in 3D.` : 'Explore the Presets shelf below.'
    );
  } else if (evalRes.isNotIt) {
    headline = `Needs Restyling — G-Score ${evalRes.score}/100`;
    const primaryFailure = evalRes.failureReasons[0]?.text || 'Competing tones and loose proportions are working against your frame.';
    critique = `This combination currently triggers a NOT IT verdict for ${rules.occasions[targetOccasion]?.label || targetOccasion}. ${primaryFailure} ${
      evalRes.weakestEntry ? `Replacing "${evalRes.weakestEntry.item.name}" is the fastest single swap to restore editorial cohesion.` : ''
    }`;
    if (recommendedItems[0]) {
      actionItems.push(`Swap in "${recommendedItems[0].name}" (${recommendedItems[0].source === 'wardrobe' ? 'Owned $0' : `${recommendedItems[0].brand} $${recommendedItems[0].price}`}) for immediate harmony.`);
    }
    if (evalRes.layers.physicalFit.issues[0]) {
      actionItems.push(`Physical Fit Fix: ${evalRes.layers.physicalFit.issues[0]}`);
    }
    if (bestPreset) {
      actionItems.push(`Or pivot cleanly to the "${bestPreset.name}" preset (${bestPreset.gScore}/100) tailored for ${targetOccasion}.`);
    }
  } else if (evalRes.canPublish) {
    headline = `Editorial Grade — ${evalRes.score}/100 Look`;
    critique = `Sharp execution across all three layers (Technical ${evalRes.layers.technical.score}, Contextual ${evalRes.layers.contextual.score}, Physical Fit ${evalRes.layers.physicalFit.score}). The silhouette sits cleanly on your ${user.profile.bodyShape} proportions${
      preferWarm ? ', and adding a structured outerwear layer will lock in warmth without losing your waistline.' : ' and is ready to publish to the Community Lookbook for +50 G-Tokens.'
    }`;
    const chainIssue = (evalRes.connectionDiagnostics || []).find(d => d.status === 'conflict' || d.status === 'caution');
    const chainBonus = (evalRes.connectionDiagnostics || []).find(d => d.status === 'bonus');
    actionItems.push(
      chainIssue
        ? `Chain Fix: ${chainIssue.detail}${chainIssue.quickFix ? ` (${chainIssue.quickFix.label})` : ''}`
        : chainBonus
          ? `Styling Chain Win: ${chainBonus.detail}`
          : evalRes.layers.technical.notes[0] || 'Palette & proportion balance read cohesive and intentional.',
      recommendedItems[0] ? `Optional elevation: layer or swap "${recommendedItems[0].name}" (${recommendedItems[0].brand}) for an alternate mood.` : 'Publish now to unlock +50 G-Tokens.',
      'Toggle VTON Try-On or spin the 3D Mannequin to inspect how your styling chain drapes before saving.'
    );
  } else {
    const chainIssue = (evalRes.connectionDiagnostics || []).find(d => d.status === 'conflict' || d.status === 'caution');
    headline = `Solid Foundation (${evalRes.score}/100) — One Move from 85+`;
    critique = `Your look works for ${rules.occasions[targetOccasion]?.label || targetOccasion}, with ${evalRes.layers.physicalFit.score}/100 physical stretch alignment. ${
      chainIssue?.detail || evalRes.layers.technical.issues[0] || evalRes.layers.contextual.issues[0] || 'Adding one purposeful layer or wiring a French Tuck / shoulder drape link will push this past the 80+ editorial threshold.'
    }`;
    if (recommendedItems[0]) {
      actionItems.push(`Recommended piece: "${recommendedItems[0].name}" (${recommendedItems[0].source === 'wardrobe' ? 'In your closet' : `${recommendedItems[0].brand} • $${recommendedItems[0].price}`}).`);
    }
    if (preferBudget && recommendedItems.find(i => i.source === 'preloved' || i.brand === 'UNIQLO')) {
      const valPick = recommendedItems.find(i => i.source === 'preloved' || i.brand === 'UNIQLO')!;
      actionItems.push(`Value pick: "${valPick.name}" at $${valPick.price} delivers high fit accuracy without luxury markup.`);
    } else {
      actionItems.push(`Style tip: Keep visual focus on your ${user.profile.waist}cm waist with a tucked hem or cropped outer shell.`);
    }
    if (bestPreset) {
      actionItems.push(`Compare against "${bestPreset.name}" (${bestPreset.gScore}/100) in the Presets bar.`);
    }
  }

  return {
    provider: 'editorial-nlg',
    headline,
    critique,
    actionItems: actionItems.slice(0, 3),
    recommendedItemIds: recommendedItems.map(i => i.id),
    recommendedPresetId: bestPreset?.id ?? null,
    timestamp: new Date().toLocaleTimeString(),
  };
}
