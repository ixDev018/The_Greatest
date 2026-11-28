'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Box, Maximize2, RotateCw, X } from 'lucide-react';
import type { ClothingItem } from '@/lib/types';

interface GarmentTurntable3DProps {
  model3dUrl: string;
  itemName: string;
  compact?: boolean;
  onExpand?: () => void;
}

const TEX_SLOTS = [
  'map',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'alphaMap',
  'emissiveMap',
  'aoMap',
] as const;

function disposeSceneObject(root: THREE.Object3D) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  root.traverse(obj => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of list) {
        mats.add(m);
        const rec = m as unknown as Record<string, unknown>;
        for (const slot of TEX_SLOTS) {
          const t = rec[slot];
          if (t instanceof THREE.Texture) texs.add(t);
        }
      }
    }
  });
  texs.forEach(t => t.dispose());
  geos.forEach(g => g.dispose());
  mats.forEach(m => m.dispose());
}

/**
 * Lightweight 1:1 .GLB 3D Closet Turntable viewer for inspecting reconstructed
 * or uploaded garments (disposes all WebGL resources cleanly on unmount).
 */
export default function GarmentTurntable3D({
  model3dUrl,
  itemName,
  compact = false,
  onExpand,
}: GarmentTurntable3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [triCount, setTriCount] = useState<number | null>(null);

  useEffect(() => {
    if (controlsRef.current) controlsRef.current.autoRotate = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || !model3dUrl) return;

    let disposed = false;
    setStatus('loading');
    setTriCount(null);

    const width = container.clientWidth || (compact ? 220 : 520);
    const height = container.clientHeight || (compact ? 176 : 420);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F3F2ED');

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.05, 50);
    camera.position.set(0.65, 0.55, 2.35);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight('#FFFFFF', '#D6D2C8', 0.9);
    scene.add(hemi);

    const key = new THREE.DirectionalLight('#FFFBF4', 1.65);
    key.position.set(2.2, 3.6, 2.8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    scene.add(key);

    const fill = new THREE.DirectionalLight('#EBF2FF', 0.7);
    fill.position.set(-2.4, 2.0, 2.0);
    scene.add(fill);

    const rim = new THREE.DirectionalLight('#FFE4D8', 0.85);
    rim.position.set(-1.2, 2.5, -2.8);
    scene.add(rim);

    // Subtle studio turntable plinth
    const plinthGeo = new THREE.CylinderGeometry(0.68, 0.72, 0.04, 48);
    const plinthMat = new THREE.MeshStandardMaterial({ color: '#E4E1D9', roughness: 0.62, metalness: 0.05 });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.58;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ringGeo = new THREE.RingGeometry(0.69, 0.71, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#18181B', side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.559;
    scene.add(ring);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.1;
    controls.maxDistance = 4.5;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 2.0;
    controlsRef.current = controls;

    const loader = new GLTFLoader();
    loader.load(
      model3dUrl,
      gltf => {
        if (disposed) {
          disposeSceneObject(gltf.scene);
          return;
        }
        const root = gltf.scene;
        let triangles = 0;
        root.traverse(obj => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            const g = obj.geometry;
            if (g) {
              triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
            }
          }
        });

        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
        const scale = 1.12 / maxDim;
        root.scale.setScalar(scale);
        root.position.set(-center.x * scale, -0.555 - box.min.y * scale, -center.z * scale);
        modelGroup.add(root);

        // Center camera target vertically on normalized mesh
        const normHeight = size.y * scale;
        controls.target.set(0, -0.555 + normHeight * 0.5, 0);
        controls.update();

        setTriCount(Math.round(triangles));
        setStatus('ready');
      },
      undefined,
      () => {
        if (!disposed) setStatus('error');
      }
    );

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const syncSize = () => {
      if (!container) return;
      const w = container.clientWidth || width;
      const h = container.clientHeight || height;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      disposeSceneObject(modelGroup);
      plinthGeo.dispose();
      plinthMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      controls.dispose();
      controlsRef.current = null;
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model3dUrl, compact]);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#F3F2ED] select-none ${
        compact ? 'h-44' : 'h-[380px] sm:h-[440px]'
      }`}
    >
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      <div className="absolute top-2 left-2 z-10 flex items-center gap-1 pointer-events-none">
        <span className="inline-flex items-center gap-1 bg-obsidian/90 text-white px-2 py-0.5 font-mono text-[9px] uppercase">
          <Box className="w-2.5 h-2.5 text-vermilion" /> 1:1 .GLB
        </span>
        {triCount !== null && (
          <span className="bg-white/90 border border-obsidian/20 px-1.5 py-0.5 font-mono text-[9px] text-obsidian">
            {triCount.toLocaleString()} tris
          </span>
        )}
      </div>

      <div className="absolute top-2 right-2 z-10 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setAutoRotate(r => !r)}
          title="Toggle 360° turntable spin"
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[9px] uppercase border transition-colors ${
            autoRotate ? 'bg-obsidian text-white border-obsidian' : 'bg-white/90 text-obsidian border-obsidian/25'
          }`}
        >
          <RotateCw className="w-2.5 h-2.5" /> {autoRotate ? '360°' : 'Paused'}
        </button>
        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            title={`Expand 3D Turntable for ${itemName}`}
            className="p-1 bg-white/90 hover:bg-obsidian hover:text-white border border-obsidian/25 text-obsidian transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        )}
      </div>

      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F3F2ED]/80 font-mono text-[10px] uppercase text-neutral-600 pointer-events-none">
          Loading 1:1 .GLB Turntable...
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#F3F2ED]/95 p-3 text-center font-mono text-[10px] text-crimson">
          Could not load .GLB asset — 2D photo &amp; UV mannequin remain active.
        </div>
      )}
    </div>
  );
}

interface GarmentTurntableModalProps {
  item: ClothingItem | null;
  onClose: () => void;
}

export function GarmentTurntableModal({ item, onClose }: GarmentTurntableModalProps) {
  if (!item || !item.model3dUrl) return null;
  const isRigid = item.category === 'shoes' || item.category === 'accessories';

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border-2 border-obsidian w-full max-w-2xl overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-obsidian">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-vermilion font-bold">
              3D CLOSET TURNTABLE • 1:1 .GLB INSPECTOR
            </div>
            <h3 className="font-editorial text-2xl font-bold">{item.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-alabaster text-obsidian transition-colors"
            aria-label="Close 3D Turntable"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <GarmentTurntable3D model3dUrl={item.model3dUrl} itemName={item.name} />

        <div className="px-5 py-3 bg-chalk border-t border-hairline flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
          <span className="text-neutral-600">
            {isRigid
              ? 'Rigid item: renders this 1:1 .GLB directly on the 3D Mannequin.'
              : 'Apparel item: 1:1 .GLB turntable inspection here; UV-mapped parametric mesh on Mannequin prevents fit/layer clipping.'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 bg-obsidian text-white hover:bg-vermilion uppercase text-[10px] font-bold"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
