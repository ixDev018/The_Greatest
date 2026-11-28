'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Maximize2, Minimize2, Upload } from 'lucide-react';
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
import type { CanvasEntry, ClothingItem, GarmentFitResult, UserProfile } from '@/lib/types';

interface Mannequin3DProps {
  entries: Array<CanvasEntry & { item: ClothingItem }>;
  userProfile: UserProfile;
  itemFits: Record<string, GarmentFitResult>;
  onRemoveItem: (instanceId: string) => void;
}

type MannequinFinish = 'bisque' | 'natural' | 'obsidian';

const FINISH_PRESETS: Record<MannequinFinish, { label: string; color: string; roughness: number; metalness: number; clearcoat: number }> = {
  bisque:   { label: 'Bisque',   color: '#ECE7DF', roughness: 0.44, metalness: 0.02, clearcoat: 0.14 },
  natural:  { label: 'Natural',  color: '#D8B79E', roughness: 0.52, metalness: 0.01, clearcoat: 0.08 },
  obsidian: { label: 'Obsidian', color: '#222226', roughness: 0.34, metalness: 0.08, clearcoat: 0.25 },
};

function disposeGroup(group: THREE.Group) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  group.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry);
      if (Array.isArray(obj.material)) obj.material.forEach(m => mats.add(m));
      else if (obj.material) mats.add(obj.material);
    }
  });
  while (group.children.length > 0) group.remove(group.children[0]);
  geos.forEach(g => g.dispose());
  mats.forEach(m => m.dispose());
}

/**
 * Realistic Sculpted Fashion Mannequin Studio (CLO3D-inspired PBR + Three.js)
 * - Softbox studio IBL via RoomEnvironment + PMREMGenerator
 * - Anatomically asymmetric lofted body (S-curve spine, sculpted face/jaw/ears, bust/waist/hips,
 *   curved organic arms/hands, sculpted legs/calves/arched feet) that morphs live to user cm metrics
 * - Strict body-part occlusion guarantees zero skin bleed through garments
 * - Procedural fabric weave bump textures (wool, denim, knit, cotton, satin, leather)
 * - Optional custom .GLB/.GLTF mannequin loader for Blender/CLO3D studio avatars
 */
export default function Mannequin3D({ entries, userProfile, itemFits, onRemoveItem }: Mannequin3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const outfitGroupRef = useRef<THREE.Group | null>(null);
  const bodyGroupRef = useRef<THREE.Group | null>(null);
  const customGlbGroupRef = useRef<THREE.Group | null>(null);
  const autoRotateRef = useRef<boolean>(false);

  const [autoRotate, setAutoRotate] = useState(false);
  const [cameraView, setCameraView] = useState<'front' | '3/4' | 'side' | 'back'>('3/4');
  const [finish, setFinish] = useState<MannequinFinish>('bisque');
  const [expanded, setExpanded] = useState(false);
  const [customGlbName, setCustomGlbName] = useState<string | null>(null);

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

  // Initialize Three.js Studio Scene with RoomEnvironment Softbox IBL
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#EFEEE9');
    scene.fog = new THREE.Fog('#EFEEE9', 7.5, 16);

    const width = container.clientWidth || 500;
    const height = container.clientHeight || 520;

    // Slight editorial 3/4 runway angle by default so S-curve anatomy & lapels pop immediately!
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

    // Photo-real studio softbox reflections using built-in RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.65;

    // 3-Point Editorial Fashion Photography Lighting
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

    // Seamless Fashion Atelier Floor & Subtle Contact Shadow
    const floorMat = new THREE.MeshStandardMaterial({ color: '#EAE8E2', roughness: 0.86, metalness: 0.02 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(6.5, 64), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);

    const pedestalMat = new THREE.MeshStandardMaterial({ color: '#E3E0D8', roughness: 0.65, metalness: 0.05 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.54, 0.036, 64), pedestalMat);
    pedestal.position.y = 0.018;
    pedestal.receiveShadow = true;
    scene.add(pedestal);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.515, 0.535, 64),
      new THREE.MeshBasicMaterial({ color: '#141414', side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.037;
    scene.add(ring);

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

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncSize);
      disposeGroup(bodyGroup);
      disposeGroup(outfitGroup);
      disposeGroup(customGlbGroup);
      envTex.dispose();
      pmrem.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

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
        disposeGroup(grp);
        const model = gltf.scene;
        // Auto-normalize uploaded GLB height to 1.80m standing cleanly on pedestal (y=0.036)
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
    if (customGlbGroupRef.current) disposeGroup(customGlbGroupRef.current);
    setCustomGlbName(null);
  };

  // Build Realistic Anatomical Mannequin + Tailored Draped Garments
  useEffect(() => {
    const bodyGroup = bodyGroupRef.current;
    const outfitGroup = outfitGroupRef.current;
    if (!bodyGroup || !outfitGroup) return;

    disposeGroup(bodyGroup);
    disposeGroup(outfitGroup);

    // If user loaded a custom .GLB mannequin, hide procedural anatomy so theirs takes center stage
    if (customGlbName) return;

    const chestS = Math.max(0.84, Math.min(1.24, (userProfile.chest || 88) / 88));
    const waistS = Math.max(0.82, Math.min(1.26, (userProfile.waist || 68) / 68));
    const hipS = Math.max(0.84, Math.min(1.24, (userProfile.hips || 94) / 94));
    const heightS = Math.max(0.92, Math.min(1.10, (userProfile.height || 168) / 168));
    const shMod =
      userProfile.bodyShape === 'Inverted Triangle' ? 1.09 : userProfile.bodyShape === 'Pear / Triangle' ? 0.94 : 1.0;

    const topEntry = entries.find(e => e.item.category === 'tops');
    const outerEntry = entries.find(e => e.item.category === 'outerwear');
    const botEntry = entries.find(e => e.item.category === 'bottoms');
    const shoeEntry = entries.find(e => e.item.category === 'shoes');
    const accEntries = entries.filter(e => e.item.category === 'accessories');

    const hasTop = Boolean(topEntry);
    const hasOuter = Boolean(outerEntry);
    const hasLongSleeves = hasOuter || (hasTop && topEntry!.item.garmentType !== 'tee');
    const hasShortSleeves = !hasLongSleeves && hasTop && topEntry!.item.garmentType === 'tee';
    const hasBottoms = Boolean(botEntry);
    const isSkirt = hasBottoms && botEntry!.item.garmentType === 'skirt';
    const hasTrousers = hasBottoms && !isSkirt;
    const hasShoes = Boolean(shoeEntry);

    // Realistic Satin-Porcelain / Natural Studio PBR Material
    const fin = FINISH_PRESETS[finish];
    const skinMat = new THREE.MeshPhysicalMaterial({
      color: fin.color,
      roughness: fin.roughness,
      metalness: fin.metalness,
      clearcoat: fin.clearcoat,
      clearcoatRoughness: 0.45,
    });

    // Shared 3D Anatomical Arm & Leg Splines (exact curves shared by skin AND clothing!)
    const shX = 0.184 * chestS * shMod;
    const hipX = 0.088 * hipS;

    const getArmCurve = (side: -1 | 1) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (shX - 0.012), 1.486, -0.004), // deltoid root
        new THREE.Vector3(side * (shX + 0.024), 1.365, -0.008), // mid bicep
        new THREE.Vector3(side * (shX + 0.044), 1.235, -0.014), // natural slightly back elbow
        new THREE.Vector3(side * (shX + 0.056), 1.115, 0.008),  // forearm swell
        new THREE.Vector3(side * (shX + 0.062), 0.995, 0.032),  // relaxed wrist slightly forward
      ]);

    const getLegCurve = (side: -1 | 1) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * hipX, 0.945, -0.004),         // hip socket
        new THREE.Vector3(side * (hipX * 0.98), 0.74, 0.008),  // quadriceps swell
        new THREE.Vector3(side * (hipX * 0.94), 0.525, 0.012), // knee cap
        new THREE.Vector3(side * (hipX * 0.92), 0.345, -0.008),// calf gastrocnemius curve
        new THREE.Vector3(side * (hipX * 0.90), 0.110, -0.004),// slim ankle
      ]);

    // Parametric anatomical torso rings (true human S-curve: chest/bust, sternum, arched waist, glutes)
    const buildTorsoRings = (easeX = 0, easeF = 0, easeB = 0, minY = 0.90, maxY = 1.56, pleatFreq = 0, pleatAmp = 0): LoftRing[] => {
      const base: LoftRing[] = [
        { y: 0.90, rx: 0.118 * hipS, rzFront: 0.088 * hipS, rzBack: 0.104 * hipS, zOff: -0.006, glute: 0.012 },
        { y: 0.96, rx: 0.168 * hipS, rzFront: 0.104 * hipS, rzBack: 0.132 * hipS, zOff: -0.008, glute: 0.022 },
        { y: 1.03, rx: 0.174 * hipS, rzFront: 0.108 * hipS, rzBack: 0.128 * hipS, zOff: -0.004, glute: 0.016 },
        { y: 1.10, rx: 0.146 * waistS, rzFront: 0.098 * waistS, rzBack: 0.100 * waistS, zOff: 0.006 },
        { y: 1.18, rx: 0.125 * waistS, rzFront: 0.092 * waistS, rzBack: 0.086 * waistS, zOff: 0.010 }, // sculpted narrow waist + lumbar curve
        { y: 1.26, rx: 0.140 * chestS, rzFront: 0.104 * chestS, rzBack: 0.096 * chestS, zOff: 0.006 },
        { y: 1.35, rx: 0.156 * chestS, rzFront: 0.122 * chestS, rzBack: 0.106 * chestS, zOff: 0.002, bust: 0.022 * chestS, sternum: 0.012 },
        { y: 1.42, rx: 0.166 * chestS * shMod, rzFront: 0.112 * chestS, rzBack: 0.105 * chestS, zOff: -0.002, bust: 0.010 * chestS, sternum: 0.008 },
        { y: 1.485, rx: 0.180 * chestS * shMod, rzFront: 0.088 * chestS, rzBack: 0.092 * chestS, zOff: -0.004 }, // clavicles & shoulder line
        { y: 1.535, rx: 0.116 * shMod, rzFront: 0.066, rzBack: 0.068, zOff: -0.004 }, // trapezius slope
        { y: 1.560, rx: 0.058, rzFront: 0.054, rzBack: 0.056, zOff: -0.004 },         // collar base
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

    // Sculpted Head, Face, Neck & Ears (always visible)
    bodyGroup.add(createSculptedHeadGroup(skinMat));

    // Exposed Torso (hidden when covered by a Top; gently recessed when ONLY open Outerwear is worn)
    if (!hasTop) {
      const shrink = hasOuter ? -0.016 : 0;
      const minY = hasBottoms ? 1.12 : 0.90;
      const rings = buildTorsoRings(shrink, shrink, shrink, minY, 1.56);
      const torsoMesh = new THREE.Mesh(createAnatomicalLoft(rings, 48, 0), skinMat);
      torsoMesh.castShadow = true;
      torsoMesh.receiveShadow = true;
      bodyGroup.add(torsoMesh);

      // Subtle anatomical seam line on bare mannequin (classic couture dress-form aesthetic!)
      if (!hasOuter) {
        const seamMat = new THREE.MeshStandardMaterial({ color: finish === 'obsidian' ? '#3A3A40' : '#CBC5BA', roughness: 0.8 });
        const waistLine = new THREE.Mesh(new THREE.TorusGeometry(0.125 * waistS, 0.0022, 8, 40), seamMat);
        waistLine.rotation.x = Math.PI / 2;
        waistLine.scale.set(1.0, 0.72, 1.0);
        waistLine.position.set(0, 1.18, 0.008);
        bodyGroup.add(waistLine);
      }
    }

    // Exposed Arms & Sculpted Hands
    ([-1, 1] as const).forEach(side => {
      const armCurve = getArmCurve(side);
      const skinArmRadius = (t: number) => {
        if (t < 0.16) return 0.044 - t * 0.03;       // deltoid shoulder swell
        if (t < 0.48) return 0.038 - (t - 0.16) * 0.022; // bicep -> elbow
        if (t < 0.65) return 0.031 + Math.sin(((t - 0.48) / 0.17) * Math.PI) * 0.004; // upper forearm muscle
        return 0.031 - (t - 0.65) * 0.032;           // taper to slender wrist (0.020)
      };

      if (!hasLongSleeves && !hasShortSleeves) {
        const armGeo = createVariableTube(armCurve, skinArmRadius, 28, 22, 0.0, 1.0, true);
        const armMesh = new THREE.Mesh(armGeo, skinMat);
        armMesh.castShadow = true;
        armMesh.receiveShadow = true;
        bodyGroup.add(armMesh);
      } else if (hasShortSleeves) {
        // Starts cleanly inside the tee's short sleeve opening (t = 0.34 -> 1.0)
        const armGeo = createVariableTube(armCurve, skinArmRadius, 22, 20, 0.34, 1.0, true);
        const armMesh = new THREE.Mesh(armGeo, skinMat);
        armMesh.castShadow = true;
        bodyGroup.add(armMesh);
      } else {
        // Long sleeves: only tiny wrist exit stub inside cuff (t = 0.92 -> 1.0)
        const wristGeo = createVariableTube(armCurve, skinArmRadius, 8, 16, 0.92, 1.0, true);
        bodyGroup.add(new THREE.Mesh(wristGeo, skinMat));
      }

      // Always render sculpted hand + thumb + fingers at wrist end
      bodyGroup.add(createSculptedHand(armCurve.getPointAt(1), side, skinMat));
    });

    // Exposed Legs & Arched Feet
    ([-1, 1] as const).forEach(side => {
      const legCurve = getLegCurve(side);
      const skinLegRadius = (t: number) => {
        if (t < 0.25) return (0.072 - t * 0.048) * hipS; // upper thigh / quad
        if (t < 0.52) return 0.060 * hipS - (t - 0.25) * 0.062; // taper to knee (0.043)
        if (t < 0.72) return 0.043 + Math.sin(((t - 0.52) / 0.20) * Math.PI) * 0.008; // sculpted calf muscle
        return 0.043 - (t - 0.72) * 0.055; // slim Achilles ankle (0.028)
      };

      if (!hasTrousers && !isSkirt) {
        const legMesh = new THREE.Mesh(createVariableTube(legCurve, skinLegRadius, 30, 24, 0, 1, true), skinMat);
        legMesh.castShadow = true;
        legMesh.receiveShadow = true;
        bodyGroup.add(legMesh);
      } else if (isSkirt) {
        // Midi skirt: expose sculpted lower calves & ankles (t = 0.56 -> 1.0)
        const calfMesh = new THREE.Mesh(createVariableTube(legCurve, skinLegRadius, 18, 22, 0.56, 1, true), skinMat);
        calfMesh.castShadow = true;
        bodyGroup.add(calfMesh);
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
    // 2. REALISTIC DRAPED & TEXTURED 3D GARMENTS (PBR FABRIC BUMP + ZERO BLEED)
    // =========================================================================
    const makeClothMat = (item: ClothingItem, opts?: { shade?: number; isOuter?: boolean }) => {
      const baseHex = getColorHex(item.color);
      const hex = opts?.shade ? shadeHex(baseHex, opts.shade) : baseHex;
      const isSatin = item.vibe === 'avant-garde' || /silk|satin/i.test(item.name);
      const isKnit = item.garmentType === 'knit';
      const isDenim = item.garmentType === 'jeans' || /denim/i.test(item.name);
      const isLeather = /leather|boots|loafers/i.test(item.name + ' ' + item.garmentType);
      const isWool = item.garmentType === 'blazer' || item.garmentType === 'trench' || item.garmentType === 'trousers';

      const texKind = isLeather ? 'leather' : isSatin ? 'satin' : isKnit ? 'knit' : isDenim ? 'denim' : isWool ? 'wool' : 'cotton';
      const bump = getFabricBumpTexture(texKind);

      const mat = new THREE.MeshPhysicalMaterial({
        color: hex,
        roughness: isLeather ? 0.34 : isSatin ? 0.28 : isKnit ? 0.90 : isWool ? 0.80 : 0.84,
        metalness: item.color === 'silver' ? 0.65 : isSatin ? 0.14 : 0.02,
        sheen: isLeather ? 0.2 : isSatin ? 0.85 : 0.45,
        sheenRoughness: isSatin ? 0.35 : 0.72,
        sheenColor: new THREE.Color(shadeHex(hex, 22)),
        bumpMap: bump || undefined,
        bumpScale: isKnit ? 0.006 : isDenim ? 0.004 : 0.0025,
        side: THREE.DoubleSide,
      });

      if (!opts?.shade && item.image && item.image.startsWith('data:image/png')) {
        const tex = new THREE.TextureLoader().load(item.image);
        tex.colorSpace = THREE.SRGBColorSpace;
        mat.map = tex;
        mat.color = new THREE.Color('#FFFFFF');
        mat.needsUpdate = true;
      }

      if (opts?.isOuter) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -2;
      }
      return mat;
    };

    const topEase = topEntry
      ? topEntry.item.silhouette === 'oversized'
        ? 0.032
        : topEntry.item.silhouette === 'relaxed'
          ? 0.019
          : topEntry.item.silhouette === 'tailored'
            ? 0.012
            : 0.006
      : 0;

    // --- LAYER A: BOTTOMS (Tailored pleated trousers, denim, cargo, or draped silk midi skirt) ---
    if (botEntry) {
      const item = botEntry.item;
      const botMat = makeClothMat(item);
      const trimMat = makeClothMat(item, { shade: -16 });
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
        const skirtMesh = new THREE.Mesh(createAnatomicalLoft(skirtRings, 56, 0), botMat);
        skirtMesh.castShadow = true;
        skirtMesh.receiveShadow = true;
        outfitGroup.add(skirtMesh);
      } else {
        // High-rise contoured trouser hip & pelvis shell
        const hipRings = buildTorsoRings(0.008 + wideAdd * 0.35, 0.010 + wideAdd * 0.3, 0.010 + wideAdd * 0.3, 0.90, 1.18, 6, 0.0025);
        const hipMesh = new THREE.Mesh(createAnatomicalLoft(hipRings, 48, 0), botMat);
        hipMesh.castShadow = true;
        hipMesh.receiveShadow = true;
        outfitGroup.add(hipMesh);

        // Structured waistband + front button
        const wbRings = buildTorsoRings(0.011 + wideAdd * 0.25, 0.013 + wideAdd * 0.2, 0.013 + wideAdd * 0.2, 1.14, 1.185);
        if (wbRings.length >= 2) {
          outfitGroup.add(new THREE.Mesh(createAnatomicalLoft(wbRings, 44, 0), trimMat));
        }

        // Smooth curved trouser legs following the exact leg curve with natural drape pleats
        ([-1, 1] as const).forEach(side => {
          const legCurve = getLegCurve(side);
          const legEnd = hasShoes && shoeEntry!.item.garmentType === 'boots' ? 0.94 : 0.99;
          const legGeo = createVariableTube(
            legCurve,
            (t, theta) => {
              const baseR = (0.078 - t * 0.022) * hipS + wideAdd;
              const pleat = Math.cos(theta * 2) * (item.garmentType === 'trousers' ? 0.0045 : 0.0018);
              return baseR + pleat;
            },
            28,
            26,
            0.0,
            legEnd,
            true
          );
          const legMesh = new THREE.Mesh(legGeo, botMat);
          legMesh.castShadow = true;
          legMesh.receiveShadow = true;
          outfitGroup.add(legMesh);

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

    // --- LAYER B: TOP GARMENT (Anatomical drape + curved sleeves) ---
    if (topEntry) {
      const item = topEntry.item;
      const topMat = makeClothMat(item);
      const trimMat = makeClothMat(item, { shade: -14 });
      const isHoodie = item.garmentType === 'hoodie';
      const isKnit = item.garmentType === 'knit';
      const isShirt = item.garmentType === 'shirt';
      const isTee = item.garmentType === 'tee';

      const minY = item.silhouette === 'oversized' ? 0.96 : item.silhouette === 'relaxed' ? 1.03 : 1.10;
      const rings = buildTorsoRings(topEase + 0.008, topEase + 0.010, topEase + 0.010, minY, 1.56, isHoodie ? 8 : 0, isHoodie ? 0.003 : 0);
      const topMesh = new THREE.Mesh(createAnatomicalLoft(rings, 48, 0), topMat);
      topMesh.castShadow = true;
      topMesh.receiveShadow = true;
      outfitGroup.add(topMesh);

      // Ribbed bottom hem band
      if (isHoodie || isKnit) {
        const botR = rings[0];
        const hemBand: LoftRing[] = [
          { ...botR, y: botR.y - 0.025, rx: botR.rx * 0.96, rzFront: botR.rzFront * 0.96, rzBack: botR.rzBack * 0.96 },
          { ...botR, y: botR.y + 0.022, rx: botR.rx * 1.005, rzFront: botR.rzFront * 1.005, rzBack: botR.rzBack * 1.005 },
        ];
        outfitGroup.add(new THREE.Mesh(createAnatomicalLoft(hemBand, 44, 0), trimMat));
      }

      // Neckline & Torso Tailoring Details
      if (isKnit) {
        const turtleRings: LoftRing[] = [
          { y: 1.545, rx: 0.062, rzFront: 0.058, rzBack: 0.060, zOff: -0.004 },
          { y: 1.622, rx: 0.055, rzFront: 0.054, rzBack: 0.056, zOff: -0.001 },
        ];
        outfitGroup.add(new THREE.Mesh(createAnatomicalLoft(turtleRings, 32, 0), trimMat));
      } else if (isHoodie) {
        // Sculpted draped hood behind neck + drawcord + kangaroo pocket
        const hood = new THREE.Mesh(new THREE.SphereGeometry(0.118, 26, 20), trimMat);
        hood.scale.set(1.12, 0.72, 0.96);
        hood.position.set(0, 1.585, -0.055);
        hood.castShadow = true;
        outfitGroup.add(hood);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.019, 14, 28), trimMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 1.56, 0.004);
        outfitGroup.add(collar);

        const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.19 * waistS, 0.11, 0.026), trimMat);
        pocket.position.set(0, minY + 0.11, (rings[0]?.rzFront || 0.12) + 0.006);
        outfitGroup.add(pocket);
      } else if (isShirt) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.015, 12, 28), trimMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 1.564, 0.002);
        outfitGroup.add(collar);
        // Subtle vertical button placket following chest
        const placket = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.38, 0.012), trimMat);
        placket.position.set(0, 1.32, 0.128 * chestS + topEase);
        outfitGroup.add(placket);
      } else {
        const crew = new THREE.Mesh(new THREE.TorusGeometry(0.059, 0.011, 12, 28), trimMat);
        crew.rotation.x = Math.PI / 2;
        crew.position.set(0, 1.560, 0);
        outfitGroup.add(crew);
      }

      // Smooth Curved Sleeves (skipped if covered by Outerwear sleeves!)
      if (!hasOuter) {
        ([-1, 1] as const).forEach(side => {
          const armCurve = getArmCurve(side);
          const sleeveEnd = isTee ? 0.38 : 0.94;
          const sleeveRadius = (t: number) => {
            const base = 0.050 - t * 0.018 + topEase * 0.52;
            const elbowCrease = Math.sin(t * 14) * 0.0018;
            return base + elbowCrease;
          };
          const sleeveMesh = new THREE.Mesh(createVariableTube(armCurve, sleeveRadius, 26, 22, 0, sleeveEnd, true), topMat);
          sleeveMesh.castShadow = true;
          sleeveMesh.receiveShadow = true;
          outfitGroup.add(sleeveMesh);

          // Smooth shoulder cap blend
          const shCap = new THREE.Mesh(new THREE.SphereGeometry(0.051 + topEase * 0.5, 20, 16), topMat);
          shCap.position.copy(armCurve.getPointAt(0));
          outfitGroup.add(shCap);

          // Ribbed wrist cuff for long sleeves
          if (!isTee) {
            const cuffMesh = new THREE.Mesh(
              createVariableTube(armCurve, () => 0.030 + topEase * 0.35, 6, 20, 0.89, 0.955, true),
              trimMat
            );
            outfitGroup.add(cuffMesh);
          }
        });
      }
    }

    // --- LAYER C: OUTERWEAR (Blazer, Belted Trench Coat, Moto Jacket) ---
    if (outerEntry) {
      const item = outerEntry.item;
      const outerMat = makeClothMat(item, { isOuter: true });
      const lapelMat = makeClothMat(item, { shade: -15, isOuter: true });
      const isTrench = item.garmentType === 'trench';
      const isMoto = item.garmentType === 'jacket';

      // Guaranteed clearance above inner Top so zero cloth bleed occurs
      const baseEase = hasTop ? topEase + 0.028 : 0.022;
      const coatEase = item.silhouette === 'oversized' ? Math.max(baseEase, 0.044) : item.silhouette === 'relaxed' ? Math.max(baseEase, 0.034) : baseEase;
      const bottomY = isTrench ? 0.44 : isMoto ? 1.04 : 0.93;

      // Full length rings (extending smoothly down to calf for trench coats!)
      const upperRings = buildTorsoRings(coatEase, coatEase + 0.004, coatEase + 0.004, Math.max(0.90, bottomY), 1.565);
      const coatRings: LoftRing[] = isTrench
        ? [
            { y: 0.44, rx: 0.245 * hipS + coatEase, rzFront: 0.165 * hipS + coatEase, rzBack: 0.195 * hipS + coatEase, zOff: -0.008, pleatFreq: 10, pleatAmp: 0.008 },
            { y: 0.68, rx: 0.210 * hipS + coatEase, rzFront: 0.142 * hipS + coatEase, rzBack: 0.168 * hipS + coatEase, zOff: -0.008, pleatFreq: 10, pleatAmp: 0.005 },
            ...upperRings,
          ]
        : upperRings;

      // Clean architectural open front (0.62 rad opening shows layered knit/shirt cleanly!)
      const coatMesh = new THREE.Mesh(createAnatomicalLoft(coatRings, 52, 0.62), outerMat);
      coatMesh.castShadow = true;
      coatMesh.receiveShadow = true;
      outfitGroup.add(coatMesh);

      // Stand/rolled collar around back of neck
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.017, 12, 28, Math.PI * 1.48), lapelMat);
      collar.rotation.x = Math.PI / 2;
      collar.rotation.z = -Math.PI * 0.24;
      collar.position.set(0, 1.572, -0.008);
      outfitGroup.add(collar);

      // Sculpted Notched Lapels + Full Curved Outerwear Sleeves
      ([-1, 1] as const).forEach(side => {
        const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.25, 0.016), lapelMat);
        lapel.position.set(side * (0.078 * chestS + coatEase * 0.5), 1.385, 0.132 * chestS + coatEase);
        lapel.rotation.z = side * -0.17;
        lapel.rotation.y = side * 0.38;
        lapel.castShadow = true;
        outfitGroup.add(lapel);

        const armCurve = getArmCurve(side);
        const outerSleeveR = (t: number) => 0.056 - t * 0.017 + coatEase * 0.52;
        const sleeveMesh = new THREE.Mesh(createVariableTube(armCurve, outerSleeveR, 28, 22, 0, 0.945, true), outerMat);
        sleeveMesh.castShadow = true;
        sleeveMesh.receiveShadow = true;
        outfitGroup.add(sleeveMesh);

        // Tailored shoulder pad cap
        const pad = new THREE.Mesh(new THREE.SphereGeometry(0.058 + coatEase * 0.45, 20, 16), outerMat);
        pad.position.copy(armCurve.getPointAt(0)).add(new THREE.Vector3(side * 0.008, 0.006, 0));
        outfitGroup.add(pad);
      });

      if (isTrench) {
        const beltMat = new THREE.MeshStandardMaterial({ color: '#18181B', roughness: 0.48 });
        const belt = new THREE.Mesh(new THREE.TorusGeometry(0.140 * waistS + coatEase, 0.014, 12, 40), beltMat);
        belt.rotation.x = Math.PI / 2;
        belt.scale.set(1.06, 0.78, 1);
        belt.position.set(0, 1.175, 0.005);
        outfitGroup.add(belt);
      }
    }

    // --- LAYER D: SCULPTED STUDIO FOOTWEAR ---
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
      });
    }

    // --- LAYER E: SCULPTED ACCESSORIES ---
    accEntries.forEach(acc => {
      const mat = makeClothMat(acc.item);
      if (acc.item.garmentType === 'sunglasses') {
        const lensMat = new THREE.MeshPhysicalMaterial({ color: getColorHex(acc.item.color), roughness: 0.08, metalness: 0.4, clearcoat: 1.0 });
        ([-1, 1] as const).forEach(side => {
          const lens = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.030, 0.012), lensMat);
          lens.position.set(side * 0.035, 1.762, 0.096);
          lens.rotation.y = side * -0.15;
          outfitGroup.add(lens);

          const temple = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.009, 0.095), mat);
          temple.position.set(side * 0.068, 1.764, 0.046);
          outfitGroup.add(temple);
        });
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, 0.012), mat);
        bridge.position.set(0, 1.768, 0.098);
        outfitGroup.add(bridge);
      } else if (acc.item.garmentType === 'bag') {
        const wrist = getArmCurve(1).getPointAt(1);
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.185, 0.165, 0.072), mat);
        bag.position.set(wrist.x + 0.032, wrist.y - 0.145, wrist.z + 0.014);
        bag.castShadow = true;
        outfitGroup.add(bag);
        const handle = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.007, 8, 20, Math.PI), mat);
        handle.position.set(wrist.x + 0.032, wrist.y - 0.062, wrist.z + 0.014);
        outfitGroup.add(handle);
      } else if (acc.item.garmentType === 'belt') {
        const beltEase = hasTop ? topEase + 0.014 : 0.012;
        const belt = new THREE.Mesh(new THREE.TorusGeometry(0.132 * waistS + beltEase, 0.013, 12, 40), mat);
        belt.rotation.x = Math.PI / 2;
        belt.scale.set(1.06, 0.76, 1);
        belt.position.set(0, 1.16, 0.008);
        outfitGroup.add(belt);
        const buckle = new THREE.Mesh(
          new THREE.BoxGeometry(0.034, 0.028, 0.012),
          new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.85, roughness: 0.22 })
        );
        buckle.position.set(0, 1.16, 0.104 * waistS + beltEase);
        outfitGroup.add(buckle);
      }
    });

    outfitGroup.scale.set(1, heightS, 1);
  }, [entries, userProfile, finish, customGlbName]);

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
      className={
        expanded
          ? 'fixed inset-4 sm:inset-6 z-50 bg-[#EFEEE9] border-2 border-obsidian shadow-2xl overflow-hidden select-none'
          : 'relative w-full h-[500px] sm:h-[600px] xl:h-[640px] bg-[#EFEEE9] overflow-hidden select-none'
      }
    >
      {/* Three.js WebGL Mount */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Top Left Telemetry & Mannequin Finish Switcher */}
      <div className="absolute top-3 left-3 space-y-1.5 z-10">
        <div className="pointer-events-none inline-flex items-center gap-1.5 bg-obsidian/90 text-white px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest">
          <span className="w-2 h-2 rounded-full bg-vermilion inline-block" />
          {customGlbName ? `CUSTOM 3D: ${customGlbName}` : `STUDIO MANNEQUIN (${userProfile.bodyShape})`}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <span className="pointer-events-none font-mono text-[9px] bg-white/85 backdrop-blur px-2 py-1 border border-obsidian/15 text-obsidian">
            {userProfile.height}cm • C:{userProfile.chest} W:{userProfile.waist} H:{userProfile.hips}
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
              Reset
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

      {/* Bottom Active Dressed Garment Chips */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div className="flex flex-wrap gap-1.5 pointer-events-auto max-w-[82%]">
          {entries.length === 0 ? (
            <span className="bg-white/90 border border-obsidian/20 px-3 py-1.5 font-mono text-[10px] uppercase text-neutral-600">
              Drag or click + Add from catalog (or load a Preset below) to dress the mannequin
            </span>
          ) : (
            entries.map(e => {
              const fit = itemFits[e.instanceId];
              const dot = fit?.status === 'tight' ? 'bg-crimson' : fit?.status === 'loose' ? 'bg-amberpop' : 'bg-jade';
              return (
                <span
                  key={e.instanceId}
                  className="inline-flex items-center gap-1.5 bg-white/95 backdrop-blur border border-obsidian/25 px-2 py-1 text-[10px] font-mono shadow-sm"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                  <span className="truncate max-w-[125px] font-medium">{e.item.name}</span>
                  <span className="text-neutral-400">({e.selectedSize})</span>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(e.instanceId)}
                    className="ml-0.5 text-neutral-400 hover:text-crimson font-bold"
                    title="Remove from mannequin"
                  >
                    &times;
                  </button>
                </span>
              );
            })
          )}
        </div>
        <span className="hidden sm:inline-block bg-obsidian/75 text-white font-mono text-[9px] uppercase px-2 py-1">
          Drag to Orbit • Scroll/Pinch Zoom
        </span>
      </div>
    </div>
  );
}
