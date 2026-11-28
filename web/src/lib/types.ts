export type Role = 'user' | 'store' | 'admin';
export type GarmentSource = 'wardrobe' | 'brand' | 'preloved';
export type GarmentCategory = 'tops' | 'bottoms' | 'outerwear' | 'shoes' | 'accessories';
export type GarmentSilhouette = 'fitted' | 'tailored' | 'relaxed' | 'oversized';
export type GarmentVibe = 'minimalist' | 'streetwear' | 'formal' | 'casual' | 'avant-garde' | 'smart-casual';

export interface GarmentDimensions {
  chest?: number;
  waist?: number;
  hips?: number;
  inseam?: number;
  length?: number;
}

export interface UserProfile {
  height: number;
  weight: number;
  bodyShape: string;
  chest: number;
  waist: number;
  hips: number;
  inseam: number;
  styleSlider: number; // 0 Tight/Fitted <-> 100 Loose/Baggy
  onboardingComplete: boolean;
}

export interface UserTasteSignals {
  likedVibes: Record<string, number>;
  likedColors: Record<string, number>;
  likedBrands: Record<string, number>;
  likedPresetIds: string[];
}

export interface UserAccount {
  id: string;
  name: string;
  handle: string;
  email: string;
  role: 'user';
  status: 'Active' | 'Suspended';
  tokens: number;
  joined: string;
  profile: UserProfile;
  taste: UserTasteSignals;
}

export interface PartnerStore {
  id: string;
  name: string;
  tagline: string;
  city: string;
  verified: boolean;
  status: 'Verified' | 'Paused';
  commissionRate: number;
  avgRating: number;
}

export interface ClothingItem {
  id: string;
  name: string;
  brand: string;
  storeId: string | null;
  ownerId: string | null;
  sellerName: string;
  source: GarmentSource;
  category: GarmentCategory;
  garmentType: string;
  silhouette: GarmentSilhouette;
  color: string;
  vibe: GarmentVibe;
  price: number;
  originalPrice: number | null;
  condition: string;
  sizeLabel: string;
  dimensions: GarmentDimensions;
  sizeChart: Record<string, GarmentDimensions> | null;
  stretchPct: number;
  stock: number;
  boosted: boolean;
  clicks: number;
  sales: number;
  predictedReturnRate: number;
  returnIssueNote: string;
  purchasedViaPlatform: boolean;
  listedForSale: boolean;
  image: string;
  backImage?: string;
  sideImage?: string;
  textureAtlasUrl?: string;
  bumpMapUrl?: string;
  fabricSwatchUrl?: string;
  textureAtlasVersion?: number;
  model3dUrl?: string;
  aiTagMeta?: {
    deepFashionClass: string;
    confidence: number;
    dominantHex: string;
  };
}

export interface CanvasEntry {
  instanceId: string;
  itemId: string;
  x: number;
  y: number;
  z: number;
  selectedSize: string;
}

export type StylingRelationType =
  | 'on-top-of'
  | 'worn-open-over'
  | 'draped-over'
  | 'tied-at-waist'
  | 'tucked-into'
  | 'french-tuck'
  | 'untucked-over'
  | 'belted-over'
  | 'cuffed-above'
  | 'tucked-into-boots'
  | 'draped-over-shoe'
  | 'paired-with';

export type StylingModifier =
  | 'hem-peek'
  | 'collar-peek'
  | 'cuff-peek'
  | 'sleeves-pushed'
  | 'sleeves-rolled'
  | 'knotted-front'
  | 'bloused-out'
  | 'crossbody'
  | 'color-echo';

export interface StylingConnection {
  id: string;
  sourceInstanceId: string;
  targetInstanceId: string;
  relation: StylingRelationType;
  modifiers?: StylingModifier[];
  note?: string;
}

export interface SerializedStylingConnection {
  sourceItemId: string;
  targetItemId: string;
  relation: StylingRelationType;
  modifiers?: StylingModifier[];
  note?: string;
}

export interface ConnectionEvaluation {
  connectionId: string;
  status: 'bonus' | 'valid' | 'caution' | 'conflict';
  scoreDelta: number;
  label: string;
  detail: string;
  quickFix?: {
    label: string;
    action: 'change-relation' | 'flip-direction' | 'size-up';
    targetRelation?: StylingRelationType;
    suggestedSize?: string;
    targetInstanceId?: string;
  };
}

export interface OccasionRule {
  label: string;
  idealVibes: string[];
  discouragedVibes: string[];
  requiredCategories: string[];
}

export interface FashionRules {
  weights: {
    technical: number;
    contextual: number;
    physicalFit: number;
  };
  thresholds: {
    notItBelow: number;
    publishAbove: number;
  };
  colorTheory: {
    neutrals: string[];
    complementaryPairs: [string, string][];
    analogousPairs: [string, string][];
    clashingPairs: [string, string][];
    maxAccentColors: number;
    clashPenalty: number;
    harmonyBonus: number;
  };
  silhouetteRules: {
    balancedCombos: [string, string][];
    imbalancedCombos: [string, string][];
    balanceBonus: number;
    imbalancePenalty: number;
  };
  occasions: Record<string, OccasionRule>;
  fitTolerance: {
    tightMinRatio: number;
    idealMinEaseCm: number;
    idealMaxEaseCm: number;
    looseMaxEaseCm: number;
  };
}

export interface GarmentFitResult {
  status: 'ideal' | 'tight' | 'loose';
  score: number;
  metricLabel: string;
  effectiveCm: number | null;
  userCm: number | null;
  detail: string;
}

export interface LayerBreakdown {
  score: number;
  weight: number;
  notes: string[];
  issues: string[];
}

export interface OutfitEvaluation {
  empty: boolean;
  score: number;
  isNotIt: boolean;
  canPublish: boolean;
  layers: {
    technical: LayerBreakdown;
    contextual: LayerBreakdown;
    physicalFit: LayerBreakdown & { itemFits: Record<string, GarmentFitResult> };
  };
  failureReasons: { tag: string; text: string }[];
  weakestEntry: (CanvasEntry & { item: ClothingItem }) | null;
  missingCategories: string[];
  connectionDiagnostics?: ConnectionEvaluation[];
}

export interface UpgradeCandidate {
  item: ClothingItem;
  bestSize: string;
  projectedScore: number;
  priorityScore?: number;
  delta: number;
}

export interface UpgradeSuggestions {
  mode: 'swap' | 'add';
  targetCategory: GarmentCategory;
  targetEntry: (CanvasEntry & { item: ClothingItem }) | null;
  bestOwned: UpgradeCandidate | null;
  bestBrand: UpgradeCandidate | null;
  bestPreloved: UpgradeCandidate | null;
  noSizeAvailable: boolean;
  styleTip: string | null;
}

export interface PresetOutfit {
  id: string;
  name: string;
  tagline: string;
  occasion: string;
  vibe: GarmentVibe;
  itemIds: string[];
  connections?: SerializedStylingConnection[];
  tags: string[];
  sourceBadges: string[];
}

export interface RankedPreset extends PresetOutfit {
  matchScore: number;
  gScore: number;
  ownedCount: number;
  matchReasons: string[];
  liked: boolean;
  items: ClothingItem[];
}

export interface InsightsResponse {
  provider: 'gemini' | 'openai' | 'editorial-nlg';
  headline: string;
  critique: string;
  actionItems: string[];
  recommendedItemIds: string[];
  recommendedPresetId: string | null;
  timestamp: string;
}

export interface SegmentResponse {
  engine: string;
  cutoutImage: string;
  deepFashionClass: string;
  suggestedCategory: GarmentCategory;
  suggestedGarmentType: string;
  suggestedColor: string;
  dominantHex: string;
  suggestedSilhouette: GarmentSilhouette;
  confidence: number;
  width?: number;
  height?: number;
  stages: { name: string; status: string; detail: string }[];
}

export interface TexturePrepResponse {
  engine: string;
  textureAtlasUrl: string;
  bumpMapUrl: string;
  fabricSwatchUrl?: string;
  fabricBumpUrl?: string;
  dominantHex?: string;
  sleeveHex?: string;
  atlasWidth: number;
  atlasHeight: number;
  hasBackView: boolean;
  atlasVersion?: number;
}

export interface Reconstruct3DResponse {
  available: boolean;
  status: 'ok' | 'unavailable' | 'fallback';
  engine: string;
  model3dUrl: string | null;
  glbBase64?: string | null;
  triangleCount?: number | null;
  textureSize?: number | null;
  builderVersion?: number;
  message: string;
}

export interface VtonResponse {
  engine: string;
  resultImage: string;
  segmentationPreview: string | null;
  latencyMs: number;
  stages: { stage: string; detail: string; status: 'done' | 'simulated' }[];
}

export interface CommunityPost {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  title: string;
  caption: string;
  occasion: string;
  score: number;
  itemIds: string[];
  connections?: SerializedStylingConnection[];
  likes: number;
  likedByMe: boolean;
  remixes: number;
  createdAt: string;
  reported: boolean;
  reportReason: string;
  brokenLink: boolean;
}

export interface FitOfTheMonth {
  postId: string;
  monthLabel: string;
  headline: string;
  editorNote: string;
}

export interface Dispute {
  id: string;
  itemId: string;
  itemName: string;
  buyer: string;
  seller: string;
  amount: number;
  reason: string;
  openedAt: string;
  status: string;
}

export interface MarketGap {
  id: string;
  segment: string;
  location: string;
  gender: string;
  season: string;
  demand: number;
  supply: number;
  gapScore: number;
  estMonthlyGMV: string;
}

export interface InvitedPartner {
  id: string;
  boutique: string;
  email: string;
  segment: string;
  sentAt: string;
  status: string;
}

export interface MirrorCheckEntry {
  id: string;
  date: string;
  score: number;
  headline: string;
  summary: string;
  waistLinePct: number;
  ratioLabel: string;
  findings: { type: 'fix' | 'pass'; zone: string; advice: string }[];
  thumb: string;
}

export interface BootstrapPayload {
  users: UserAccount[];
  stores: PartnerStore[];
  items: ClothingItem[];
  presets: PresetOutfit[];
  rules: FashionRules;
  communityPosts: CommunityPost[];
  fitOfTheMonth: FitOfTheMonth;
  disputes: Dispute[];
  marketGaps: MarketGap[];
  invitedPartners: InvitedPartner[];
  mirrorHistory: MirrorCheckEntry[];
  mlStatus: { online: boolean; url: string; engine: string };
}
