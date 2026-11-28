'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Link2, Maximize2, Minimize2, Sparkles, Sun, Upload } from 'lucide-react';
import { getColorHex, shadeHex } from '@/lib/svg-studio';
import {
  createAnatomicalLoft,
  createSculptedFoot,
  createSculptedHand,
  createSculptedHeadGroup,
  createVariableTube,
  getFabricBumpTexture,
  type LoftRing,
} from '@/lib/mannequin-geometry';
import {
  buildClientGarmentTextures,
  buildTshirtPatternTexture,
  fastHash,
  isRealGarmentImage,
} from '@/lib/garment-textures';
import { createOccasionHdriTexture, getOccasionHdriConfig } from '@/lib/occasion-hdri';
import { computeStylingGraphSummary, getConnectedInstanceIds } from '@/lib/styling-graph';
import type { CanvasEntry, ClothingItem, GarmentFitResult, StylingConnection, UserProfile } from '@/lib/types';

interface Mannequin3DProps {
  entries: Array<CanvasEntry & { item: ClothingItem }>;
  connections?: StylingConnection[];
  occasion?: string;
  userProfile: UserProfile;
  itemFits: Record<string, GarmentFitResult>;
  onRemoveItem: (instanceId: string) => void;
  onOpen2dFlatlay?: () => void;
  onAutoWire?: () => void;
}

type MannequinFinish = 'bisque' | 'natural' | 'obsidian';

const FINISH_PRESETS: Record<MannequinFinish, { label: string; color: string; roughness: number; metalness: number; clearcoat: number }> = {
  bisque:   { label: 'Bisque',   color: '#ECE7DF', roughness: 0.44, metalness: 0.02, clearcoat: 0.14 },
  natural:  { label: 'Natural',  color: '#D8B79E', roughness: 0.52, metalness: 0.01, clearcoat: 0.08 },
  obsidian: { label: 'Obsidian', color: '#222226', roughness: 0.34, metalness: 0.08, clearcoat: 0.25 },
};

interface CachedGarmentTextures {
  map: THREE.Texture;
  bumpMap: THREE.Texture | null;
  fabricMap: THREE.Texture | null;
  fabricBumpMap: THREE.Texture | null;
  tshirtPatternMap?: THREE.Texture | null;
}

interface TshirtGlbTemplate {
  geometry: THREE.BufferGeometry;
  normalMap: THREE.Texture | null;
  aoMap: THREE.Texture | null;
  normalScale: THREE.Vector2;
}

const MATERIAL_TEXTURE_SLOTS = [
  'map',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
  'sheenColorMap',
] as const;

function disposeGroup(group: THREE.Group, includeShared = false) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();

  group.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry && (includeShared || !obj.geometry.userData?.sharedCached)) {
        geos.add(obj.geometry);
      }
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        if (!includeShared && m.userData?.sharedCached) continue;
        mats.add(m);
        const rec = m as unknown as Record<string, unknown>;
        for (const slot of MATERIAL_TEXTURE_SLOTS) {
          const t = rec[slot];
          if (t instanceof THREE.Texture && (includeShared || !t.userData?.sharedCached)) {
            texs.add(t);
          }
        }
      }
    }
  });

  while (group.children.length > 0) group.remove(group.children[0]);
  texs.forEach(t => t.dispose());
  geos.forEach(g => g.dispose());
  mats.forEach(m => m.dispose());
}

function markSceneSharedCached(root: THREE.Object3D) {
  root.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      if (obj.geometry) {
        obj.geometry.userData = { ...(obj.geometry.userData || {}), sharedCached: true };
      }
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        m.userData = { ...(m.userData || {}), sharedCached: true };
        const rec = m as unknown as Record<string, unknown>;
        for (const slot of MATERIAL_TEXTURE_SLOTS) {
          const t = rec[slot];
          if (t instanceof THREE.Texture) {
            t.userData = { ...(t.userData || {}), sharedCached: true };
          }
        }
      }
    }
  });
}

function getGarmentTextureCacheKey(item: ClothingItem): string {
  const ver = item.textureAtlasVersion === 3 ? 'v3' : 'v3-re';
  const sig = `${ver}|${item.textureAtlasUrl || ''}|${item.image || ''}|${item.backImage || ''}|${item.bumpMapUrl || ''}|${item.fabricSwatchUrl || ''}`;
  return `${item.id}::${fastHash(sig)}`;
}

function getGlbCacheKey(item: ClothingItem): string {
  return `${item.id}::${fastHash(item.model3dUrl || '')}`;
}

function isHatItem(item: ClothingItem): boolean {
  return item.garmentType === 'hat' || /\b(hat|cap|beanie|beret|fedora|bucket)\b/i.test(item.name);
}

/**
 * Realistic Sculpted Fashion Mannequin Studio (CLO3D-inspired PBR + Three.js)
 * - Softbox / 2K real HDRI IBL via PMREMGenerator
 * - Anatomically asymmetric lofted body morphing live to user cm metrics
 * - Real-garment multi-view UV photo textures + Sobel height/bump maps (cached & leak-free)
 * - Optional 1:1 .GLB rigid anchoring for shoes, bags, hats & accessories
 */
export default function Mannequin3D({
  entries,
  connections = [],
  occasion = 'work',
  userProfile,
  itemFits,
  onRemoveItem,
  onOpen2dFlatlay,
  onAutoWire,
}: Mannequin3DProps) {
  const connectedIds = useMemo(
    () => getConnectedInstanceIds(entries, connections),
    [entries, connections]
  );
  const chainedEntries = useMemo(
    () => entries.filter(e => connectedIds.has(e.instanceId)),
    [entries, connectedIds]
  );
  const unchainedEntries = useMemo(
    () => entries.filter(e => !connectedIds.has(e.instanceId)),
    [entries, connectedIds]
  );
  const hdriConfig = useMemo(() => getOccasionHdriConfig(occasion), [occasion]);

  const realPhotoCount = useMemo(
    () => chainedEntries.filter(e => isRealGarmentImage(e.item.textureAtlasUrl) || isRealGarmentImage(e.item.image)).length,
    [chainedEntries]
  );
  const rigidGlbCount = useMemo(
    () =>
      chainedEntries.filter(
        e => Boolean(e.item.model3dUrl) && (e.item.category === 'shoes' || e.item.category === 'accessories')
      ).length,
    [chainedEntries]
  );

  const mountRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const outfitGroupRef = useRef<THREE.Group | null>(null);
  const bodyGroupRef = useRef<THREE.Group | null>(null);
  const customGlbGroupRef = useRef<THREE.Group | null>(null);
  const autoRotateRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const outfitBuildSeqRef = useRef<number>(0);

  // Per-renderer GPU asset caches keyed by item.id + content hash (disposed cleanly on unmount/eviction)
  const garmentTextureCacheRef = useRef<Map<string, CachedGarmentTextures>>(new Map());
  const garmentTextureInFlightRef = useRef<Map<string, Promise<CachedGarmentTextures | null>>>(new Map());
  const glbSceneCacheRef = useRef<Map<string, THREE.Group>>(new Map());
  const glbInFlightRef = useRef<Map<string, Promise<THREE.Group | null>>>(new Map());
  const tshirtTemplateRef = useRef<TshirtGlbTemplate | null>(null);
  const tshirtLoadingRef = useRef<Promise<TshirtGlbTemplate | null> | null>(null);
  const [tshirtModelReady, setTshirtModelReady] = useState(0);

  const sceneRigRef = useRef<{
    scene: THREE.Scene;
    renderer: THREE.WebGLRenderer;
    pmrem: THREE.PMREMGenerator;
    hemi: THREE.HemisphereLight;
    keyLight: THREE.DirectionalLight;
    fillLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    solidFloorMesh: THREE.Mesh;
    floorMat: THREE.MeshStandardMaterial;
    shadowFloorMesh: THREE.Mesh;
    shadowFloorMat: THREE.ShadowMaterial;
    pedestalMat: THREE.MeshStandardMaterial;
    ringMat: THREE.MeshBasicMaterial;
    hdriCache: Map<string, { envRT: THREE.WebGLRenderTarget; rawTex: THREE.DataTexture; isPhoto: boolean }>;
    customHdri: { envRT: THREE.WebGLRenderTarget; rawTex: THREE.DataTexture } | null;
  } | null>(null);
  const hdriReqSeqRef = useRef(0);

  const [autoRotate, setAutoRotate] = useState(false);
  const [cameraView, setCameraView] = useState<'front' | '3/4' | 'side' | 'back'>('3/4');
  const [finish, setFinish] = useState<MannequinFinish>('bisque');
  const [expanded, setExpanded] = useState(false);
  const [backdropMode, setBackdropMode] = useState<'bokeh' | 'sharp' | 'solid'>('bokeh');
  const [hdriLoading, setHdriLoading] = useState(false);
  const [customGlbName, setCustomGlbName] = useState<string | null>(null);
  const [customHdriName, setCustomHdriName] = useState<string | null>(null);
  const [sceneReadyTick, setSceneReadyTick] = useState(0);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  // Initialize Three.js Studio Scene with PMREM IBL
  useEffect(() => {
    mountedRef.current = true;
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFEEE9');
    scene.fog = new THREE.Fog('#EFEEE9', 7.5, 16);

    const width = container.clientWidth || 500;
    const height = container.clientHeight || 520;

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
    camera.position.set(0.95, 1.32, 3.65);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const hemi = new THREE.HemisphereLight('#FFFFFF', '#D8D4CC', 0.55);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#FFFBF4', 1.65);
    keyLight.position.set(2.4, 4.4, 3.3);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 12;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#EDF2FA', 0.6);
    fillLight.position.set(-2.8, 2.3, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#FFE5D9', 0.85);
    rimLight.position.set(-1.4, 3.2, -3.1);
    scene.add(rimLight);

    const floorMat = new THREE.MeshStandardMaterial({ color: '#EAE8E2', roughness: 0.86, metalness: 0.02 });
    const solidFloorMesh = new THREE.Mesh(new THREE.CircleGeometry(6.5, 64), floorMat);
    solidFloorMesh.rotation.x = -Math.PI / 2;
    solidFloorMesh.position.y = 0;
    solidFloorMesh.receiveShadow = true;
    solidFloorMesh.visible = false;
    scene.add(solidFloorMesh);

    const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.28 });
    const shadowFloorMesh = new THREE.Mesh(new THREE.CircleGeometry(4.5, 64), shadowFloorMat);
    shadowFloorMesh.rotation.x = -Math.PI / 2;
    shadowFloorMesh.position.y = 0.001;
    shadowFloorMesh.receiveShadow = true;
    scene.add(shadowFloorMesh);

    const pedestalMat = new THREE.MeshStandardMaterial({ color: '#E3E0D8', roughness: 0.55, metalness: 0.06 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.54, 0.036, 64), pedestalMat);
    pedestal.position.y = 0.018;
    pedestal.receiveShadow = true;
    pedestal.castShadow = true;
    scene.add(pedestal);

    const ringMat = new THREE.MeshBasicMaterial({ color: '#141414', side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.515, 0.535, 64), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.037;
    scene.add(ring);

    const hdriCache = new Map<string, { envRT: THREE.WebGLRenderTarget; rawTex: THREE.DataTexture; isPhoto: boolean }>();
    sceneRigRef.current = {
      scene,
      renderer,
      pmrem,
      hemi,
      keyLight,
      fillLight,
      rimLight,
      solidFloorMesh,
      floorMat,
      shadowFloorMesh,
      shadowFloorMat,
      pedestalMat,
      ringMat,
      hdriCache,
      customHdri: null,
    };
    setSceneReadyTick(t => t + 1);

    const bodyGroup = new THREE.Group();
    const outfitGroup = new THREE.Group();
    const customGlbGroup = new THREE.Group();
    scene.add(bodyGroup);
    scene.add(outfitGroup);
    scene.add(customGlbGroup);
    bodyGroupRef.current = bodyGroup;
    outfitGroupRef.current = outfitGroup;
    customGlbGroupRef.current = customGlbGroup;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.04, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.65;
    controls.maxDistance = 6.2;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 1.0;
    controlsRef.current = controls;

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const syncSize = () => {
      if (!container) return;
      const w = container.clientWidth || 480;
      const h = container.clientHeight || 520;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    window.addEventListener('resize', syncSize);

    const texCache = garmentTextureCacheRef.current;
    const texInFlight = garmentTextureInFlightRef.current;
    const glbCache = glbSceneCacheRef.current;
    const glbInFlight = glbInFlightRef.current;

    return () => {
      mountedRef.current = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncSize);
      disposeGroup(bodyGroup, false);
      disposeGroup(outfitGroup, false);
      disposeGroup(customGlbGroup, true);

      // Dispose all cached real-garment textures & parsed .glb GPU resources cleanly
      texCache.forEach(entry => {
        entry.map.dispose();
        entry.bumpMap?.dispose();
        entry.fabricMap?.dispose();
        entry.fabricBumpMap?.dispose();
        entry.tshirtPatternMap?.dispose();
      });
      texCache.clear();
      texInFlight.clear();

      if (tshirtTemplateRef.current) {
        tshirtTemplateRef.current.geometry.dispose();
        tshirtTemplateRef.current.normalMap?.dispose();
        tshirtTemplateRef.current.aoMap?.dispose();
        tshirtTemplateRef.current = null;
      }
      tshirtLoadingRef.current = null;

      glbCache.forEach(sceneGrp => {
        disposeGroup(sceneGrp, true);
      });
      glbCache.clear();
      glbInFlight.clear();

      const rig = sceneRigRef.current;
      if (rig) {
        rig.hdriCache.forEach(entry => {
          entry.envRT.dispose();
          entry.rawTex.dispose();
        });
        rig.hdriCache.clear();
        if (rig.customHdri) {
          rig.customHdri.envRT.dispose();
          rig.customHdri.rawTex.dispose();
        }
        sceneRigRef.current = null;
      }
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Dynamically load & apply real 2K photographic Poly Haven CC0 .hdr per Occasion
  useEffect(() => {
    const rig = sceneRigRef.current;
    if (!rig) return;

    const cfg = hdriConfig;
    const reqId = ++hdriReqSeqRef.current;

    const applyEnvironment = (envTex: THREE.Texture, bgTex: THREE.Texture, isRealPhoto: boolean) => {
      if (sceneRigRef.current !== rig || hdriReqSeqRef.current !== reqId) return;

      rig.scene.environment = envTex;
      rig.scene.environmentIntensity = cfg.environmentIntensity;

      const showHdri = backdropMode !== 'solid';
      rig.solidFloorMesh.visible = !showHdri;
      rig.shadowFloorMesh.visible = showHdri;
      rig.shadowFloorMat.opacity = cfg.shadowOpacity;

      if (showHdri) {
        rig.scene.background = bgTex;
        rig.scene.backgroundBlurriness =
          backdropMode === 'sharp' ? 0.0 : isRealPhoto ? cfg.backgroundBlurriness : 0.42;
        rig.scene.backgroundIntensity = customHdriName ? 0.96 : cfg.backgroundIntensity;
        rig.scene.fog = null;
      } else {
        rig.scene.background = new THREE.Color(cfg.fallbackBg);
        rig.scene.backgroundBlurriness = 0;
        rig.scene.backgroundIntensity = 1;
        rig.scene.fog = new THREE.Fog(cfg.fogColor, 7.5, 17);
      }

      rig.renderer.toneMappingExposure = cfg.exposure;

      rig.hemi.color.set(cfg.hemi.sky);
      rig.hemi.groundColor.set(cfg.hemi.ground);
      rig.hemi.intensity = cfg.hemi.intensity;

      rig.keyLight.color.set(cfg.keyLight.color);
      rig.keyLight.intensity = cfg.keyLight.intensity;
      rig.keyLight.position.set(...cfg.keyLight.pos);

      rig.fillLight.color.set(cfg.fillLight.color);
      rig.fillLight.intensity = cfg.fillLight.intensity;
      rig.fillLight.position.set(...cfg.fillLight.pos);

      rig.rimLight.color.set(cfg.rimLight.color);
      rig.rimLight.intensity = cfg.rimLight.intensity;
      rig.rimLight.position.set(...cfg.rimLight.pos);

      rig.floorMat.color.set(cfg.floor.color);
      rig.floorMat.roughness = cfg.floor.roughness;
      rig.floorMat.metalness = cfg.floor.metalness;
      rig.floorMat.needsUpdate = true;

      rig.pedestalMat.color.set(cfg.pedestal.color);
      rig.pedestalMat.roughness = cfg.pedestal.roughness;
      rig.pedestalMat.metalness = cfg.pedestal.metalness;
      rig.pedestalMat.needsUpdate = true;

      rig.ringMat.color.set(cfg.ringColor);
    };

    if (customHdriName && rig.customHdri) {
      setHdriLoading(false);
      applyEnvironment(rig.customHdri.envRT.texture, rig.customHdri.rawTex, true);
      return;
    }

    const cached = rig.hdriCache.get(cfg.key);
    if (cached && cached.isPhoto) {
      setHdriLoading(false);
      applyEnvironment(cached.envRT.texture, cached.rawTex, true);
      return;
    }

    const fallbackTex = createOccasionHdriTexture(cfg, 128, 64);
    const fallbackRT = rig.pmrem.fromEquirectangular(fallbackTex);
    applyEnvironment(fallbackRT.texture, fallbackTex, false);
    setHdriLoading(true);

    const loader = new RGBELoader();
    loader.setDataType(THREE.HalfFloatType);
    loader.load(
      cfg.hdriUrl,
      rawTex => {
        fallbackRT.dispose();
        fallbackTex.dispose();
        if (sceneRigRef.current !== rig) {
          rawTex.dispose();
          return;
        }
        rawTex.mapping = THREE.EquirectangularReflectionMapping;
        rawTex.minFilter = THREE.LinearFilter;
        rawTex.magFilter = THREE.LinearFilter;
        const envRT = rig.pmrem.fromEquirectangular(rawTex);
        const prev = rig.hdriCache.get(cfg.key);
        if (prev) {
          prev.envRT.dispose();
          prev.rawTex.dispose();
        }
        rig.hdriCache.set(cfg.key, { envRT, rawTex, isPhoto: true });
        if (hdriReqSeqRef.current === reqId) {
          setHdriLoading(false);
          applyEnvironment(envRT.texture, rawTex, true);
        }
      },
      undefined,
      () => {
        if (sceneRigRef.current === rig) {
          rig.hdriCache.set(cfg.key, { envRT: fallbackRT, rawTex: fallbackTex, isPhoto: false });
          if (hdriReqSeqRef.current === reqId) setHdriLoading(false);
        } else {
          fallbackRT.dispose();
          fallbackTex.dispose();
        }
      }
    );
  }, [hdriConfig, backdropMode, customHdriName, sceneReadyTick]);

  // Optional custom .HDR equirectangular file upload
  const handleHdriUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const rig = sceneRigRef.current;
    if (!file || !rig) return;
    const url = URL.createObjectURL(file);
    const loader = new RGBELoader();
    loader.setDataType(THREE.HalfFloatType);
    loader.load(
      url,
      rawTex => {
        rawTex.mapping = THREE.EquirectangularReflectionMapping;
        const envRT = rig.pmrem.fromEquirectangular(rawTex);
        if (rig.customHdri) {
          rig.customHdri.envRT.dispose();
          rig.customHdri.rawTex.dispose();
        }
        rig.customHdri = { envRT, rawTex };
        setCustomHdriName(file.name);
        setBackdropMode('bokeh');
        setSceneReadyTick(t => t + 1);
        URL.revokeObjectURL(url);
      },
      undefined,
      () => {
        URL.revokeObjectURL(url);
      }
    );
  };

  const clearCustomHdri = () => {
    const rig = sceneRigRef.current;
    if (rig?.customHdri) {
      rig.customHdri.envRT.dispose();
      rig.customHdri.rawTex.dispose();
      rig.customHdri = null;
    }
    setCustomHdriName(null);
  };

  // Load optional custom .GLB studio avatar
  const handleGlbUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !customGlbGroupRef.current) return;
    const url = URL.createObjectURL(file);
    const loader = new GLTFLoader();
    loader.load(
      url,
      gltf => {
        const grp = customGlbGroupRef.current;
        if (!grp) return;
        disposeGroup(grp, true);
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const scale = size.y > 0 ? 1.82 / size.y : 1;
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, 0.036 - box.min.y * scale, -center.z * scale);
        model.traverse(o => {
          if (o instanceof THREE.Mesh) {
            o.castShadow = true;
            o.receiveShadow = true;
          }
        });
        grp.add(model);
        setCustomGlbName(file.name);
        URL.revokeObjectURL(url);
      },
      undefined,
      () => {
        URL.revokeObjectURL(url);
      }
    );
  };

  const clearCustomGlb = () => {
    if (customGlbGroupRef.current) disposeGroup(customGlbGroupRef.current, true);
    setCustomGlbName(null);
  };

  // Build Realistic Anatomical Mannequin + Real-Photo Textured & Rigid-GLB 3D Garments
  useEffect(() => {
    const bodyGroup = bodyGroupRef.current;
    const outfitGroup = outfitGroupRef.current;
    if (!bodyGroup || !outfitGroup) return;

    const seq = ++outfitBuildSeqRef.current;
    disposeGroup(bodyGroup, false);
    disposeGroup(outfitGroup, false);

    if (customGlbName) return;

    // Prune GPU caches cleanly when above LRU cap so long sessions never leak WebGL memory
    const activeTexKeys = new Set(chainedEntries.map(e => getGarmentTextureCacheKey(e.item)));
    if (garmentTextureCacheRef.current.size > 24) {
      for (const [key, val] of garmentTextureCacheRef.current.entries()) {
        if (!activeTexKeys.has(key)) {
          val.map.dispose();
          val.bumpMap?.dispose();
          val.fabricMap?.dispose();
          val.fabricBumpMap?.dispose();
          val.tshirtPatternMap?.dispose();
          garmentTextureCacheRef.current.delete(key);
        }
      }
    }
    const activeGlbKeys = new Set(chainedEntries.filter(e => e.item.model3dUrl).map(e => getGlbCacheKey(e.item)));
    if (glbSceneCacheRef.current.size > 16) {
      for (const [key, grp] of glbSceneCacheRef.current.entries()) {
        if (!activeGlbKeys.has(key)) {
          disposeGroup(grp, true);
          glbSceneCacheRef.current.delete(key);
        }
      }
    }

    const chestS = Math.max(0.84, Math.min(1.24, (userProfile.chest || 88) / 88));
    const waistS = Math.max(0.82, Math.min(1.26, (userProfile.waist || 68) / 68));
    const hipS = Math.max(0.84, Math.min(1.24, (userProfile.hips || 94) / 94));
    const heightS = Math.max(0.92, Math.min(1.10, (userProfile.height || 168) / 168));
    const shMod =
      userProfile.bodyShape === 'Inverted Triangle' ? 1.09 : userProfile.bodyShape === 'Pear / Triangle' ? 0.94 : 1.0;

    const graph = computeStylingGraphSummary(chainedEntries, connections);
    const botEntry = chainedEntries.find(e => e.item.category === 'bottoms');
    const shoeEntry = chainedEntries.find(e => e.item.category === 'shoes');
    const accEntries = chainedEntries.filter(e => e.item.category === 'accessories');

    const upperStack = graph.upperStack;
    const hasAnyClosedUpper = upperStack.some(n => n.wearMode !== 'layered-open');
    const hasAnyOpenUpper = upperStack.some(n => n.wearMode === 'layered-open');
    const hasLongSleeves = upperStack.some(
      n => n.entry.item.category === 'outerwear' || n.entry.item.garmentType !== 'tee'
    );
    const hasShortSleeves =
      !hasLongSleeves && upperStack.some(n => n.entry.item.garmentType === 'tee');
    const hasRolledOuterSleeve =
      upperStack.length > 0 &&
      (upperStack[upperStack.length - 1].modifiers.includes('sleeves-rolled') ||
        upperStack[upperStack.length - 1].modifiers.includes('sleeves-pushed'));

    const hasBottoms = Boolean(botEntry);
    const isSkirt = hasBottoms && botEntry!.item.garmentType === 'skirt';
    const hasTrousers = hasBottoms && !isSkirt;
    const hasShoes = Boolean(shoeEntry);
    const bottomHemMode = botEntry ? graph.bottomHemModes[botEntry.instanceId]?.mode || 'default' : 'default';

    const fin = FINISH_PRESETS[finish];
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: fin.color,
      roughness: fin.roughness,
      metalness: fin.metalness,
      clearcoat: fin.clearcoat,
      clearcoatRoughness: 0.45,
    });

    const shX = 0.184 * chestS * shMod;
    const hipX = 0.088 * hipS;

    const getArmCurve = (side: -1 | 1) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (shX - 0.012), 1.486, -0.004),
        new THREE.Vector3(side * (shX + 0.024), 1.365, -0.008),
        new THREE.Vector3(side * (shX + 0.044), 1.235, -0.014),
        new THREE.Vector3(side * (shX + 0.056), 1.115, 0.008),
        new THREE.Vector3(side * (shX + 0.062), 0.995, 0.032),
      ]);

    // Smooth anatomical shoulder-to-wrist sleeve curve nested cleanly inside the upper shoulder seam
    // so sleeves flow organically out of the torso without needing a protruding sphere shoulder ball.
    const getSleeveCurve = (side: -1 | 1) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (shX - 0.048), 1.498, -0.004),
        new THREE.Vector3(side * (shX - 0.006), 1.466, -0.005),
        new THREE.Vector3(side * (shX + 0.024), 1.365, -0.008),
        new THREE.Vector3(side * (shX + 0.044), 1.235, -0.014),
        new THREE.Vector3(side * (shX + 0.056), 1.115, 0.008),
        new THREE.Vector3(side * (shX + 0.062), 0.995, 0.032),
      ]);

    const getLegCurve = (side: -1 | 1) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * hipX, 0.945, -0.004),
        new THREE.Vector3(side * (hipX * 0.98), 0.74, 0.008),
        new THREE.Vector3(side * (hipX * 0.94), 0.525, 0.012),
        new THREE.Vector3(side * (hipX * 0.92), 0.345, -0.008),
        new THREE.Vector3(side * (hipX * 0.90), 0.110, -0.004),
      ]);

    const buildTorsoRings = (easeX = 0, easeF = 0, easeB = 0, minY = 0.90, maxY = 1.56, pleatFreq = 0, pleatAmp = 0): LoftRing[] => {
      const base: LoftRing[] = [
        { y: 0.90, rx: 0.118 * hipS, rzFront: 0.088 * hipS, rzBack: 0.104 * hipS, zOff: -0.006, glute: 0.012 },
        { y: 0.96, rx: 0.168 * hipS, rzFront: 0.104 * hipS, rzBack: 0.132 * hipS, zOff: -0.008, glute: 0.022 },
        { y: 1.03, rx: 0.174 * hipS, rzFront: 0.108 * hipS, rzBack: 0.128 * hipS, zOff: -0.004, glute: 0.016 },
        { y: 1.10, rx: 0.146 * waistS, rzFront: 0.098 * waistS, rzBack: 0.100 * waistS, zOff: 0.006 },
        { y: 1.18, rx: 0.125 * waistS, rzFront: 0.092 * waistS, rzBack: 0.086 * waistS, zOff: 0.010 },
        { y: 1.26, rx: 0.140 * chestS, rzFront: 0.104 * chestS, rzBack: 0.096 * chestS, zOff: 0.006 },
        { y: 1.35, rx: 0.156 * chestS, rzFront: 0.122 * chestS, rzBack: 0.106 * chestS, zOff: 0.002, bust: 0.022 * chestS, sternum: 0.012 },
        { y: 1.42, rx: 0.166 * chestS * shMod, rzFront: 0.112 * chestS, rzBack: 0.105 * chestS, zOff: -0.002, bust: 0.010 * chestS, sternum: 0.008 },
        { y: 1.485, rx: 0.180 * chestS * shMod, rzFront: 0.088 * chestS, rzBack: 0.092 * chestS, zOff: -0.004 },
        { y: 1.535, rx: 0.116 * shMod, rzFront: 0.066, rzBack: 0.068, zOff: -0.004 },
        { y: 1.560, rx: 0.058, rzFront: 0.054, rzBack: 0.056, zOff: -0.004 },
      ];
      return base
        .filter(r => r.y >= minY - 0.001 && r.y <= maxY + 0.001)
        .map(r => ({
          ...r,
          rx: r.rx + easeX,
          rzFront: r.rzFront + easeF,
          rzBack: r.rzBack + easeB,
          bust: easeF > 0.02 ? (r.bust || 0) * 0.6 : r.bust,
          sternum: easeF > 0.02 ? 0 : r.sternum,
          glute: easeB > 0.02 ? (r.glute || 0) * 0.5 : r.glute,
          pleatFreq: r.y < 1.15 ? pleatFreq : 0,
          pleatAmp: r.y < 1.15 ? pleatAmp : 0,
        }));
    };

    // =========================================================================
    // 1. REALISTIC SCULPTED ANATOMY (STRICTLY OCCLUDED UNDER GARMENTS)
    // =========================================================================
    bodyGroup.add(createSculptedHeadGroup(skinMat));

    // Preload the sculpted 3D T-shirt .glb template once when any tee is equipped
    const hasRealTshirtModelNeeded = upperStack.some(n => n.entry.item.garmentType === 'tee' && n.wearMode !== 'layered-open');
    if (hasRealTshirtModelNeeded && !tshirtTemplateRef.current && !tshirtLoadingRef.current) {
      const loader = new GLTFLoader();
      tshirtLoadingRef.current = new Promise<TshirtGlbTemplate | null>(resolve => {
        loader.load(
          '/models/tshirt.glb',
          gltf => {
            if (!mountedRef.current) {
              disposeGroup(gltf.scene, true);
              resolve(null);
              return;
            }
            let foundMesh: THREE.Mesh | null = null;
            gltf.scene.traverse(obj => {
              if (!foundMesh && obj instanceof THREE.Mesh && obj.geometry) {
                foundMesh = obj;
              }
            });
            if (!foundMesh) {
              disposeGroup(gltf.scene, true);
              resolve(null);
              return;
            }
            const mesh = foundMesh as THREE.Mesh;
            const srcGeo = mesh.geometry.clone();
            const srcMat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
            const normalMap = srcMat?.normalMap || null;
            const aoMap = srcMat?.aoMap || null;
            if (normalMap) normalMap.userData = { ...(normalMap.userData || {}), sharedCached: true };
            if (aoMap) aoMap.userData = { ...(aoMap.userData || {}), sharedCached: true };
            // Dispose redundant source geometry/material wrapper while preserving normalMap & aoMap
            mesh.geometry.dispose();
            srcMat?.dispose();

            const tpl: TshirtGlbTemplate = {
              geometry: srcGeo,
              normalMap,
              aoMap,
              normalScale: new THREE.Vector2(0.55, 0.55),
            };
            tshirtTemplateRef.current = tpl;
            setTshirtModelReady(v => v + 1);
            resolve(tpl);
          },
          undefined,
          () => {
            tshirtLoadingRef.current = null;
            resolve(null);
          }
        );
      });
    }

    // Exposed Torso (hidden when covered by a closed top; show clean collarbone/throat under sculpted 3D crewneck tees!)
    const hasScoopedTeeTop =
      hasRealTshirtModelNeeded &&
      Boolean(tshirtTemplateRef.current) &&
      !upperStack.some(n => n.entry.item.garmentType !== 'tee' && n.wearMode !== 'layered-open');
    if (!hasAnyClosedUpper) {
      const shrink = hasAnyOpenUpper ? -0.016 : 0;
      const minY = hasBottoms ? 1.12 : 0.90;
      const rings = buildTorsoRings(shrink, shrink, shrink, minY, 1.56);
      const torsoMesh = new THREE.Mesh(createAnatomicalLoft(rings, 48, 0), skinMat);
      torsoMesh.castShadow = true;
      torsoMesh.receiveShadow = true;
      bodyGroup.add(torsoMesh);

      if (!hasAnyOpenUpper) {
        const seamMat = new THREE.MeshStandardMaterial({ color: finish === 'obsidian' ? '#3A3A40' : '#CBC5BA', roughness: 0.8 });
        const waistLine = new THREE.Mesh(new THREE.TorusGeometry(0.125 * waistS, 0.0022, 8, 40), seamMat);
        waistLine.rotation.x = Math.PI / 2;
        waistLine.scale.set(1.0, 0.72, 1.0);
        waistLine.position.set(0, 1.18, 0.008);
        bodyGroup.add(waistLine);
      }
    } else if (hasScoopedTeeTop) {
      // Sculpted upper clavicle & throat visible naturally inside the real 3D T-shirt's scooped crewneck opening
      const collarSkinRings = buildTorsoRings(-0.018, -0.014, -0.014, 1.485, 1.56);
      if (collarSkinRings.length >= 2) {
        const neckBase = new THREE.Mesh(createAnatomicalLoft(collarSkinRings, 40, 0), skinMat);
        neckBase.castShadow = true;
        neckBase.receiveShadow = true;
        bodyGroup.add(neckBase);
      }
    }

    ([-1, 1] as const).forEach(side => {
      const armCurve = getArmCurve(side);
      const skinArmRadius = (t: number) => {
        if (t < 0.16) return 0.044 - t * 0.03;
        if (t < 0.48) return 0.038 - (t - 0.16) * 0.022;
        if (t < 0.65) return 0.031 + Math.sin(((t - 0.48) / 0.17) * Math.PI) * 0.004;
        return 0.031 - (t - 0.65) * 0.032;
      };

      if (!hasLongSleeves && !hasShortSleeves) {
        const armMesh = new THREE.Mesh(createVariableTube(armCurve, skinArmRadius, 28, 22, 0.0, 1.0, true), skinMat);
        armMesh.castShadow = true;
        armMesh.receiveShadow = true;
        bodyGroup.add(armMesh);
      } else if (hasShortSleeves) {
        // Starts cleanly inside the real 3D T-shirt's open short sleeve (t = 0.25 -> 1.0) so arms exit naturally with zero shoulder bleed
        const armStart = tshirtTemplateRef.current ? 0.25 : 0.34;
        const armMesh = new THREE.Mesh(createVariableTube(armCurve, skinArmRadius, 22, 20, armStart, 1.0, true), skinMat);
        armMesh.castShadow = true;
        bodyGroup.add(armMesh);
      } else if (hasRolledOuterSleeve && upperStack.length === 1) {
        const forearmGeo = createVariableTube(armCurve, skinArmRadius, 14, 18, 0.70, 1.0, true);
        bodyGroup.add(new THREE.Mesh(forearmGeo, skinMat));
      } else {
        const wristGeo = createVariableTube(armCurve, skinArmRadius, 8, 16, 0.92, 1.0, true);
        bodyGroup.add(new THREE.Mesh(wristGeo, skinMat));
      }

      bodyGroup.add(createSculptedHand(armCurve.getPointAt(1), side, skinMat));
    });

    ([-1, 1] as const).forEach(side => {
      const legCurve = getLegCurve(side);
      const skinLegRadius = (t: number) => {
        if (t < 0.25) return (0.072 - t * 0.048) * hipS;
        if (t < 0.52) return 0.060 * hipS - (t - 0.25) * 0.062;
        if (t < 0.72) return 0.043 + Math.sin(((t - 0.52) / 0.20) * Math.PI) * 0.008;
        return 0.043 - (t - 0.72) * 0.055;
      };

      if (!hasTrousers && !isSkirt) {
        const legMesh = new THREE.Mesh(createVariableTube(legCurve, skinLegRadius, 30, 24, 0, 1, true), skinMat);
        legMesh.castShadow = true;
        legMesh.receiveShadow = true;
        bodyGroup.add(legMesh);
      } else if (isSkirt) {
        const calfMesh = new THREE.Mesh(createVariableTube(legCurve, skinLegRadius, 18, 22, 0.56, 1, true), skinMat);
        calfMesh.castShadow = true;
        bodyGroup.add(calfMesh);
      } else if (hasTrousers && bottomHemMode === 'cuffed') {
        const ankleGeo = createVariableTube(legCurve, skinLegRadius, 10, 18, 0.86, 1, true);
        bodyGroup.add(new THREE.Mesh(ankleGeo, skinMat));
      } else if (hasTrousers && !hasShoes) {
        const ankleStub = new THREE.Mesh(createVariableTube(legCurve, skinLegRadius, 6, 16, 0.93, 1, true), skinMat);
        bodyGroup.add(ankleStub);
      }

      if (!hasShoes) {
        bodyGroup.add(createSculptedFoot(legCurve.getPointAt(1), side, skinMat));
      }
    });

    bodyGroup.scale.set(1, heightS, 1);

    // =========================================================================
    // 2. REAL-PHOTO UV TEXTURE & SOBEL BUMP LOADER + CACHED RIGID .GLB LOADER
    // =========================================================================
    const textureLoader = new THREE.TextureLoader();
    const gltfLoader = new GLTFLoader();
    const maxAniso = Math.min(8, sceneRigRef.current?.renderer.capabilities.getMaxAnisotropy() || 4);

    const loadThreeTexture = (
      url: string,
      isSrgb: boolean,
      repeatTile = false,
      flipY = true
    ): Promise<THREE.Texture | null> =>
      new Promise(resolve => {
        textureLoader.load(
          url,
          tex => {
            if (!mountedRef.current) {
              tex.dispose();
              resolve(null);
              return;
            }
            tex.flipY = flipY;
            tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            tex.wrapS = repeatTile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
            tex.wrapT = repeatTile ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
            if (repeatTile) tex.repeat.set(2, 2);
            tex.anisotropy = maxAniso;
            tex.userData = { ...(tex.userData || {}), sharedCached: true };
            resolve(tex);
          },
          undefined,
          () => resolve(null)
        );
      });

    const getOrLoadGarmentTextures = (item: ClothingItem): Promise<CachedGarmentTextures | null> => {
      const key = getGarmentTextureCacheKey(item);
      const cached = garmentTextureCacheRef.current.get(key);
      if (cached) return Promise.resolve(cached);

      const inFlight = garmentTextureInFlightRef.current.get(key);
      if (inFlight) return inFlight;

      const task = (async (): Promise<CachedGarmentTextures | null> => {
        try {
          const hasV3Atlas =
            item.textureAtlasVersion === 3 &&
            isRealGarmentImage(item.textureAtlasUrl) &&
            isRealGarmentImage(item.fabricSwatchUrl);

          let atlasUrl = hasV3Atlas ? item.textureAtlasUrl! : '';
          let bumpUrl = hasV3Atlas && isRealGarmentImage(item.bumpMapUrl) ? item.bumpMapUrl! : '';
          let fabricUrl = hasV3Atlas && isRealGarmentImage(item.fabricSwatchUrl) ? item.fabricSwatchUrl! : '';
          let fabricBumpUrl = '';

          // Auto-rectify raw photos OR legacy v1/v2 atlases using our v3 print-free cloth swatch extractor
          if (!atlasUrl && isRealGarmentImage(item.image)) {
            const built = await buildClientGarmentTextures(item.image, item.backImage, 1024);
            atlasUrl = built.textureAtlasUrl;
            bumpUrl = built.bumpMapUrl;
            fabricUrl = built.fabricSwatchUrl || '';
            fabricBumpUrl = built.fabricBumpUrl || '';
          } else if (!atlasUrl && isRealGarmentImage(item.textureAtlasUrl)) {
            atlasUrl = item.textureAtlasUrl!;
            bumpUrl = isRealGarmentImage(item.bumpMapUrl) ? item.bumpMapUrl! : '';
          }

          if (!atlasUrl) return null;

          // For T-shirts, also bake the 1024x1024 sewing-pattern UV sheet aligned to `/models/tshirt.glb`
          const tshirtPatternUrl =
            item.garmentType === 'tee' ? await buildTshirtPatternTexture(atlasUrl, fabricUrl || null) : null;

          const [mapTex, bumpTex, fabricTex, fabricBumpTex, tshirtPatternTex] = await Promise.all([
            loadThreeTexture(atlasUrl, true, false, true),
            bumpUrl ? loadThreeTexture(bumpUrl, false, false, true) : Promise.resolve(null),
            fabricUrl ? loadThreeTexture(fabricUrl, true, true, true) : Promise.resolve(null),
            fabricBumpUrl ? loadThreeTexture(fabricBumpUrl, false, true, true) : Promise.resolve(null),
            tshirtPatternUrl ? loadThreeTexture(tshirtPatternUrl, true, false, false) : Promise.resolve(null),
          ]);

          if (!mapTex || !mountedRef.current) {
            mapTex?.dispose();
            bumpTex?.dispose();
            fabricTex?.dispose();
            fabricBumpTex?.dispose();
            tshirtPatternTex?.dispose();
            return null;
          }

          const entry: CachedGarmentTextures = {
            map: mapTex,
            bumpMap: bumpTex,
            fabricMap: fabricTex,
            fabricBumpMap: fabricBumpTex,
            tshirtPatternMap: tshirtPatternTex,
          };
          garmentTextureCacheRef.current.set(key, entry);
          return entry;
        } catch {
          return null;
        } finally {
          garmentTextureInFlightRef.current.delete(key);
        }
      })();

      garmentTextureInFlightRef.current.set(key, task);
      return task;
    };

    const getOrLoadRigidGlbTemplate = (item: ClothingItem): Promise<THREE.Group | null> => {
      const url = item.model3dUrl;
      if (!url) return Promise.resolve(null);
      const key = getGlbCacheKey(item);
      const cached = glbSceneCacheRef.current.get(key);
      if (cached) return Promise.resolve(cached);

      const inFlight = glbInFlightRef.current.get(key);
      if (inFlight) return inFlight;

      const task = new Promise<THREE.Group | null>(resolve => {
        gltfLoader.load(
          url,
          gltf => {
            glbInFlightRef.current.delete(key);
            if (!mountedRef.current) {
              disposeGroup(gltf.scene, true);
              resolve(null);
              return;
            }
            const tpl = gltf.scene;
            markSceneSharedCached(tpl);
            glbSceneCacheRef.current.set(key, tpl);
            resolve(tpl);
          },
          undefined,
          () => {
            glbInFlightRef.current.delete(key);
            resolve(null);
          }
        );
      });

      glbInFlightRef.current.set(key, task);
      return task;
    };

    const mountRigidGlbAtAnchor = (
      item: ClothingItem,
      fallbackGroup: THREE.Group,
      opts: {
        targetMaxDim: number;
        anchorPos: THREE.Vector3;
        rotation?: THREE.Euler;
        alignBottom?: boolean;
        mirrorX?: boolean;
      }
    ) => {
      if (!item.model3dUrl) return;
      const applyTemplate = (tpl: THREE.Group) => {
        if (!mountedRef.current || outfitBuildSeqRef.current !== seq) return;
        const instance = tpl.clone(true);
        const box = new THREE.Box3().setFromObject(instance);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
        const s = opts.targetMaxDim / maxDim;

        const wrapper = new THREE.Group();
        wrapper.position.copy(opts.anchorPos);
        if (opts.rotation) wrapper.rotation.copy(opts.rotation);

        instance.scale.set(opts.mirrorX ? -s : s, s, s);
        instance.position.set(
          (opts.mirrorX ? center.x : -center.x) * s,
          opts.alignBottom ? -box.min.y * s : -center.y * s,
          -center.z * s
        );
        wrapper.add(instance);

        // Hide procedural placeholder cleanly once 1:1 .glb is ready
        fallbackGroup.visible = false;
        outfitGroup.add(wrapper);
      };

      const cached = glbSceneCacheRef.current.get(getGlbCacheKey(item));
      if (cached) {
        applyTemplate(cached);
      } else {
        getOrLoadRigidGlbTemplate(item).then(tpl => {
          if (tpl) applyTemplate(tpl);
        });
      }
    };

    const makeClothMat = (
      item: ClothingItem,
      opts?: { shade?: number; isOuter?: boolean; layerDepth?: number; allowAlpha?: boolean; useFabricSwatch?: boolean }
    ) => {
      const hasRealPhoto = isRealGarmentImage(item.textureAtlasUrl) || isRealGarmentImage(item.image);
      const baseHex = hasRealPhoto && item.aiTagMeta?.dominantHex ? item.aiTagMeta.dominantHex : getColorHex(item.color);
      const hex = opts?.shade ? shadeHex(baseHex, opts.shade) : baseHex;

      const isSatin = item.vibe === 'avant-garde' || /silk|satin/i.test(item.name);
      const isKnit = item.garmentType === 'knit';
      const isDenim = item.garmentType === 'jeans' || /denim/i.test(item.name);
      const isLeather = /leather|boots|loafers/i.test(item.name + ' ' + item.garmentType);
      const isWool = item.garmentType === 'blazer' || item.garmentType === 'trench' || item.garmentType === 'trousers';

      const texKind = isLeather ? 'leather' : isSatin ? 'satin' : isKnit ? 'knit' : isDenim ? 'denim' : isWool ? 'wool' : 'cotton';
      const proceduralBump = getFabricBumpTexture(texKind);
      const realBumpScale = isKnit ? 0.0068 : isDenim ? 0.0058 : isLeather ? 0.0042 : 0.0036;

      const mat = new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness: isLeather ? 0.34 : isSatin ? 0.28 : isKnit ? 0.92 : isWool ? 0.84 : 0.89,
        metalness: item.color === 'silver' ? 0.65 : isSatin ? 0.14 : 0.01,
        sheen: isLeather ? 0.2 : isSatin ? 0.82 : 0.36,
        sheenRoughness: isSatin ? 0.35 : 0.78,
        sheenColor: new THREE.Color(shadeHex(hex, 18)),
        bumpMap: proceduralBump || undefined,
        bumpScale: isKnit ? 0.0055 : isDenim ? 0.004 : 0.0022,
        transparent: Boolean(opts?.allowAlpha),
        alphaTest: opts?.allowAlpha ? 0.12 : 0.02,
        side: THREE.DoubleSide,
      });

      if (hasRealPhoto) {
        const applyLoadedTextures = (loaded: CachedGarmentTextures) => {
          if (!mountedRef.current || outfitBuildSeqRef.current !== seq) return;
          if (opts?.useFabricSwatch && loaded.fabricMap) {
            mat.map = loaded.fabricMap;
            mat.bumpMap = loaded.fabricBumpMap || proceduralBump || loaded.bumpMap || null;
            mat.bumpScale = realBumpScale * 0.85;
          } else {
            mat.map = loaded.map;
            if (loaded.bumpMap) {
              mat.bumpMap = loaded.bumpMap;
              mat.bumpScale = realBumpScale;
            }
          }
          // Subtle tone modulation on trim/collar/lapel while keeping real cloth hue accurate
          const photoShade = opts?.shade ? Math.round(opts.shade * 0.45) : 0;
          mat.color.set(photoShade ? shadeHex('#FFFFFF', photoShade) : '#FFFFFF');
          mat.needsUpdate = true;
        };

        const cached = garmentTextureCacheRef.current.get(getGarmentTextureCacheKey(item));
        if (cached) {
          applyLoadedTextures(cached);
        } else {
          getOrLoadGarmentTextures(item).then(loaded => {
            if (loaded) applyLoadedTextures(loaded);
          });
        }
      }

      if (opts?.isOuter || (opts?.layerDepth && opts.layerDepth > 0)) {
        const depth = opts?.layerDepth ?? 1;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2 * depth;
        mat.polygonOffsetUnits = -2 * depth;
      }
      return mat;
    };

    const getSilhouetteEase = (item: ClothingItem) =>
      item.silhouette === 'oversized'
        ? 0.028
        : item.silhouette === 'relaxed'
          ? 0.018
          : item.silhouette === 'tailored'
            ? 0.011
            : 0.006;

    const layerEaseByInstance: Record<string, number> = {};
    let runningEase = 0;
    upperStack.forEach((node, idx) => {
      const silEase = getSilhouetteEase(node.entry.item);
      const ease = idx === 0 ? silEase + 0.008 : Math.max(runningEase + 0.017, silEase + 0.012 * (idx + 1));
      layerEaseByInstance[node.entry.instanceId] = ease;
      runningEase = ease;
    });
    const topMostEase = runningEase;

    // --- LAYER A: BOTTOMS (UV-mapped Front/Back pelvis + legs; respects cuffed/into-boots/full-break) ---
    if (botEntry) {
      const item = botEntry.item;
      const botMat = makeClothMat(item);
      const trimMat = makeClothMat(item, { shade: -14, useFabricSwatch: true });
      const wideAdd = item.silhouette === 'oversized' ? 0.030 : item.silhouette === 'relaxed' ? 0.018 : 0.008;

      if (item.garmentType === 'skirt') {
        const skirtRings: LoftRing[] = [
          { y: 0.46, rx: 0.235 * hipS + wideAdd, rzFront: 0.175 * hipS + wideAdd, rzBack: 0.195 * hipS + wideAdd, zOff: -0.006, pleatFreq: 14, pleatAmp: 0.010 },
          { y: 0.68, rx: 0.205 * hipS + wideAdd * 0.7, rzFront: 0.148 * hipS + wideAdd * 0.6, rzBack: 0.168 * hipS + wideAdd * 0.6, zOff: -0.006, pleatFreq: 14, pleatAmp: 0.007 },
          { y: 0.90, rx: 0.184 * hipS + 0.008, rzFront: 0.122 * hipS + 0.008, rzBack: 0.146 * hipS + 0.008, zOff: -0.006, pleatFreq: 14, pleatAmp: 0.004 },
          { y: 1.03, rx: 0.178 * hipS + 0.007, rzFront: 0.112 * hipS + 0.007, rzBack: 0.132 * hipS + 0.007, zOff: -0.003 },
          { y: 1.15, rx: 0.133 * waistS + 0.006, rzFront: 0.098 * waistS + 0.006, rzBack: 0.095 * waistS + 0.006, zOff: 0.008 },
          { y: 1.18, rx: 0.130 * waistS + 0.006, rzFront: 0.096 * waistS + 0.006, rzBack: 0.092 * waistS + 0.006, zOff: 0.009 },
        ];
        const skirtMesh = new THREE.Mesh(
          createAnatomicalLoft(skirtRings, 56, 0, { frontU: [0.04, 0.46], backU: [0.54, 0.96], vRange: [0.02, 0.98] }),
          botMat
        );
        skirtMesh.castShadow = true;
        skirtMesh.receiveShadow = true;
        outfitGroup.add(skirtMesh);
      } else {
        const hipRings = buildTorsoRings(0.008 + wideAdd * 0.35, 0.010 + wideAdd * 0.3, 0.010 + wideAdd * 0.3, 0.90, 1.18, 6, 0.0025);
        const hipMesh = new THREE.Mesh(
          createAnatomicalLoft(hipRings, 48, 0, { frontU: [0.06, 0.44], backU: [0.56, 0.94], vRange: [0.68, 0.98] }),
          botMat
        );
        hipMesh.castShadow = true;
        hipMesh.receiveShadow = true;
        outfitGroup.add(hipMesh);

        const wbRings = buildTorsoRings(0.011 + wideAdd * 0.25, 0.013 + wideAdd * 0.2, 0.013 + wideAdd * 0.2, 1.14, 1.185);
        if (wbRings.length >= 2) {
          outfitGroup.add(
            new THREE.Mesh(
              createAnatomicalLoft(wbRings, 44, 0, { frontU: [0.06, 0.44], backU: [0.56, 0.94], vRange: [0.91, 0.99] }),
              trimMat
            )
          );
        }

        ([-1, 1] as const).forEach(side => {
          const legCurve = getLegCurve(side);
          const legEnd =
            bottomHemMode === 'cuffed'
              ? 0.885
              : bottomHemMode === 'into-boots'
                ? 0.90
                : bottomHemMode === 'full-break'
                  ? 1.0
                  : hasShoes && shoeEntry!.item.garmentType === 'boots'
                    ? 0.94
                    : 0.99;

          const legUv =
            side === -1
              ? { frontU: [0.04, 0.25] as [number, number], backU: [0.75, 0.96] as [number, number], vRange: [0.02, 0.72] as [number, number] }
              : { frontU: [0.25, 0.46] as [number, number], backU: [0.54, 0.75] as [number, number], vRange: [0.02, 0.72] as [number, number] };

          const legGeo = createVariableTube(
            legCurve,
            (t, theta) => {
              let baseR = (0.078 - t * 0.022) * hipS + wideAdd;
              if (bottomHemMode === 'into-boots' && t > 0.72) {
                const taper = (t - 0.72) / 0.28;
                baseR = baseR * (1 - taper * 0.42);
              } else if (bottomHemMode === 'full-break' && t > 0.82) {
                baseR += (t - 0.82) * 0.05;
              }
              const pleat = Math.cos(theta * 2) * (item.garmentType === 'trousers' ? 0.0045 : 0.0018);
              return baseR + pleat;
            },
            28,
            26,
            0.0,
            legEnd,
            true,
            legUv
          );
          const legMesh = new THREE.Mesh(legGeo, botMat);
          legMesh.castShadow = true;
          legMesh.receiveShadow = true;
          outfitGroup.add(legMesh);

          if (bottomHemMode === 'cuffed') {
            const cuffGeo = createVariableTube(
              legCurve,
              () => (0.078 - 0.88 * 0.022) * hipS + wideAdd + 0.006,
              6,
              22,
              0.855,
              0.892,
              true,
              { frontU: legUv.frontU, backU: legUv.backU, vRange: [0.02, 0.09] }
            );
            const cuffMesh = new THREE.Mesh(cuffGeo, trimMat);
            cuffMesh.castShadow = true;
            outfitGroup.add(cuffMesh);
          }

          if (item.garmentType === 'cargo') {
            const pPos = legCurve.getPointAt(0.38);
            const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.13, 0.092), trimMat);
            pocket.position.set(pPos.x + side * (0.072 + wideAdd), pPos.y, pPos.z + 0.008);
            pocket.castShadow = true;
            outfitGroup.add(pocket);
          }
        });
      }
    }

    // --- LAYER B & C: MULTI-LAYER STACKED TOPS + OUTERWEAR (Always parametric UV mesh so fit/layering never clips) ---
    const anyLowerHasHemPeek = upperStack.some(n => n.peekFromAbove.hemPeek);

    upperStack.forEach((node, idx) => {
      const item = node.entry.item;
      const isOuterCat = item.category === 'outerwear';
      const layerEase = layerEaseByInstance[node.entry.instanceId];

      const isTrench = item.garmentType === 'trench';
      const isMoto = item.garmentType === 'jacket';
      const isBlazer = item.garmentType === 'blazer';
      const isHoodie = item.garmentType === 'hoodie';
      const isKnit = item.garmentType === 'knit';
      const isShirt = item.garmentType === 'shirt';
      const isTee = item.garmentType === 'tee';
      const isOpen = node.wearMode === 'layered-open';

      // =========================================================================
      // ACTUAL SCULPTED 3D T-SHIRT MESH (`/models/tshirt.glb` — 19.5k triangles)
      // Live-morphed to cm body metrics, silhouette ease, full/french tuck & layering!
      // =========================================================================
      const tshirtTpl = isTee && !isOpen ? tshirtTemplateRef.current : null;
      if (tshirtTpl) {
        const outerAbove = upperStack.slice(idx + 1);
        const coveredByLongOuter = outerAbove.some(o => o.entry.item.category === 'outerwear' || o.entry.item.garmentType !== 'tee');
        const hasRealPhoto = isRealGarmentImage(item.textureAtlasUrl) || isRealGarmentImage(item.image);
        const baseHex = hasRealPhoto && item.aiTagMeta?.dominantHex ? item.aiTagMeta.dominantHex : getColorHex(item.color);

        const silX =
          item.silhouette === 'oversized' ? 1.12 : item.silhouette === 'relaxed' ? 1.04 : item.silhouette === 'tailored' ? 0.99 : 0.94;
        const silZ =
          item.silhouette === 'oversized' ? 1.10 : item.silhouette === 'relaxed' ? 1.03 : item.silhouette === 'tailored' ? 0.98 : 0.93;
        const layerScale = idx > 0 ? 1.04 + idx * 0.04 : coveredByLongOuter ? 0.94 : 1.0;

        // Keep natural chest/sleeve vertical proportions; adjust untucked hem cleanly by silhouette/hem-peek
        const baseScaleY = item.silhouette === 'oversized' ? 0.98 : 0.90;
        const yOff = 1.334 + (node.peekFromAbove.collarPeek ? 0.012 : 0);
        const zOff = 0.012;
        const untuckedTargetMinY = node.peekFromAbove.hemPeek
          ? 0.985
          : item.silhouette === 'oversized'
            ? 0.955
            : item.silhouette === 'relaxed'
              ? 1.02
              : 1.075;

        // Clone geometry and apply smooth real-time anatomical vertex morphing (~0.6ms for 10.5k verts)
        const geo = tshirtTpl.geometry.clone();
        const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const count = posAttr.count;

        for (let i = 0; i < count; i++) {
          const i3 = i * 3;
          let vx = arr[i3];
          let vy = arr[i3 + 1];
          let vz = arr[i3 + 2];

          // Blend chest -> waist -> hip horizontal scaling along vertical height of shirt (vy in [-0.352 .. +0.261])
          const waistBlend = Math.max(0, Math.min(1, (-0.02 - vy) / 0.30));
          const sx = (chestS * shMod * (1 - waistBlend) + Math.max(waistS, hipS * 0.92) * waistBlend) * silX * layerScale;
          const sz = (chestS * (1 - waistBlend) + Math.max(waistS, hipS * 0.90) * waistBlend) * silZ * layerScale;

          vx *= sx;
          vz = vz * sz + zOff;
          let wy = vy * baseScaleY + yOff;

          // If worn under a blazer/coat/hoodie, smoothly tuck short sleeves inside the outer sleeve so they never poke through
          if (coveredByLongOuter && Math.abs(vx) > 0.165 * chestS * shMod) {
            const excess = Math.abs(vx) - 0.165 * chestS * shMod;
            vx = Math.sign(vx) * (0.165 * chestS * shMod + excess * 0.25);
            vz *= 0.85;
          }

          // Real 3D Full Tuck / French Tuck / Hem Length without squashing chest prints or sleeves!
          if (node.tuckMode === 'full') {
            if (wy < 1.225) {
              const t = Math.min(1, (1.225 - wy) / 0.14);
              // Subtle natural bloused ease just above waistband, tapering cleanly inside trousers at y=1.18
              const blouse = wy > 1.185 ? 1.0 + Math.sin(((1.225 - wy) / 0.04) * Math.PI) * 0.025 : 1.0 - t * 0.19;
              vx *= blouse;
              vz = (vz - zOff) * blouse + zOff;
              if (wy < 1.145) wy = 1.145 + (wy - 1.145) * 0.08;
            }
          } else if (node.tuckMode === 'french') {
            // Front-center tucks cleanly into the waistband while sides & back drape naturally below
            const frontWeight =
              vz > 0.005
                ? Math.max(0, Math.min(1, (vz - 0.005) / 0.075)) * Math.max(0, Math.min(1, (0.135 - Math.abs(vx)) / 0.075))
                : 0;
            if (wy < 1.22 && frontWeight > 0.01) {
              const t = Math.min(1, (1.22 - wy) / 0.16) * frontWeight;
              const pinch = 1.0 - t * 0.18;
              vx *= pinch;
              vz = (vz - zOff) * pinch + zOff;
              const tuckedY = wy < 1.145 ? 1.145 + (wy - 1.145) * 0.10 : wy;
              wy = wy * (1 - frontWeight) + tuckedY * frontWeight;
            } else if (wy < 1.045) {
              wy = 1.045 + (wy - 1.045) * 0.35;
            }
          } else if (wy < untuckedTargetMinY) {
            // Smooth hem crop for tailored/fitted untucked tees without distorting upper chest
            wy = untuckedTargetMinY + (wy - untuckedTargetMinY) * 0.25;
          }

          arr[i3] = vx;
          arr[i3 + 1] = wy;
          arr[i3 + 2] = vz;
        }
        posAttr.needsUpdate = true;
        geo.computeVertexNormals();

        const teeMat = new THREE.MeshPhysicalMaterial({
          color: baseHex,
          roughness: 0.88,
          metalness: 0.01,
          sheen: 0.32,
          sheenRoughness: 0.78,
          sheenColor: new THREE.Color(shadeHex(baseHex, 16)),
          normalMap: tshirtTpl.normalMap || undefined,
          normalScale: tshirtTpl.normalScale.clone(),
          aoMap: tshirtTpl.aoMap || undefined,
          aoMapIntensity: 0.62,
          side: THREE.DoubleSide,
        });

        if (idx > 0) {
          teeMat.polygonOffset = true;
          teeMat.polygonOffsetFactor = -2 * idx;
          teeMat.polygonOffsetUnits = -2 * idx;
        }

        if (hasRealPhoto) {
          const applyTeePattern = (loaded: CachedGarmentTextures) => {
            if (!mountedRef.current || outfitBuildSeqRef.current !== seq) return;
            const patternTex = loaded.tshirtPatternMap || loaded.map;
            teeMat.map = patternTex;
            teeMat.color.set('#FFFFFF');
            teeMat.needsUpdate = true;
          };
          const cached = garmentTextureCacheRef.current.get(getGarmentTextureCacheKey(item));
          if (cached && cached.tshirtPatternMap) {
            applyTeePattern(cached);
          } else {
            getOrLoadGarmentTextures(item).then(loaded => {
              if (loaded) applyTeePattern(loaded);
            });
          }
        }

        const teeMesh = new THREE.Mesh(geo, teeMat);
        teeMesh.castShadow = true;
        teeMesh.receiveShadow = true;
        outfitGroup.add(teeMesh);
        return;
      }

      const mat = makeClothMat(item, { isOuter: idx > 0 || isOuterCat, layerDepth: idx });
      const sleeveMat = makeClothMat(item, { isOuter: idx > 0 || isOuterCat, layerDepth: idx, useFabricSwatch: true });
      const trimMat = makeClothMat(item, { shade: -14, isOuter: idx > 0 || isOuterCat, layerDepth: idx, useFabricSwatch: true });

      let minY = isTrench
        ? 0.44
        : isMoto
          ? 1.04
          : isBlazer
            ? 0.93
            : item.silhouette === 'oversized'
              ? 0.96
              : item.silhouette === 'relaxed'
                ? 1.03
                : 1.10;

      if (node.tuckMode === 'full') {
        minY = 1.155;
      } else if (node.tuckMode === 'french') {
        minY = 1.132;
      } else if (node.peekFromAbove.hemPeek) {
        minY = Math.min(minY, 0.99);
      } else if (idx > 0 && !isOuterCat && anyLowerHasHemPeek) {
        minY = Math.max(minY, 1.06);
      }

      const upperRings = buildTorsoRings(
        layerEase,
        layerEase + 0.004,
        layerEase + 0.004,
        Math.max(0.90, minY),
        isOuterCat ? 1.565 : 1.56,
        isHoodie ? 8 : 0,
        isHoodie ? 0.003 : 0
      );

      const torsoRings: LoftRing[] = isTrench
        ? [
            { y: 0.44, rx: 0.245 * hipS + layerEase, rzFront: 0.165 * hipS + layerEase, rzBack: 0.195 * hipS + layerEase, zOff: -0.008, pleatFreq: 10, pleatAmp: 0.008 },
            { y: 0.68, rx: 0.210 * hipS + layerEase, rzFront: 0.142 * hipS + layerEase, rzBack: 0.168 * hipS + layerEase, zOff: -0.008, pleatFreq: 10, pleatAmp: 0.005 },
            ...upperRings,
          ]
        : upperRings;

      // v2 rectified UV atlas already spans pure interior torso cloth edge-to-edge (zero collar hole / zero streaks)
      const torsoUv = {
        frontU: [0.02, 0.48] as [number, number],
        backU: [0.52, 0.98] as [number, number],
        vRange: [node.tuckMode === 'full' ? 0.16 : 0.02, 0.98] as [number, number],
      };

      const openFrontRad = isOpen ? (isOuterCat ? 0.62 : 0.48) : 0;
      if (torsoRings.length >= 2) {
        const torsoMesh = new THREE.Mesh(createAnatomicalLoft(torsoRings, 50, openFrontRad, torsoUv), mat);
        torsoMesh.castShadow = true;
        torsoMesh.receiveShadow = true;
        outfitGroup.add(torsoMesh);
      }

      if ((isHoodie || isKnit) && !isOpen && node.tuckMode !== 'full' && torsoRings[0]) {
        const botR = torsoRings[0];
        const hemBand: LoftRing[] = [
          { ...botR, y: botR.y - 0.022, rx: botR.rx * 0.965, rzFront: botR.rzFront * 0.965, rzBack: botR.rzBack * 0.965 },
          { ...botR, y: botR.y + 0.020, rx: botR.rx * 1.005, rzFront: botR.rzFront * 1.005, rzBack: botR.rzBack * 1.005 },
        ];
        outfitGroup.add(
          new THREE.Mesh(
            createAnatomicalLoft(hemBand, 44, 0, { frontU: [0.10, 0.40], backU: [0.60, 0.90], vRange: [0.02, 0.09] }),
            trimMat
          )
        );
      }

      const collarBoostY = node.peekFromAbove.collarPeek ? 0.016 : 0;
      if (isOuterCat) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.072 + idx * 0.004, 0.017, 12, 28, Math.PI * 1.48), trimMat);
        collar.rotation.x = Math.PI / 2;
        collar.rotation.z = -Math.PI * 0.24;
        collar.position.set(0, 1.572, -0.008);
        outfitGroup.add(collar);

        if (isOpen || isBlazer || isTrench) {
          ([-1, 1] as const).forEach(side => {
            const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.25, 0.016), trimMat);
            lapel.position.set(side * (0.078 * chestS + layerEase * 0.5), 1.385, 0.132 * chestS + layerEase);
            lapel.rotation.z = side * -0.17;
            lapel.rotation.y = side * 0.38;
            lapel.castShadow = true;
            outfitGroup.add(lapel);
          });
        }
        if (isTrench) {
          const beltMat = new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.48 });
          const belt = new THREE.Mesh(new THREE.TorusGeometry(0.140 * waistS + layerEase, 0.014, 12, 40), beltMat);
          belt.rotation.x = Math.PI / 2;
          belt.scale.set(1.06, 0.78, 1);
          belt.position.set(0, 1.175, 0.005);
          outfitGroup.add(belt);
        }
      } else if (isKnit) {
        const turtleRings: LoftRing[] = [
          { y: 1.545, rx: 0.062 + idx * 0.003, rzFront: 0.058 + idx * 0.003, rzBack: 0.060 + idx * 0.003, zOff: -0.004 },
          { y: 1.618 + collarBoostY, rx: 0.055 + idx * 0.003, rzFront: 0.054 + idx * 0.003, rzBack: 0.056 + idx * 0.003, zOff: -0.001 },
        ];
        outfitGroup.add(
          new THREE.Mesh(
            createAnatomicalLoft(turtleRings, 32, 0, { frontU: [0.18, 0.32], backU: [0.68, 0.82], vRange: [0.88, 0.98] }),
            trimMat
          )
        );
      } else if (isHoodie) {
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.118, 26, 20), trimMat);
        hood.scale.set(1.12, 0.72, 0.96);
        hood.position.set(0, 1.585, -0.055 - idx * 0.01);
        hood.castShadow = true;
        outfitGroup.add(hood);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.064 + idx * 0.004, 0.019, 14, 28), trimMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 1.56, 0.004);
        outfitGroup.add(collar);

        if (!isOpen && torsoRings[0]) {
          const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.19 * waistS, 0.11, 0.026), trimMat);
          pocket.position.set(0, minY + 0.11, (torsoRings[0].rzFront || 0.12) + 0.006);
          outfitGroup.add(pocket);
        }
      } else if (isShirt) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058 + idx * 0.003, 0.016, 12, 28), trimMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 1.568 + collarBoostY, 0.002);
        outfitGroup.add(collar);
        if (!isOpen) {
          const placket = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.36, 0.012), trimMat);
          placket.position.set(0, 1.33, 0.126 * chestS + layerEase);
          outfitGroup.add(placket);
        }
      } else {
        // Refined ribbed crew-neck collar band hugging the collarbone smoothly (no thick donut!)
        const crewRings: LoftRing[] = [
          { y: 1.546, rx: 0.068 + idx * 0.002, rzFront: 0.063 + idx * 0.002, rzBack: 0.065 + idx * 0.002, zOff: -0.004 },
          { y: 1.564 + collarBoostY, rx: 0.060 + idx * 0.002, rzFront: 0.056 + idx * 0.002, rzBack: 0.058 + idx * 0.002, zOff: -0.004 },
          { y: 1.572 + collarBoostY, rx: 0.058 + idx * 0.002, rzFront: 0.055 + idx * 0.002, rzBack: 0.057 + idx * 0.002, zOff: -0.004 },
        ];
        const crewMesh = new THREE.Mesh(
          createAnatomicalLoft(crewRings, 36, 0),
          node.peekFromAbove.collarPeek ? sleeveMat : trimMat
        );
        crewMesh.castShadow = true;
        outfitGroup.add(crewMesh);
      }

      const isTopMostLayer = idx === upperStack.length - 1;
      const outerAbove = upperStack.slice(idx + 1);
      const coveredByLongOuter = outerAbove.some(o => o.entry.item.category === 'outerwear' || o.entry.item.garmentType !== 'tee');
      const outerHasRolledOrPeek =
        node.peekFromAbove.cuffPeek ||
        outerAbove.some(o => o.modifiers.includes('sleeves-rolled') || o.modifiers.includes('sleeves-pushed'));

      const shouldRenderSleeves =
        isTopMostLayer ||
        (!coveredByLongOuter && isTee) ||
        (!isTee && outerHasRolledOrPeek);

      if (shouldRenderSleeves) {
        const isShort = isTee;
        const isRolledSelf =
          node.modifiers.includes('sleeves-rolled') ||
          node.modifiers.includes('sleeves-pushed') ||
          (idx > 0 && upperStack[idx - 1]?.peekFromAbove.cuffPeek);

        const sleeveEnd = isShort ? 0.435 : isRolledSelf ? 0.81 : isOuterCat ? 0.95 : 0.945;
        const sleeveStart = !isTopMostLayer && outerHasRolledOrPeek ? 0.72 : 0;

        ([-1, 1] as const).forEach(side => {
          const slvCurve = getSleeveCurve(side);
          const sleeveRadius = (t: number) => {
            if (isShort) {
              // Smooth shoulder-seam integration tapering into a relaxed, naturally draped T-shirt sleeve opening
              if (t < 0.14) {
                const u = t / 0.14;
                return 0.040 + u * 0.011 + layerEase * 0.36;
              }
              const u = Math.min(1, (t - 0.14) / Math.max(0.01, sleeveEnd - 0.14));
              return (0.051 - u * 0.004 + layerEase * 0.44) + Math.sin(u * Math.PI) * 0.0018;
            }
            if (t < 0.14) {
              const u = t / 0.14;
              return (isOuterCat ? 0.044 : 0.040) + u * 0.012 + layerEase * 0.38;
            }
            const base = (isOuterCat ? 0.056 : 0.050) - (t - 0.14) * 0.019 + layerEase * 0.48;
            const elbowCrease = Math.sin(t * 14) * 0.0015;
            return base + elbowCrease;
          };

          const sleeveMesh = new THREE.Mesh(
            createVariableTube(slvCurve, sleeveRadius, 28, 24, sleeveStart, sleeveEnd, true),
            sleeveMat
          );
          sleeveMesh.castShadow = true;
          sleeveMesh.receiveShadow = true;
          outfitGroup.add(sleeveMesh);

          if (isShort) {
            // Subtle crisp double-stitched tee sleeve hem edge
            const teeHem = new THREE.Mesh(
              createVariableTube(
                slvCurve,
                () => 0.0475 + layerEase * 0.44,
                4,
                22,
                sleeveEnd - 0.022,
                sleeveEnd + 0.003,
                true
              ),
              trimMat
            );
            outfitGroup.add(teeHem);
          } else {
            const cuffMesh = new THREE.Mesh(
              createVariableTube(slvCurve, () => 0.030 + layerEase * 0.38, 6, 20, sleeveEnd - 0.055, sleeveEnd + 0.01, true),
              trimMat
            );
            outfitGroup.add(cuffMesh);
          }
        });
      }
    });

    // --- LAYER C2: DRAPED OVER SHOULDERS ---
    graph.drapedLayers.forEach((node, dIdx) => {
      const item = node.entry.item;
      const drapeMat = makeClothMat(item, { isOuter: true, layerDepth: upperStack.length + dIdx + 1, useFabricSwatch: true });
      const trimMat = makeClothMat(item, { shade: -14, isOuter: true, layerDepth: upperStack.length + dIdx + 1, useFabricSwatch: true });
      const dEase = topMostEase + 0.022 + dIdx * 0.012;

      const capeRings = buildTorsoRings(dEase, dEase, dEase + 0.010, 1.34, 1.565);
      if (capeRings.length >= 2) {
        const capeMesh = new THREE.Mesh(
          createAnatomicalLoft(capeRings, 44, 1.55, { frontU: [0.10, 0.40], backU: [0.60, 0.90], vRange: [0.55, 0.98] }),
          drapeMat
        );
        capeMesh.castShadow = true;
        capeMesh.receiveShadow = true;
        outfitGroup.add(capeMesh);
      }

      const knotted = node.modifiers.includes('knotted-front');
      ([-1, 1] as const).forEach(side => {
        const sleeveCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * (shX - 0.01), 1.505, -0.015),
          new THREE.Vector3(side * (shX * 0.72), 1.49, 0.095 + dEase),
          new THREE.Vector3(side * (knotted ? 0.035 : 0.072), 1.40, 0.135 + dEase),
          new THREE.Vector3(side * (knotted ? 0.015 : 0.068), knotted ? 1.34 : 1.25, 0.145 + dEase),
        ]);
        const sMesh = new THREE.Mesh(
          createVariableTube(sleeveCurve, t => 0.036 - t * 0.010, 20, 16, 0, 1, true),
          drapeMat
        );
        sMesh.castShadow = true;
        outfitGroup.add(sMesh);
      });

      if (knotted) {
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 14), trimMat);
        knot.scale.set(1.25, 0.85, 0.9);
        knot.position.set(0, 1.375, 0.145 + dEase);
        knot.castShadow = true;
        outfitGroup.add(knot);
      }
    });

    // --- LAYER C3: TIED AT WAIST ---
    graph.waistTiedLayers.forEach((node, wIdx) => {
      const item = node.entry.item;
      const tieMat = makeClothMat(item, { isOuter: true, layerDepth: upperStack.length + wIdx + 2, useFabricSwatch: true });
      const trimMat = makeClothMat(item, { shade: -14, isOuter: true, layerDepth: upperStack.length + wIdx + 2, useFabricSwatch: true });
      const wEase = Math.max(topMostEase, 0.018) + 0.016 + wIdx * 0.012;

      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.142 * waistS + wEase, 0.030, 14, 42), tieMat);
      wrap.rotation.x = Math.PI / 2;
      wrap.scale.set(1.06, 0.78, 1.15);
      wrap.position.set(0, 1.145, 0.004);
      wrap.castShadow = true;
      outfitGroup.add(wrap);

      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.038, 16, 14), trimMat);
      knot.position.set(0, 1.145, 0.118 * waistS + wEase + 0.016);
      knot.castShadow = true;
      outfitGroup.add(knot);

      ([-1, 1] as const).forEach(side => {
        const tailCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.025, 1.14, 0.120 * waistS + wEase + 0.014),
          new THREE.Vector3(side * 0.068, 1.04, 0.128 * hipS + wEase),
          new THREE.Vector3(side * 0.082, 0.92, 0.125 * hipS + wEase),
        ]);
        const tail = new THREE.Mesh(
          createVariableTube(tailCurve, t => 0.028 - t * 0.006, 14, 14, 0, 1, true),
          tieMat
        );
        tail.castShadow = true;
        outfitGroup.add(tail);
      });
    });

    // --- LAYER D: SCULPTED STUDIO FOOTWEAR (Supports direct 1:1 .GLB rigid anchoring!) ---
    if (shoeEntry) {
      const shoeMat = makeClothMat(shoeEntry.item);
      const soleMat = new THREE.MeshStandardMaterial({
        color: shoeEntry.item.garmentType === 'sneakers' ? '#FAFAFA' : '#111113',
        roughness: 0.58,
      });
      const isBoot = shoeEntry.item.garmentType === 'boots';

      ([-1, 1] as const).forEach(side => {
        const ankle = getLegCurve(side).getPointAt(1);
        const shoeGrp = new THREE.Group();
        shoeGrp.position.set(ankle.x, 0.036, ankle.z);
        shoeGrp.rotation.y = side * 0.08;

        if (isBoot) {
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.042, 0.145, 22), shoeMat);
          shaft.position.set(0, 0.125, -0.002);
          shaft.castShadow = true;
          shoeGrp.add(shaft);
        }

        const vamp = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.062, 0.115), shoeMat);
        vamp.position.set(0, 0.056, 0.018);
        vamp.castShadow = true;
        shoeGrp.add(vamp);

        const toe = new THREE.Mesh(new THREE.SphereGeometry(0.040, 20, 16), shoeMat);
        toe.scale.set(0.96, 0.72, 1.45);
        toe.position.set(0, 0.046, 0.095);
        toe.castShadow = true;
        shoeGrp.add(toe);

        const sole = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.024, 0.215), soleMat);
        sole.position.set(0, 0.014, 0.044);
        shoeGrp.add(sole);

        outfitGroup.add(shoeGrp);

        if (shoeEntry.item.model3dUrl) {
          mountRigidGlbAtAnchor(shoeEntry.item, shoeGrp, {
            targetMaxDim: isBoot ? 0.26 : 0.23,
            anchorPos: new THREE.Vector3(ankle.x, 0.036, ankle.z + 0.035),
            rotation: new THREE.Euler(0, side * 0.08, 0),
            alignBottom: true,
            mirrorX: side === -1,
          });
        }
      });
    }

    // --- LAYER E: SCULPTED ACCESSORIES (Supports direct 1:1 .GLB for bags, hats, shades & belts!) ---
    accEntries.forEach(acc => {
      const mat = makeClothMat(acc.item);
      if (isHatItem(acc.item)) {
        const hatGrp = new THREE.Group();
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.074, 0.082, 0.092, 28), mat);
        crown.position.set(0, 1.885, 0.002);
        crown.castShadow = true;
        hatGrp.add(crown);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.142, 0.010, 32), mat);
        brim.position.set(0, 1.842, 0.005);
        brim.castShadow = true;
        hatGrp.add(brim);
        outfitGroup.add(hatGrp);

        if (acc.item.model3dUrl) {
          mountRigidGlbAtAnchor(acc.item, hatGrp, {
            targetMaxDim: 0.23,
            anchorPos: new THREE.Vector3(0, 1.835, 0.002),
            alignBottom: true,
          });
        }
      } else if (acc.item.garmentType === 'sunglasses') {
        const shadesGrp = new THREE.Group();
        const lensMat = new THREE.MeshPhysicalMaterial({ color: getColorHex(acc.item.color), roughness: 0.08, metalness: 0.4, clearcoat: 1.0 });
        ([-1, 1] as const).forEach(side => {
          const lens = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.030, 0.012), lensMat);
          lens.position.set(side * 0.035, 1.762, 0.096);
          lens.rotation.y = side * -0.15;
          shadesGrp.add(lens);

          const temple = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.009, 0.095), mat);
          temple.position.set(side * 0.068, 1.764, 0.046);
          shadesGrp.add(temple);
        });
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, 0.012), mat);
        bridge.position.set(0, 1.768, 0.098);
        shadesGrp.add(bridge);
        outfitGroup.add(shadesGrp);

        if (acc.item.model3dUrl) {
          mountRigidGlbAtAnchor(acc.item, shadesGrp, {
            targetMaxDim: 0.15,
            anchorPos: new THREE.Vector3(0, 1.762, 0.082),
          });
        }
      } else if (acc.item.garmentType === 'bag') {
        const isCrossbody = graph.bagModes[acc.instanceId] === 'crossbody';
        const bagGrp = new THREE.Group();

        if (isCrossbody) {
          const anchor = new THREE.Vector3(0.185 * hipS + 0.02, 0.99, 0.045);
          const bag = new THREE.Mesh(new THREE.BoxGeometry(0.165, 0.145, 0.068), mat);
          bag.position.copy(anchor);
          bag.rotation.y = 0.25;
          bag.castShadow = true;
          bagGrp.add(bag);

          const strapCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.125 * chestS, 1.515, 0.03 + topMostEase),
            new THREE.Vector3(0.01, 1.32, 0.135 * chestS + topMostEase + 0.018),
            new THREE.Vector3(0.165 * hipS + 0.02, 1.05, 0.065),
          ]);
          outfitGroup.add(new THREE.Mesh(createVariableTube(strapCurve, () => 0.0085, 20, 10, 0, 1, false), mat));
          outfitGroup.add(bagGrp);

          if (acc.item.model3dUrl) {
            mountRigidGlbAtAnchor(acc.item, bagGrp, {
              targetMaxDim: 0.21,
              anchorPos: anchor,
              rotation: new THREE.Euler(0, 0.25, 0),
            });
          }
        } else {
          const wrist = getArmCurve(1).getPointAt(1);
          const anchor = new THREE.Vector3(wrist.x + 0.032, wrist.y - 0.145, wrist.z + 0.014);
          const bag = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.165, 0.072), mat);
          bag.position.copy(anchor);
          bag.castShadow = true;
          bagGrp.add(bag);
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.007, 8, 20, Math.PI), mat);
          handle.position.set(wrist.x + 0.032, wrist.y - 0.062, wrist.z + 0.014);
          bagGrp.add(handle);
          outfitGroup.add(bagGrp);

          if (acc.item.model3dUrl) {
            mountRigidGlbAtAnchor(acc.item, bagGrp, {
              targetMaxDim: 0.24,
              anchorPos: anchor,
            });
          }
        }
      } else if (acc.item.garmentType === 'belt') {
        const beltGrp = new THREE.Group();
        const targetInfo = graph.beltTargets[acc.instanceId];
        const targetEase =
          targetInfo && targetInfo.targetCategory !== 'bottoms'
            ? (layerEaseByInstance[targetInfo.targetInstanceId] ?? topMostEase) + 0.012
            : targetInfo?.targetCategory === 'bottoms'
              ? 0.014
              : upperStack.length > 0
                ? topMostEase + 0.012
                : 0.012;
        const belt = new THREE.Mesh(new THREE.TorusGeometry(0.134 * waistS + targetEase, 0.013, 12, 40), mat);
        belt.rotation.x = Math.PI / 2;
        belt.scale.set(1.06, 0.76, 1);
        belt.position.set(0, 1.165, 0.008);
        beltGrp.add(belt);
        const buckle = new THREE.Mesh(
          new THREE.BoxGeometry(0.034, 0.028, 0.012),
          new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.85, roughness: 0.22 })
        );
        buckle.position.set(0, 1.165, 0.106 * waistS + targetEase);
        beltGrp.add(buckle);
        outfitGroup.add(beltGrp);

        if (acc.item.model3dUrl) {
          mountRigidGlbAtAnchor(acc.item, beltGrp, {
            targetMaxDim: (0.134 * waistS + targetEase) * 2.18,
            anchorPos: new THREE.Vector3(0, 1.165, 0.008),
          });
        }
      } else if (acc.item.model3dUrl) {
        // Generic custom 3D accessory anchored near right hand/shoulder
        const wrist = getArmCurve(1).getPointAt(1);
        const placeholder = new THREE.Group();
        outfitGroup.add(placeholder);
        mountRigidGlbAtAnchor(acc.item, placeholder, {
          targetMaxDim: 0.18,
          anchorPos: new THREE.Vector3(wrist.x + 0.03, wrist.y - 0.12, wrist.z + 0.015),
        });
      }
    });

    outfitGroup.scale.set(1, heightS, 1);
  }, [chainedEntries, connections, userProfile, finish, customGlbName, tshirtModelReady]);

  const snapCamera = (view: 'front' | '3/4' | 'side' | 'back') => {
    setCameraView(view);
    setAutoRotate(false);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    if (view === 'front') cam.position.set(0, 1.32, 3.8);
    else if (view === '3/4') cam.position.set(0.95, 1.32, 3.65);
    else if (view === 'side') cam.position.set(3.75, 1.32, 0.1);
    else cam.position.set(0, 1.32, -3.8);
    ctrl.target.set(0, 1.04, 0);
    ctrl.update();
  };

  return (
    <div
      style={{ backgroundColor: hdriConfig.fallbackBg }}
      className={
        expanded
          ? 'fixed inset-4 sm:inset-6 z-50 border-2 border-obsidian shadow-2xl overflow-hidden select-none transition-colors duration-300'
          : 'relative w-full h-[500px] sm:h-[600px] xl:h-[640px] overflow-hidden select-none transition-colors duration-300'
      }
    >
      {/* Three.js WebGL Mount */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top Left Telemetry & Mannequin Finish Switcher */}
      <div className="absolute top-3 left-3 space-y-1.5 z-10">
        <div className="pointer-events-none inline-flex items-center gap-1.5 bg-obsidian/90 text-white px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest">
          <span className="w-2 h-2 rounded-full bg-vermilion inline-block" />
          {customGlbName ? `CUSTOM 3D: ${customGlbName}` : `STUDIO MANNEQUIN (${userProfile.bodyShape})`}
          {realPhotoCount > 0 && !customGlbName && (
            <span className="ml-1 px-1.5 py-0.5 bg-jade text-white text-[8px] font-bold">
              {realPhotoCount} REAL UV
            </span>
          )}
          {rigidGlbCount > 0 && !customGlbName && (
            <span className="ml-0.5 px-1.5 py-0.5 bg-vermilion text-white text-[8px] font-bold">
              {rigidGlbCount} .GLB
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="pointer-events-none font-mono text-[9px] bg-white/85 backdrop-blur px-2 py-1 border border-obsidian/15 text-obsidian">
            {userProfile.height}cm • C:{userProfile.chest} W:{userProfile.waist} H:{userProfile.hips}
            {entries.length > 0 ? ` • ${chainedEntries.length}/${entries.length} CHAINED IN 3D` : ''}
          </span>
          <div className="inline-flex bg-white/90 backdrop-blur border border-obsidian/20 p-0.5">
            {(Object.keys(FINISH_PRESETS) as MannequinFinish[]).map(key => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  clearCustomGlb();
                  setFinish(key);
                }}
                className={`px-1.5 py-0.5 font-mono text-[9px] uppercase transition-colors ${
                  finish === key && !customGlbName ? 'bg-obsidian text-white font-bold' : 'text-neutral-600 hover:text-obsidian'
                }`}
              >
                {FINISH_PRESETS[key].label}
              </button>
            ))}
          </div>
          <label
            className="inline-flex items-center gap-1 bg-white/90 hover:bg-obsidian hover:text-white border border-obsidian/25 px-2 py-0.5 font-mono text-[9px] uppercase cursor-pointer transition-colors"
            title="Load a custom Blender / CLO3D .glb mannequin"
          >
            <Upload className="w-2.5 h-2.5" /> .GLB
            <input type="file" accept=".glb,.gltf" className="hidden" onChange={handleGlbUpload} />
          </label>
          {customGlbName && (
            <button
              type="button"
              onClick={clearCustomGlb}
              className="bg-crimson text-white px-1.5 py-0.5 font-mono text-[9px] uppercase"
            >
              Reset GLB
            </button>
          )}
        </div>

        {/* Occasion-Synced 2K Real HDRI Environment Telemetry + Backdrop Switch + Custom .HDR Upload */}
        <div className="flex flex-wrap items-center gap-1">
          <span
            title={customHdriName ? `Custom HDRI: ${customHdriName}` : hdriConfig.credit}
            className="inline-flex items-center gap-1.5 bg-white/90 backdrop-blur border border-obsidian/20 px-2 py-0.5 font-mono text-[9px] uppercase text-obsidian"
          >
            <Sun className={`w-2.5 h-2.5 text-vermilion shrink-0 ${hdriLoading ? 'animate-spin' : ''}`} />
            <span className="font-bold">2K HDRI:</span>
            <span>{hdriLoading ? 'Loading...' : customHdriName ? customHdriName : hdriConfig.label}</span>
            {!customHdriName && !hdriLoading && (
              <span className="inline-flex items-center gap-0.5 ml-0.5">
                {hdriConfig.swatches.map((hex, i) => (
                  <span
                    key={i}
                    className="w-2 h-2 rounded-full border border-black/20"
                    style={{ background: hex }}
                  />
                ))}
              </span>
            )}
          </span>
          <div className="inline-flex bg-white/90 backdrop-blur border border-obsidian/20 p-0.5">
            {(
              [
                ['bokeh', 'Bokeh'],
                ['sharp', '360°'],
                ['solid', 'Studio'],
              ] as const
            ).map(([mode, lbl]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setBackdropMode(mode)}
                title={
                  mode === 'bokeh'
                    ? 'Realistic 360° HDRI with shallow DSLR bokeh'
                    : mode === 'sharp'
                      ? 'Full crisp 360° real HDRI environment'
                      : 'Clean solid studio floor (real HDRI lighting & reflections remain active)'
                }
                className={`px-1.5 py-0.5 font-mono text-[9px] uppercase transition-colors ${
                  backdropMode === mode ? 'bg-obsidian text-white font-bold' : 'text-neutral-600 hover:text-obsidian'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <label
            className="inline-flex items-center gap-1 bg-white/90 hover:bg-obsidian hover:text-white border border-obsidian/25 px-2 py-0.5 font-mono text-[9px] uppercase cursor-pointer transition-colors"
            title="Upload a custom .hdr equirectangular environment map"
          >
            <Upload className="w-2.5 h-2.5" /> .HDR
            <input type="file" accept=".hdr" className="hidden" onChange={handleHdriUpload} />
          </label>
          {customHdriName && (
            <button
              type="button"
              onClick={clearCustomHdri}
              className="bg-crimson text-white px-1.5 py-0.5 font-mono text-[9px] uppercase"
            >
              Auto HDRI
            </button>
          )}
        </div>
      </div>

      {/* Top Right Camera Presets + Expand Button */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-0.5 bg-white/90 backdrop-blur border border-obsidian/20 p-1">
        {(['3/4', 'front', 'side', 'back'] as const).map(v => (
          <button
            key={v}
            type="button"
            onClick={() => snapCamera(v)}
            className={`px-2 py-1 font-mono text-[10px] uppercase transition-colors ${
              cameraView === v && !autoRotate ? 'bg-obsidian text-white' : 'text-obsidian hover:bg-alabaster'
            }`}
          >
            {v}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAutoRotate(r => !r)}
          className={`px-2 py-1 font-mono text-[10px] uppercase border-l border-hairline ${
            autoRotate ? 'text-vermilion font-bold' : 'text-neutral-500'
          }`}
          title="Toggle 360° turntable rotation"
        >
          {autoRotate ? '360° ON' : '360°'}
        </button>
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          className="p-1 border-l border-hairline text-obsidian hover:text-vermilion transition-colors"
          title={expanded ? 'Minimize 3D viewer (Esc)' : 'Expand 3D viewer'}
        >
          {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Bottom Active Dressed Garment Chips (Only chained garments display in 3D!) */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto max-w-[82%]">
          {entries.length === 0 ? (
            <span className="bg-white/90 border border-obsidian/20 px-3 py-1.5 font-mono text-[10px] uppercase text-neutral-600">
              Add garments from catalog &amp; connect them in a 2D Flatlay chain to display in 3D
            </span>
          ) : chainedEntries.length === 0 ? (
            <div className="inline-flex flex-wrap items-center gap-2 bg-white/95 backdrop-blur border border-obsidian px-3 py-1.5 shadow-sm">
              <span className="font-mono text-[10px] uppercase text-obsidian">
                {entries.length} piece{entries.length === 1 ? '' : 's'} not chained yet — connect on 2D Flatlay to show in 3D
              </span>
              {onOpen2dFlatlay && (
                <button
                  type="button"
                  onClick={onOpen2dFlatlay}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-obsidian text-white hover:bg-vermilion font-mono text-[9px] uppercase font-bold transition-colors"
                >
                  <Link2 className="w-2.5 h-2.5" /> Open 2D Chain
                </button>
              )}
              {onAutoWire && entries.length >= 2 && (
                <button
                  type="button"
                  onClick={onAutoWire}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-vermilion text-white hover:bg-obsidian font-mono text-[9px] uppercase font-bold transition-colors"
                >
                  <Sparkles className="w-2.5 h-2.5" /> Auto-Chain
                </button>
              )}
            </div>
          ) : (
            <>
              {chainedEntries.map(e => {
                const fit = itemFits[e.instanceId];
                const dot = fit?.status === 'tight' ? 'bg-crimson' : fit?.status === 'loose' ? 'bg-amberpop' : 'bg-jade';
                const hasPhoto = isRealGarmentImage(e.item.textureAtlasUrl) || isRealGarmentImage(e.item.image);
                return (
                  <span
                    key={e.instanceId}
                    className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur border border-obsidian/25 px-2 py-1 text-[10px] font-mono shadow-sm"
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                    <span className="truncate max-w-[125px] font-medium">{e.item.name}</span>
                    {hasPhoto && <span className="text-[8px] px-1 bg-jade/15 text-jade font-bold">UV</span>}
                    {e.item.model3dUrl && (e.item.category === 'shoes' || e.item.category === 'accessories') && (
                      <span className="text-[8px] px-1 bg-vermilion/15 text-vermilion font-bold">GLB</span>
                    )}
                    <span className="text-neutral-400">({e.selectedSize})</span>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(e.instanceId)}
                      className="ml-0.5 text-neutral-400 hover:text-crimson font-bold"
                      title="Remove from canvas"
                    >
                      &times;
                    </button>
                  </span>
                );
              })}
              {unchainedEntries.length > 0 && (
                <button
                  type="button"
                  onClick={onOpen2dFlatlay}
                  title="Unchained garments on the 2D Flatlay are hidden in 3D until connected"
                  className="inline-flex items-center gap-1 bg-white/80 hover:bg-obsidian hover:text-white border border-dashed border-obsidian/45 px-2 py-1 text-[9px] font-mono uppercase text-neutral-600 transition-colors"
                >
                  <Link2 className="w-2.5 h-2.5" /> +{unchainedEntries.length} unchained (off 3D)
                </button>
              )}
            </>
          )}
        </div>
        <span className="hidden sm:inline-block bg-obsidian/75 text-white font-mono text-[9px] uppercase px-2 py-1">
          Drag to Orbit • Scroll/Pinch Zoom
        </span>
      </div>
    </div>
  );
}
