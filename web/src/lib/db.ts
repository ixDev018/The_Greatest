import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_RULES } from './gscore';
import { createGarmentSVG } from './svg-studio';
import type {
  ClothingItem,
  CommunityPost,
  Dispute,
  FashionRules,
  FitOfTheMonth,
  GarmentCategory,
  GarmentDimensions,
  GarmentSilhouette,
  GarmentSource,
  GarmentVibe,
  InvitedPartner,
  MarketGap,
  MirrorCheckEntry,
  PartnerStore,
  PresetOutfit,
  UserAccount,
} from './types';

let dbInstance: DatabaseSync | null = null;

function resolveDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH || './data/the-greatest.db';
  const abs = path.isAbsolute(configured) ? configured : path.join(process.cwd(), configured);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  return abs;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(resolveDbPath());
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stores (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      created_order INTEGER NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS presets (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS community_posts (
      id TEXT PRIMARY KEY,
      created_order INTEGER NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS market_gaps (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invited_partners (
      id TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mirror_history (
      id TEXT PRIMARY KEY,
      created_order INTEGER NOT NULL,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
  `);

  const row = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (!row || row.cnt === 0) {
    seedDatabase(db);
  }
  dbInstance = db;
  return db;
}

interface SeedCfg {
  id: string;
  name: string;
  brand: string;
  storeId?: string | null;
  ownerId?: string | null;
  sellerName?: string;
  source: GarmentSource;
  category: GarmentCategory;
  garmentType: string;
  silhouette: GarmentSilhouette;
  color: string;
  vibe: GarmentVibe;
  price: number;
  originalPrice?: number | null;
  condition?: string;
  sizeLabel?: string;
  dimensions: GarmentDimensions;
  sizeChart?: Record<string, GarmentDimensions> | null;
  stretchPct?: number;
  stock?: number;
  boosted?: boolean;
  clicks?: number;
  sales?: number;
  predictedReturnRate?: number;
  returnIssueNote?: string;
}

function makeItem(cfg: SeedCfg): ClothingItem {
  return {
    id: cfg.id,
    name: cfg.name,
    brand: cfg.brand,
    storeId: cfg.storeId ?? null,
    ownerId: cfg.ownerId ?? null,
    sellerName: cfg.sellerName ?? cfg.brand,
    source: cfg.source,
    category: cfg.category,
    garmentType: cfg.garmentType,
    silhouette: cfg.silhouette,
    color: cfg.color,
    vibe: cfg.vibe,
    price: cfg.price,
    originalPrice: cfg.originalPrice ?? null,
    condition: cfg.condition ?? (cfg.source === 'brand' ? 'Brand New' : 'Owned'),
    sizeLabel: cfg.sizeLabel ?? 'M',
    dimensions: cfg.dimensions,
    sizeChart: cfg.sizeChart ?? null,
    stretchPct: cfg.stretchPct ?? 0,
    stock: cfg.stock ?? (cfg.source === 'brand' ? 14 : 1),
    boosted: Boolean(cfg.boosted),
    clicks: cfg.clicks ?? 110,
    sales: cfg.sales ?? 14,
    predictedReturnRate: cfg.predictedReturnRate ?? 8.2,
    returnIssueNote: cfg.returnIssueNote ?? '',
    purchasedViaPlatform: false,
    listedForSale: false,
    image: createGarmentSVG(cfg.garmentType, cfg.color, cfg.silhouette),
  };
}

export function seedDatabase(db: DatabaseSync): void {
  db.exec(`
    DELETE FROM users;
    DELETE FROM stores;
    DELETE FROM items;
    DELETE FROM presets;
    DELETE FROM community_posts;
    DELETE FROM disputes;
    DELETE FROM market_gaps;
    DELETE FROM invited_partners;
    DELETE FROM mirror_history;
    DELETE FROM app_config;
  `);

  const users: UserAccount[] = [
    {
      id: 'u1',
      name: 'Maya Lin',
      handle: '@mayalin',
      email: 'maya.lin@thegreatest.style',
      role: 'user',
      status: 'Active',
      tokens: 240,
      joined: '2026-02-14',
      profile: {
        height: 168,
        weight: 59,
        bodyShape: 'Hourglass',
        chest: 88,
        waist: 68,
        hips: 94,
        inseam: 76,
        styleSlider: 45,
        onboardingComplete: true,
      },
      taste: {
        likedVibes: { minimalist: 2, 'smart-casual': 1 },
        likedColors: { black: 2, ivory: 1, camel: 1 },
        likedBrands: { UNIQLO: 1, 'ATELIER NOIR': 2 },
        likedPresetIds: ['pre-1'],
      },
    },
    {
      id: 'u2',
      name: 'Julian Vance',
      handle: '@julianv',
      email: 'julian.vance@thegreatest.style',
      role: 'user',
      status: 'Active',
      tokens: 410,
      joined: '2026-01-22',
      profile: { height: 181, weight: 74, bodyShape: 'Inverted Triangle', chest: 100, waist: 81, hips: 96, inseam: 82, styleSlider: 65, onboardingComplete: true },
      taste: { likedVibes: { 'avant-garde': 2 }, likedColors: { vermilion: 2 }, likedBrands: {}, likedPresetIds: [] },
    },
    {
      id: 'u3',
      name: 'Sora Takahashi',
      handle: '@sora.archive',
      email: 'sora.t@thegreatest.style',
      role: 'user',
      status: 'Active',
      tokens: 580,
      joined: '2025-11-08',
      profile: { height: 163, weight: 53, bodyShape: 'Rectangle', chest: 83, waist: 65, hips: 89, inseam: 73, styleSlider: 78, onboardingComplete: true },
      taste: { likedVibes: { streetwear: 2 }, likedColors: { charcoal: 2 }, likedBrands: {}, likedPresetIds: [] },
    },
  ];

  const stores: PartnerStore[] = [
    { id: 's1', name: 'ATELIER NOIR', tagline: 'Architectural Minimalism & Precision Tailoring', city: 'Paris / NYC', verified: true, status: 'Verified', commissionRate: 12, avgRating: 4.9 },
    { id: 's4', name: 'UNIQLO', tagline: 'LifeWear Essentials & High-Stretch Everyday Tailoring', city: 'Tokyo / Global', verified: true, status: 'Verified', commissionRate: 8, avgRating: 4.8 },
    { id: 's2', name: 'KINETIC ARCHIVE', tagline: 'Technical Streetwear & Modular Utility', city: 'Tokyo / Seoul', verified: true, status: 'Verified', commissionRate: 10, avgRating: 4.7 },
    { id: 's3', name: 'MAISON VERMILION', tagline: 'Avant-Garde Evening & Sculptural Color', city: 'Milan / London', verified: true, status: 'Verified', commissionRate: 14, avgRating: 4.8 },
  ];

  const items: ClothingItem[] = [
    // MY WARDROBE (Uploaded / Owned by u1 Maya Lin: 8 items)
    makeItem({ id: 'TG-001', name: 'Heavyweight Boxy Ivory Tee', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'tops', garmentType: 'tee', silhouette: 'relaxed', color: 'ivory', vibe: 'minimalist', price: 0, sizeLabel: 'S', dimensions: { chest: 94, length: 62 }, stretchPct: 8 }),
    makeItem({ id: 'TG-002', name: 'Fine-Rib Fitted Black Turtleneck', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'tops', garmentType: 'knit', silhouette: 'fitted', color: 'black', vibe: 'minimalist', price: 0, sizeLabel: 'S', dimensions: { chest: 82, length: 60 }, stretchPct: 18 }),
    makeItem({ id: 'TG-003', name: 'Acid Neon Oversized Graphic Hoodie', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'tops', garmentType: 'hoodie', silhouette: 'oversized', color: 'neon-lime', vibe: 'streetwear', price: 0, sizeLabel: 'L', dimensions: { chest: 118, length: 74 }, stretchPct: 6 }),
    makeItem({ id: 'TG-004', name: 'High-Waist Tailored Charcoal Trousers', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'bottoms', garmentType: 'trousers', silhouette: 'tailored', color: 'charcoal', vibe: 'smart-casual', price: 0, sizeLabel: 'S', dimensions: { waist: 70, hips: 98, inseam: 76 }, stretchPct: 4 }),
    makeItem({ id: 'TG-005', name: 'Vintage Raw Indigo Straight Denim', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'bottoms', garmentType: 'jeans', silhouette: 'tailored', color: 'navy', vibe: 'casual', price: 0, sizeLabel: '27', dimensions: { waist: 71, hips: 96, inseam: 75 }, stretchPct: 2 }),
    makeItem({ id: 'TG-006', name: 'Oversized Sand Camel Wool Trench', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'outerwear', garmentType: 'trench', silhouette: 'oversized', color: 'camel', vibe: 'minimalist', price: 0, sizeLabel: 'M', dimensions: { chest: 102, length: 112 }, stretchPct: 0 }),
    makeItem({ id: 'TG-007', name: 'Square-Toe Obsidian Chelsea Boots', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'shoes', garmentType: 'boots', silhouette: 'tailored', color: 'black', vibe: 'minimalist', price: 0, sizeLabel: 'EU 38', dimensions: { length: 24.5 }, stretchPct: 0 }),
    makeItem({ id: 'TG-008', name: 'Architectural Acetate Cat-Eye Shades', brand: 'Uploaded', ownerId: 'u1', source: 'wardrobe', category: 'accessories', garmentType: 'sunglasses', silhouette: 'tailored', color: 'black', vibe: 'avant-garde', price: 0, sizeLabel: 'One Size', dimensions: {}, stretchPct: 0 }),

    // UNIQLO OFFICIAL PARTNER (Matches Page 4 Presets wireframe!)
    makeItem({
      id: 'TG-215', name: 'UNIQLO U AIRism Oversized Crew Tee', brand: 'UNIQLO', storeId: 's4', source: 'brand', category: 'tops', garmentType: 'tee', silhouette: 'relaxed', color: 'white', vibe: 'minimalist', price: 24, sizeLabel: 'S',
      dimensions: { chest: 95, length: 64 }, sizeChart: { XS: { chest: 89, length: 62 }, S: { chest: 95, length: 64 }, M: { chest: 101, length: 66 }, L: { chest: 107, length: 68 } },
      stretchPct: 12, stock: 42, boosted: true, clicks: 482, sales: 91, predictedReturnRate: 4.8,
    }),
    makeItem({
      id: 'TG-216', name: 'UNIQLO Wide Pleated Drape Trousers', brand: 'UNIQLO', storeId: 's4', source: 'brand', category: 'bottoms', garmentType: 'trousers', silhouette: 'relaxed', color: 'camel', vibe: 'smart-casual', price: 49, sizeLabel: 'S',
      dimensions: { waist: 69, hips: 97, inseam: 76 }, sizeChart: { XS: { waist: 64, hips: 92, inseam: 74 }, S: { waist: 69, hips: 97, inseam: 76 }, M: { waist: 75, hips: 103, inseam: 77 }, L: { waist: 82, hips: 109, inseam: 78 } },
      stretchPct: 8, stock: 34, boosted: false, clicks: 390, sales: 74, predictedReturnRate: 6.1,
    }),
    makeItem({
      id: 'TG-217', name: 'UNIQLO Merino Ribbed Mock Sweater', brand: 'UNIQLO', storeId: 's4', source: 'brand', category: 'tops', garmentType: 'knit', silhouette: 'fitted', color: 'navy', vibe: 'smart-casual', price: 39, sizeLabel: 'S',
      dimensions: { chest: 84, length: 60 }, sizeChart: { XS: { chest: 79, length: 58 }, S: { chest: 84, length: 60 }, M: { chest: 90, length: 62 }, L: { chest: 96, length: 64 } },
      stretchPct: 18, stock: 29, boosted: false, clicks: 315, sales: 56, predictedReturnRate: 5.2,
    }),

    // ATELIER NOIR
    makeItem({
      id: 'TG-201', name: 'Sculpted Wool Cropped Blazer', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'outerwear', garmentType: 'blazer', silhouette: 'fitted', color: 'black', vibe: 'formal', price: 420, sizeLabel: 'S',
      dimensions: { chest: 82, length: 56 }, sizeChart: { XS: { chest: 78, length: 54 }, S: { chest: 82, length: 56 }, M: { chest: 92, length: 58 }, L: { chest: 98, length: 60 } },
      stretchPct: 0, stock: 9, boosted: true, clicks: 312, sales: 24, predictedReturnRate: 27.8,
      returnIssueNote: 'Size S runs 6cm narrow across chest with 0% stretch; 72% of returns cite shoulder/bust tightness.',
    }),
    makeItem({
      id: 'TG-202', name: 'Crisp Poplin Architectural Shirt', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'tops', garmentType: 'shirt', silhouette: 'tailored', color: 'white', vibe: 'formal', price: 195, sizeLabel: 'S',
      dimensions: { chest: 93, length: 67 }, sizeChart: { XS: { chest: 88, length: 65 }, S: { chest: 93, length: 67 }, M: { chest: 99, length: 69 }, L: { chest: 106, length: 71 } },
      stretchPct: 3, stock: 22, clicks: 245, sales: 31, predictedReturnRate: 6.4,
    }),
    makeItem({
      id: 'TG-203', name: 'Fluid Double-Pleat Obsidian Trousers', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'bottoms', garmentType: 'trousers', silhouette: 'relaxed', color: 'black', vibe: 'formal', price: 280, sizeLabel: 'S',
      dimensions: { waist: 71, hips: 98, inseam: 77 }, sizeChart: { XS: { waist: 66, hips: 92, inseam: 75 }, S: { waist: 71, hips: 98, inseam: 77 }, M: { waist: 77, hips: 104, inseam: 78 }, L: { waist: 84, hips: 110, inseam: 79 } },
      stretchPct: 6, stock: 16, clicks: 289, sales: 29, predictedReturnRate: 7.2,
    }),
    makeItem({
      id: 'TG-204', name: 'Brushed Leather Penny Loafers', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'shoes', garmentType: 'loafers', silhouette: 'tailored', color: 'black', vibe: 'formal', price: 340, sizeLabel: 'EU 38',
      dimensions: { length: 24.5 }, sizeChart: { 'EU 37': { length: 23.8 }, 'EU 38': { length: 24.5 }, 'EU 39': { length: 25.2 }, 'EU 40': { length: 26.0 } },
      stretchPct: 0, stock: 4, clicks: 198, sales: 19, predictedReturnRate: 9.1,
    }),
    makeItem({
      id: 'TG-205', name: 'Monolith Structured Leather Tote', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'accessories', garmentType: 'bag', silhouette: 'tailored', color: 'black', vibe: 'minimalist', price: 390, sizeLabel: 'One Size',
      dimensions: {}, stretchPct: 0, stock: 11, clicks: 174, sales: 14, predictedReturnRate: 3.1,
    }),
    makeItem({
      id: 'TG-206', name: 'Cashmere-Silk Mock Neck Knit', brand: 'ATELIER NOIR', storeId: 's1', source: 'brand', category: 'tops', garmentType: 'knit', silhouette: 'fitted', color: 'camel', vibe: 'smart-casual', price: 245, sizeLabel: 'S',
      dimensions: { chest: 84, length: 61 }, sizeChart: { XS: { chest: 80, length: 59 }, S: { chest: 84, length: 61 }, M: { chest: 90, length: 63 }, L: { chest: 96, length: 65 } },
      stretchPct: 16, stock: 0, clicks: 210, sales: 38, predictedReturnRate: 5.5,
    }),

    // KINETIC ARCHIVE
    makeItem({
      id: 'TG-207', name: 'Tech-Shell Articulated Olive Cargo', brand: 'KINETIC ARCHIVE', storeId: 's2', source: 'brand', category: 'bottoms', garmentType: 'cargo', silhouette: 'oversized', color: 'olive', vibe: 'streetwear', price: 265, sizeLabel: 'L',
      dimensions: { waist: 92, hips: 116, inseam: 79 }, sizeChart: { S: { waist: 72, hips: 98, inseam: 76 }, M: { waist: 80, hips: 106, inseam: 77 }, L: { waist: 92, hips: 116, inseam: 79 } },
      stretchPct: 2, stock: 12, clicks: 264, sales: 18, predictedReturnRate: 24.4,
      returnIssueNote: 'Oversized waist grading runs +14cm wider than standard; frequent waist-gap returns.',
    }),
    makeItem({
      id: 'TG-208', name: 'Cropped Cobalt Moto Technical Jacket', brand: 'KINETIC ARCHIVE', storeId: 's2', source: 'brand', category: 'outerwear', garmentType: 'jacket', silhouette: 'tailored', color: 'cobalt', vibe: 'streetwear', price: 360, sizeLabel: 'S',
      dimensions: { chest: 95, length: 58 }, sizeChart: { XS: { chest: 89, length: 56 }, S: { chest: 95, length: 58 }, M: { chest: 101, length: 60 }, L: { chest: 108, length: 62 } },
      stretchPct: 5, stock: 8, boosted: true, clicks: 342, sales: 27, predictedReturnRate: 11.2,
    }),
    makeItem({
      id: 'TG-209', name: 'Monochrome Runner Low Sneakers', brand: 'KINETIC ARCHIVE', storeId: 's2', source: 'brand', category: 'shoes', garmentType: 'sneakers', silhouette: 'relaxed', color: 'white', vibe: 'streetwear', price: 230, sizeLabel: 'EU 38',
      dimensions: { length: 24.5 }, sizeChart: { 'EU 37': { length: 23.8 }, 'EU 38': { length: 24.5 }, 'EU 39': { length: 25.2 }, 'EU 40': { length: 26.0 } },
      stretchPct: 0, stock: 19, clicks: 410, sales: 52, predictedReturnRate: 8.4,
    }),
    makeItem({
      id: 'TG-210', name: 'Heavy Terry Charcoal Zip Hoodie', brand: 'KINETIC ARCHIVE', storeId: 's2', source: 'brand', category: 'tops', garmentType: 'hoodie', silhouette: 'relaxed', color: 'charcoal', vibe: 'casual', price: 185, sizeLabel: 'S',
      dimensions: { chest: 98, length: 65 }, sizeChart: { S: { chest: 98, length: 65 }, M: { chest: 106, length: 67 }, L: { chest: 114, length: 70 } },
      stretchPct: 10, stock: 3, clicks: 185, sales: 21, predictedReturnRate: 9.8,
    }),

    // MAISON VERMILION
    makeItem({
      id: 'TG-211', name: 'Editorial Vermilion Double-Breasted Blazer', brand: 'MAISON VERMILION', storeId: 's3', source: 'brand', category: 'outerwear', garmentType: 'blazer', silhouette: 'tailored', color: 'vermilion', vibe: 'avant-garde', price: 540, sizeLabel: 'S',
      dimensions: { chest: 94, length: 70 }, sizeChart: { XS: { chest: 88, length: 68 }, S: { chest: 94, length: 70 }, M: { chest: 100, length: 72 }, L: { chest: 106, length: 74 } },
      stretchPct: 4, stock: 7, boosted: true, clicks: 390, sales: 22, predictedReturnRate: 10.5,
    }),
    makeItem({
      id: 'TG-212', name: 'Oxblood Silk-Bias Pleated Midi Skirt', brand: 'MAISON VERMILION', storeId: 's3', source: 'brand', category: 'bottoms', garmentType: 'skirt', silhouette: 'fitted', color: 'burgundy', vibe: 'formal', price: 310, sizeLabel: 'S',
      dimensions: { waist: 68, hips: 96, inseam: 74 }, sizeChart: { XS: { waist: 63, hips: 90, inseam: 72 }, S: { waist: 68, hips: 96, inseam: 74 }, M: { waist: 74, hips: 102, inseam: 75 } },
      stretchPct: 6, stock: 10, clicks: 278, sales: 19, predictedReturnRate: 12.1,
    }),
    makeItem({
      id: 'TG-213', name: 'Emerald Satin Draped Evening Shirt', brand: 'MAISON VERMILION', storeId: 's3', source: 'brand', category: 'tops', garmentType: 'shirt', silhouette: 'relaxed', color: 'emerald', vibe: 'avant-garde', price: 295, sizeLabel: 'S',
      dimensions: { chest: 95, length: 66 }, sizeChart: { XS: { chest: 90, length: 64 }, S: { chest: 95, length: 66 }, M: { chest: 101, length: 68 } },
      stretchPct: 4, stock: 6, clicks: 218, sales: 15, predictedReturnRate: 21.6,
      returnIssueNote: 'Bias-cut silk collar shifts on narrower shoulders; moderate sizing feedback.',
    }),
    makeItem({
      id: 'TG-214', name: 'Liquid Silver Sculptural Mini Bag', brand: 'MAISON VERMILION', storeId: 's3', source: 'brand', category: 'accessories', garmentType: 'bag', silhouette: 'tailored', color: 'silver', vibe: 'avant-garde', price: 320, sizeLabel: 'One Size',
      dimensions: {}, stretchPct: 0, stock: 5, clicks: 302, sales: 26, predictedReturnRate: 4.2,
    }),

    // PRE-LOVED MARKETPLACE (10 items)
    makeItem({ id: 'TG-301', name: 'Archive Tailored Navy Wool Blazer', brand: 'Celine (Archive)', ownerId: 'u3', sellerName: '@sora.archive', source: 'preloved', category: 'outerwear', garmentType: 'blazer', silhouette: 'tailored', color: 'navy', vibe: 'formal', price: 185, originalPrice: 520, condition: 'Like New', sizeLabel: 'S', dimensions: { chest: 93, length: 68 }, stretchPct: 3 }),
    makeItem({ id: 'TG-302', name: 'Pre-Loved Crisp Ivory Poplin Shirt', brand: 'The Row (2nd-Hand)', ownerId: 'u3', sellerName: '@sora.archive', source: 'preloved', category: 'tops', garmentType: 'shirt', silhouette: 'tailored', color: 'ivory', vibe: 'minimalist', price: 88, originalPrice: 240, condition: 'Mint', sizeLabel: 'S', dimensions: { chest: 92, length: 66 }, stretchPct: 4 }),
    makeItem({ id: 'TG-303', name: 'Pre-Loved Pleated Obsidian Trousers', brand: 'Toteme (2nd-Hand)', ownerId: 'u2', sellerName: '@julianv', source: 'preloved', category: 'bottoms', garmentType: 'trousers', silhouette: 'tailored', color: 'black', vibe: 'formal', price: 115, originalPrice: 310, condition: 'Gently Worn', sizeLabel: 'S', dimensions: { waist: 70, hips: 97, inseam: 76 }, stretchPct: 5 }),
    makeItem({ id: 'TG-304', name: 'Vintage Camel Cashmere Sweater', brand: 'Max Mara (Archive)', ownerId: 'u3', sellerName: '@sora.archive', source: 'preloved', category: 'tops', garmentType: 'knit', silhouette: 'fitted', color: 'camel', vibe: 'smart-casual', price: 96, originalPrice: 290, condition: 'Like New', sizeLabel: 'S', dimensions: { chest: 85, length: 60 }, stretchPct: 16 }),
    makeItem({ id: 'TG-305', name: 'Archive Vermilion Structured Jacket', brand: 'Helmut Lang (2nd-Hand)', ownerId: 'u2', sellerName: '@julianv', source: 'preloved', category: 'outerwear', garmentType: 'jacket', silhouette: 'tailored', color: 'vermilion', vibe: 'avant-garde', price: 210, originalPrice: 580, condition: 'Like New', sizeLabel: 'S', dimensions: { chest: 94, length: 62 }, stretchPct: 4 }),
    makeItem({ id: 'TG-306', name: 'Pre-Loved Oxblood Satin Midi Skirt', brand: 'Vince (2nd-Hand)', ownerId: 'u3', sellerName: '@sora.archive', source: 'preloved', category: 'bottoms', garmentType: 'skirt', silhouette: 'fitted', color: 'burgundy', vibe: 'smart-casual', price: 92, originalPrice: 280, condition: 'Mint', sizeLabel: 'S', dimensions: { waist: 69, hips: 96, inseam: 74 }, stretchPct: 6 }),
    makeItem({ id: 'TG-307', name: 'Pre-Loved Glossy Black Loafers', brand: 'G.H. Bass x Studio', ownerId: 'u2', sellerName: '@julianv', source: 'preloved', category: 'shoes', garmentType: 'loafers', silhouette: 'tailored', color: 'black', vibe: 'formal', price: 118, originalPrice: 295, condition: 'Gently Worn', sizeLabel: 'EU 38', dimensions: { length: 24.5 }, stretchPct: 0 }),
    makeItem({ id: 'TG-308', name: 'Pre-Loved Minimalist White Court Sneakers', brand: 'Common Projects', ownerId: 'u2', sellerName: '@julianv', source: 'preloved', category: 'shoes', garmentType: 'sneakers', silhouette: 'tailored', color: 'white', vibe: 'casual', price: 125, originalPrice: 395, condition: 'Gently Worn', sizeLabel: 'EU 38', dimensions: { length: 24.5 }, stretchPct: 0 }),
    makeItem({ id: 'TG-309', name: 'Archive Sculptural Gold-Buckle Belt', brand: 'Jil Sander (2nd-Hand)', ownerId: 'u3', sellerName: '@sora.archive', source: 'preloved', category: 'accessories', garmentType: 'belt', silhouette: 'tailored', color: 'black', vibe: 'minimalist', price: 68, originalPrice: 195, condition: 'Like New', sizeLabel: 'One Size', dimensions: {}, stretchPct: 0 }),
    makeItem({ id: 'TG-310', name: 'Retro Mustard Cropped Denim Jacket', brand: 'Archive Street', ownerId: 'u2', sellerName: '@julianv', source: 'preloved', category: 'outerwear', garmentType: 'jacket', silhouette: 'fitted', color: 'mustard', vibe: 'casual', price: 78, originalPrice: 220, condition: 'Vintage', sizeLabel: 'XS', dimensions: { chest: 80, length: 53 }, stretchPct: 0 }),
  ];

  // ALGORITHMIC PRESETS (PRD Page 4 — mixing Uploaded + UNIQLO + Official Brands + Pre-Loved)
  const presets: PresetOutfit[] = [
    {
      id: 'pre-1',
      name: 'Tokyo Minimalist Edit',
      tagline: 'Blends your Uploaded turtleneck & trench with UNIQLO wide pleated drape trousers.',
      occasion: 'work',
      vibe: 'minimalist',
      itemIds: ['TG-002', 'TG-216', 'TG-006', 'TG-007'],
      connections: [
        { sourceItemId: 'TG-006', targetItemId: 'TG-002', relation: 'worn-open-over' },
        { sourceItemId: 'TG-002', targetItemId: 'TG-216', relation: 'tucked-into' },
        { sourceItemId: 'TG-216', targetItemId: 'TG-007', relation: 'draped-over-shoe' },
      ],
      tags: ['1:2 Golden Ratio', 'Closet-First', 'Zero Clash'],
      sourceBadges: ['Uploaded', 'UNIQLO', 'Uploaded'],
    },
    {
      id: 'pre-2',
      name: 'LifeWear Smart Casual',
      tagline: 'Breathable UNIQLO staples paired with your uploaded indigo denim & clean runners.',
      occasion: 'casual',
      vibe: 'casual',
      itemIds: ['TG-215', 'TG-005', 'TG-209', 'TG-008'],
      connections: [
        { sourceItemId: 'TG-215', targetItemId: 'TG-005', relation: 'french-tuck' },
        { sourceItemId: 'TG-005', targetItemId: 'TG-209', relation: 'cuffed-above' },
        { sourceItemId: 'TG-008', targetItemId: 'TG-215', relation: 'paired-with' },
      ],
      tags: ['Under $260', 'High Stretch', 'Weekend'],
      sourceBadges: ['UNIQLO', 'Uploaded', 'KINETIC ARCHIVE'],
    },
    {
      id: 'pre-3',
      name: 'Vermilion Gallery Gala',
      tagline: 'High-impact architectural vermilion blazer over crisp poplin and fluid obsidian trousers.',
      occasion: 'formal',
      vibe: 'avant-garde',
      itemIds: ['TG-202', 'TG-203', 'TG-211', 'TG-204', 'TG-214'],
      connections: [
        { sourceItemId: 'TG-211', targetItemId: 'TG-202', relation: 'worn-open-over', modifiers: ['cuff-peek'] },
        { sourceItemId: 'TG-202', targetItemId: 'TG-203', relation: 'tucked-into' },
        { sourceItemId: 'TG-203', targetItemId: 'TG-204', relation: 'draped-over-shoe' },
        { sourceItemId: 'TG-214', targetItemId: 'TG-211', relation: 'paired-with' },
      ],
      tags: ['Editorial 95+', 'Statement Layer', 'Formal Ready'],
      sourceBadges: ['ATELIER NOIR', 'MAISON VERMILION'],
    },
    {
      id: 'pre-4',
      name: 'Circular Archive Tailoring',
      tagline: '100% Pre-Loved sustainable formal edit combining navy wool, ivory poplin, and penny loafers.',
      occasion: 'work',
      vibe: 'formal',
      itemIds: ['TG-302', 'TG-303', 'TG-301', 'TG-307', 'TG-309'],
      connections: [
        { sourceItemId: 'TG-301', targetItemId: 'TG-302', relation: 'worn-open-over' },
        { sourceItemId: 'TG-302', targetItemId: 'TG-303', relation: 'tucked-into' },
        { sourceItemId: 'TG-309', targetItemId: 'TG-303', relation: 'belted-over' },
        { sourceItemId: 'TG-303', targetItemId: 'TG-307', relation: 'cuffed-above' },
      ],
      tags: ['Circular Fashion', 'Save 64%', 'Pre-Loved'],
      sourceBadges: ['Pre-Loved', 'Archive'],
    },
    {
      id: 'pre-5',
      name: 'Oxblood Date-Night Contour',
      tagline: 'Fitted closet knit paired with silk-bias burgundy midi skirt & metallic mini bag.',
      occasion: 'date-night',
      vibe: 'smart-casual',
      itemIds: ['TG-002', 'TG-212', 'TG-007', 'TG-214'],
      connections: [
        { sourceItemId: 'TG-002', targetItemId: 'TG-212', relation: 'tucked-into' },
        { sourceItemId: 'TG-214', targetItemId: 'TG-002', relation: 'paired-with', modifiers: ['crossbody'] },
      ],
      tags: ['Waist Defined', 'Closet Mix', 'Evening'],
      sourceBadges: ['Uploaded', 'MAISON VERMILION'],
    },
    {
      id: 'pre-6',
      name: 'Cobalt Technical Afterhours',
      tagline: 'Cropped cobalt moto shell over UNIQLO merino knit and tailored obsidian trousers.',
      occasion: 'party',
      vibe: 'streetwear',
      itemIds: ['TG-217', 'TG-004', 'TG-208', 'TG-209'],
      connections: [
        { sourceItemId: 'TG-208', targetItemId: 'TG-217', relation: 'worn-open-over' },
        { sourceItemId: 'TG-217', targetItemId: 'TG-004', relation: 'tucked-into' },
        { sourceItemId: 'TG-004', targetItemId: 'TG-209', relation: 'cuffed-above' },
      ],
      tags: ['Analogous Blue', 'Smart-Street', 'Stretch Fit'],
      sourceBadges: ['UNIQLO', 'Uploaded', 'KINETIC ARCHIVE'],
    },
  ];

  const communityPosts: CommunityPost[] = [
    { id: 'cp-1', authorId: 'u3', authorName: 'Sora Takahashi', authorHandle: '@sora.archive', title: 'Tokyo Gallery Minimalist Monochrome', caption: 'Balanced oversized camel trench over fitted black knit and precision pleated trousers.', occasion: 'work', score: 96, itemIds: ['TG-002', 'TG-004', 'TG-006', 'TG-007', 'TG-008'], likes: 184, likedByMe: false, remixes: 32, createdAt: '2026-11-26', reported: false, reportReason: '', brokenLink: false },
    { id: 'cp-2', authorId: 'u2', authorName: 'Julian Vance', authorHandle: '@julianv', title: 'Vermilion Power Tailoring', caption: 'Statement double-breasted vermilion blazer anchored by optic white poplin and fluid obsidian trousers.', occasion: 'formal', score: 94, itemIds: ['TG-202', 'TG-203', 'TG-211', 'TG-204', 'TG-214'], likes: 247, likedByMe: true, remixes: 41, createdAt: '2026-11-25', reported: false, reportReason: '', brokenLink: false },
    { id: 'cp-3', authorId: 'u1', authorName: 'Maya Lin', authorHandle: '@mayalin', title: 'Sunday Coffee & UNIQLO Drape', caption: 'Clean UNIQLO AIRism crew paired with raw indigo denim and minimalist white runners.', occasion: 'casual', score: 91, itemIds: ['TG-215', 'TG-005', 'TG-209', 'TG-008'], likes: 129, likedByMe: false, remixes: 19, createdAt: '2026-11-24', reported: false, reportReason: '', brokenLink: false },
    { id: 'cp-4', authorId: 'u3', authorName: 'Sora Takahashi', authorHandle: '@sora.archive', title: 'Oxblood Afterhours Silhouette', caption: 'Fluid silk-bias oxblood midi skirt contrasted with fitted black knit and liquid silver mini bag.', occasion: 'date-night', score: 93, itemIds: ['TG-002', 'TG-212', 'TG-007', 'TG-214'], likes: 162, likedByMe: false, remixes: 24, createdAt: '2026-11-23', reported: false, reportReason: '', brokenLink: false },
    { id: 'cp-5', authorId: 'u2', authorName: 'Julian Vance', authorHandle: '@julianv', title: 'Cobalt Technical Contrast', caption: 'Cropped cobalt moto shell over crisp white shirt and black tailored trousers.', occasion: 'party', score: 89, itemIds: ['TG-202', 'TG-203', 'TG-208', 'TG-209'], likes: 118, likedByMe: false, remixes: 15, createdAt: '2026-11-21', reported: true, reportReason: 'User flagged uncredited affiliate promo link.', brokenLink: false },
    { id: 'cp-6', authorId: 'u3', authorName: 'Sora Takahashi', authorHandle: '@sora.archive', title: 'Second-Hand Savile Archive', caption: '100% Pre-Loved circular styling: archive navy blazer, ivory poplin, and penny loafers.', occasion: 'work', score: 92, itemIds: ['TG-302', 'TG-303', 'TG-301', 'TG-307', 'TG-309'], likes: 205, likedByMe: false, remixes: 38, createdAt: '2026-11-19', reported: false, reportReason: '', brokenLink: true },
    { id: 'cp-7', authorId: 'u1', authorName: 'Maya Lin', authorHandle: '@mayalin', title: 'Camel & Midnight Warmth', caption: 'Complementary navy & camel palette using high-stretch cashmere knit and tailored wool layering.', occasion: 'date-night', score: 88, itemIds: ['TG-304', 'TG-005', 'TG-301', 'TG-007'], likes: 94, likedByMe: false, remixes: 11, createdAt: '2026-11-17', reported: false, reportReason: '', brokenLink: true },
    { id: 'cp-8', authorId: 'u2', authorName: 'Julian Vance', authorHandle: '@julianv', title: 'Emerald Satin Atelier Edit', caption: 'Rich emerald satin shirt grounded by matte black tailored trousers and architectural leather tote.', occasion: 'party', score: 86, itemIds: ['TG-213', 'TG-203', 'TG-204', 'TG-205'], likes: 111, likedByMe: false, remixes: 14, createdAt: '2026-11-15', reported: true, reportReason: 'Duplicate look reported by community.', brokenLink: false },
  ];

  const fitOfTheMonth: FitOfTheMonth = {
    postId: 'cp-2',
    monthLabel: 'NOVEMBER 2026 // ISSUE 11',
    headline: 'VERMILION POWER TAILORING',
    editorNote: 'Selected by THE GREATEST Editorial Board for 1:2 silhouette balance, crisp color anchoring, and sub-2% return-risk physical fit accuracy.',
  };

  const disputes: Dispute[] = [
    { id: 'DSP-401', itemId: 'TG-301', itemName: 'Archive Tailored Navy Wool Blazer', buyer: '@mayalin', seller: '@sora.archive', amount: 185, reason: 'Sizing Discrepancy: Listed chest 93cm, measured 89cm pit-to-pit.', openedAt: '2026-11-26', status: 'Open' },
    { id: 'DSP-402', itemId: 'TG-307', itemName: 'Pre-Loved Glossy Black Loafers', buyer: '@sora.archive', seller: '@julianv', amount: 118, reason: 'Condition Mismatch: Minor heel scuff omitted from peer photos.', openedAt: '2026-11-24', status: 'Open' },
    { id: 'DSP-403', itemId: 'TG-305', itemName: 'Archive Vermilion Structured Jacket', buyer: '@mayalin', seller: '@julianv', amount: 210, reason: 'Transit Delay: Tracking stalled for 6 business days.', openedAt: '2026-11-20', status: 'Resolved (Release to Seller)' },
  ];

  const marketGaps: MarketGap[] = [
    { id: 'mg1', segment: 'High-Stretch Formal Blazers (XS-XL)', location: 'New York', gender: 'Womenswear', season: 'Fall/Winter', demand: 94, supply: 31, gapScore: 63, estMonthlyGMV: '$142k' },
    { id: 'mg2', segment: 'Tall-Inseam Tailored Trousers (82cm+)', location: 'London', gender: 'Unisex', season: 'Fall/Winter', demand: 88, supply: 24, gapScore: 64, estMonthlyGMV: '$118k' },
    { id: 'mg3', segment: 'Petite Oversized Wool Trenches', location: 'Tokyo', gender: 'Womenswear', season: 'Fall/Winter', demand: 91, supply: 38, gapScore: 53, estMonthlyGMV: '$104k' },
    { id: 'mg4', segment: 'Breathable Linen Architectural Suits', location: 'Paris', gender: 'Menswear', season: 'Spring/Summer', demand: 86, supply: 29, gapScore: 57, estMonthlyGMV: '$96k' },
    { id: 'mg5', segment: 'Zero-Break Wide Technical Cargos', location: 'Tokyo', gender: 'Menswear', season: 'Spring/Summer', demand: 82, supply: 36, gapScore: 46, estMonthlyGMV: '$81k' },
    { id: 'mg6', segment: 'Sculptural Vermilion Evening Separates', location: 'Los Angeles', gender: 'Womenswear', season: 'Resort', demand: 89, supply: 22, gapScore: 67, estMonthlyGMV: '$134k' },
    { id: 'mg7', segment: 'Minimalist Wide-Fit Leather Loafers', location: 'London', gender: 'Unisex', season: 'Spring/Summer', demand: 79, supply: 30, gapScore: 49, estMonthlyGMV: '$74k' },
    { id: 'mg8', segment: 'Lightweight Cashmere Resort Knits', location: 'Paris', gender: 'Unisex', season: 'Resort', demand: 84, supply: 33, gapScore: 51, estMonthlyGMV: '$89k' },
  ];

  const invitedPartners: InvitedPartner[] = [
    { id: 'inv-1', boutique: 'Kuroda Tailoring Co.', email: 'buyers@kurodatailoring.jp', segment: 'Petite Oversized Wool Trenches', sentAt: '2026-11-22', status: 'Invited' },
  ];

  const insUser = db.prepare('INSERT INTO users (id, json) VALUES (?, ?)');
  users.forEach(u => insUser.run(u.id, JSON.stringify(u)));

  const insStore = db.prepare('INSERT INTO stores (id, json) VALUES (?, ?)');
  stores.forEach(s => insStore.run(s.id, JSON.stringify(s)));

  const insItem = db.prepare('INSERT INTO items (id, created_order, json) VALUES (?, ?, ?)');
  items.forEach((it, idx) => insItem.run(it.id, idx + 1, JSON.stringify(it)));

  const insPreset = db.prepare('INSERT INTO presets (id, json) VALUES (?, ?)');
  presets.forEach(p => insPreset.run(p.id, JSON.stringify(p)));

  const insPost = db.prepare('INSERT INTO community_posts (id, created_order, json) VALUES (?, ?, ?)');
  communityPosts.forEach((p, idx) => insPost.run(p.id, idx + 1, JSON.stringify(p)));

  const insDispute = db.prepare('INSERT INTO disputes (id, json) VALUES (?, ?)');
  disputes.forEach(d => insDispute.run(d.id, JSON.stringify(d)));

  const insGap = db.prepare('INSERT INTO market_gaps (id, json) VALUES (?, ?)');
  marketGaps.forEach(g => insGap.run(g.id, JSON.stringify(g)));

  const insInv = db.prepare('INSERT INTO invited_partners (id, json) VALUES (?, ?)');
  invitedPartners.forEach(iv => insInv.run(iv.id, JSON.stringify(iv)));

  const insCfg = db.prepare('INSERT INTO app_config (key, json) VALUES (?, ?)');
  insCfg.run('rules', JSON.stringify(DEFAULT_RULES));
  insCfg.run('fitOfTheMonth', JSON.stringify(fitOfTheMonth));
}

function readAll<T>(table: string, orderBy?: string): T[] {
  const db = getDb();
  const sql = orderBy ? `SELECT json FROM ${table} ORDER BY ${orderBy}` : `SELECT json FROM ${table}`;
  const rows = db.prepare(sql).all() as Array<{ json: string }>;
  return rows.map(r => JSON.parse(r.json) as T);
}

export function getAllUsers(): UserAccount[] { return readAll<UserAccount>('users'); }
export function getUserById(id: string): UserAccount | null {
  const row = getDb().prepare('SELECT json FROM users WHERE id = ?').get(id) as { json: string } | undefined;
  return row ? JSON.parse(row.json) : null;
}
export function saveUser(user: UserAccount): void {
  getDb().prepare('INSERT OR REPLACE INTO users (id, json) VALUES (?, ?)').run(user.id, JSON.stringify(user));
}

export function getAllStores(): PartnerStore[] { return readAll<PartnerStore>('stores'); }
export function saveStore(store: PartnerStore): void {
  getDb().prepare('INSERT OR REPLACE INTO stores (id, json) VALUES (?, ?)').run(store.id, JSON.stringify(store));
}

export function getAllItems(): ClothingItem[] { return readAll<ClothingItem>('items', 'created_order ASC'); }
export function getItemById(id: string): ClothingItem | null {
  const row = getDb().prepare('SELECT json FROM items WHERE id = ?').get(id) as { json: string } | undefined;
  return row ? JSON.parse(row.json) : null;
}
export function upsertItem(item: ClothingItem, prepend = false): void {
  const db = getDb();
  const existing = db.prepare('SELECT created_order FROM items WHERE id = ?').get(item.id) as { created_order: number } | undefined;
  let order = existing?.created_order;
  if (order === undefined) {
    const agg = db.prepare(prepend ? 'SELECT MIN(created_order) as v FROM items' : 'SELECT MAX(created_order) as v FROM items').get() as { v: number | null };
    order = prepend ? (agg.v ?? 1) - 1 : (agg.v ?? 0) + 1;
  }
  db.prepare('INSERT OR REPLACE INTO items (id, created_order, json) VALUES (?, ?, ?)').run(item.id, order, JSON.stringify(item));
}
export function deleteItemById(id: string): void {
  getDb().prepare('DELETE FROM items WHERE id = ?').run(id);
}
export function deleteUserWardrobeItems(userId: string): void {
  const items = getAllItems();
  const del = getDb().prepare('DELETE FROM items WHERE id = ?');
  items.filter(i => i.source === 'wardrobe' && i.ownerId === userId).forEach(i => del.run(i.id));
}

export function getAllPresets(): PresetOutfit[] { return readAll<PresetOutfit>('presets'); }
export function getAllCommunityPosts(): CommunityPost[] { return readAll<CommunityPost>('community_posts', 'created_order ASC'); }
export function upsertCommunityPost(post: CommunityPost, prepend = false): void {
  const db = getDb();
  const existing = db.prepare('SELECT created_order FROM community_posts WHERE id = ?').get(post.id) as { created_order: number } | undefined;
  let order = existing?.created_order;
  if (order === undefined) {
    const agg = db.prepare(prepend ? 'SELECT MIN(created_order) as v FROM community_posts' : 'SELECT MAX(created_order) as v FROM community_posts').get() as { v: number | null };
    order = prepend ? (agg.v ?? 1) - 1 : (agg.v ?? 0) + 1;
  }
  db.prepare('INSERT OR REPLACE INTO community_posts (id, created_order, json) VALUES (?, ?, ?)').run(post.id, order, JSON.stringify(post));
}
export function deleteCommunityPost(id: string): void {
  getDb().prepare('DELETE FROM community_posts WHERE id = ?').run(id);
}

export function getAllDisputes(): Dispute[] { return readAll<Dispute>('disputes'); }
export function saveDispute(d: Dispute): void {
  getDb().prepare('INSERT OR REPLACE INTO disputes (id, json) VALUES (?, ?)').run(d.id, JSON.stringify(d));
}

export function getAllMarketGaps(): MarketGap[] { return readAll<MarketGap>('market_gaps'); }
export function getAllInvitedPartners(): InvitedPartner[] { return readAll<InvitedPartner>('invited_partners'); }
export function saveInvitedPartner(inv: InvitedPartner): void {
  getDb().prepare('INSERT OR REPLACE INTO invited_partners (id, json) VALUES (?, ?)').run(inv.id, JSON.stringify(inv));
}

export function getMirrorHistory(): MirrorCheckEntry[] { return readAll<MirrorCheckEntry>('mirror_history', 'created_order ASC'); }
export function addMirrorHistory(entry: MirrorCheckEntry): void {
  const db = getDb();
  const agg = db.prepare('SELECT MIN(created_order) as v FROM mirror_history').get() as { v: number | null };
  db.prepare('INSERT OR REPLACE INTO mirror_history (id, created_order, json) VALUES (?, ?, ?)').run(entry.id, (agg.v ?? 1) - 1, JSON.stringify(entry));
}
export function clearMirrorHistory(): void {
  getDb().exec('DELETE FROM mirror_history');
}

export function getRules(): FashionRules {
  const row = getDb().prepare('SELECT json FROM app_config WHERE key = ?').get('rules') as { json: string } | undefined;
  return row ? JSON.parse(row.json) : DEFAULT_RULES;
}
export function saveRules(rules: FashionRules): void {
  getDb().prepare('INSERT OR REPLACE INTO app_config (key, json) VALUES (?, ?)').run('rules', JSON.stringify(rules));
}

export function getFitOfTheMonth(): FitOfTheMonth {
  const row = getDb().prepare('SELECT json FROM app_config WHERE key = ?').get('fitOfTheMonth') as { json: string } | undefined;
  return row ? JSON.parse(row.json) : { postId: 'cp-2', monthLabel: 'NOVEMBER 2026', headline: 'VERMILION POWER TAILORING', editorNote: '' };
}
export function saveFitOfTheMonth(fotm: FitOfTheMonth): void {
  getDb().prepare('INSERT OR REPLACE INTO app_config (key, json) VALUES (?, ?)').run('fitOfTheMonth', JSON.stringify(fotm));
}

export function resetDatabase(): void {
  seedDatabase(getDb());
}
