import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import {
  buildClientGarmentTextures,
  buildTshirtPatternTexture,
  isRealGarmentImage,
} from './garment-textures';
import type { Reconstruct3DResponse } from './types';

function loadImageEl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = err => reject(err);
    img.src = src;
  });
}

function loadTexFromUrl(url: string, flipY: boolean): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      tex => {
        tex.flipY = flipY;
        tex.colorSpace = THREE.SRGBColorSpace;
        resolve(tex);
      },
      undefined,
      err => reject(err)
    );
  });
}

function loadGlbScene(url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(url, gltf => resolve(gltf.scene), undefined, err => reject(err));
  });
}

function chamferDistance(mask: Uint8Array, w: number, h: number): Float32Array {
  const inf = w + h;
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? inf : 0;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (d[idx] <= 0) continue;
      const v = Math.min(
        d[idx - w] + 1,
        d[idx - 1] + 1,
        d[idx - w - 1] + 1.414,
        d[idx - w + 1] + 1.414
      );
      if (v < d[idx]) d[idx] = v;
    }
  }
  for (let y = h - 2; y > 0; y--) {
    for (let x = w - 2; x > 0; x--) {
      const idx = y * w + x;
      if (d[idx] <= 0) continue;
      const v = Math.min(
        d[idx + w] + 1,
        d[idx + 1] + 1,
        d[idx + w + 1] + 1.414,
        d[idx + w - 1] + 1.414
      );
      if (v < d[idx]) d[idx] = v;
    }
  }
  return d;
}

function cleanBinaryMask(mask: Uint8Array, w: number, h: number): Uint8Array {
  let count = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) count++;
  if (count < 24) return mask;

  const majorityPass = (src: Uint8Array): Uint8Array => {
    const out = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        let s = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) s += src[(y + dy) * w + (x + dx)];
        }
        out[y * w + x] = s >= 5 ? 1 : 0;
      }
    }
    return out;
  };

  const cleaned = majorityPass(majorityPass(mask));
  // Keep only the largest 4-connected foreground component
  const visited = new Uint8Array(w * h);
  let bestComp: number[] = [];
  const stack: number[] = [];

  for (let i = 0; i < w * h; i++) {
    if (!cleaned[i] || visited[i]) continue;
    stack.length = 0;
    stack.push(i);
    visited[i] = 1;
    const comp: number[] = [];
    while (stack.length > 0) {
      const p = stack.pop()!;
      comp.push(p);
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0 && cleaned[p - 1] && !visited[p - 1]) { visited[p - 1] = 1; stack.push(p - 1); }
      if (x + 1 < w && cleaned[p + 1] && !visited[p + 1]) { visited[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && cleaned[p - w] && !visited[p - w]) { visited[p - w] = 1; stack.push(p - w); }
      if (y + 1 < h && cleaned[p + w] && !visited[p + w]) { visited[p + w] = 1; stack.push(p + w); }
    }
    if (comp.length > bestComp.length) bestComp = comp;
  }

  if (bestComp.length < 24) return mask;
  const out = new Uint8Array(w * h);
  for (const p of bestComp) out[p] = 1;
  return out;
}

function buildWatertightSilhouetteMesh(
  frontImg: HTMLImageElement,
  backImg: HTMLImageElement | null,
  category: string
): { mesh: THREE.Mesh; triCount: number; texture: THREE.CanvasTexture } {
  const sw = Math.min(512, Math.max(1, frontImg.width));
  const sh = Math.min(512, Math.max(1, frontImg.height));
  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const tctx = tmp.getContext('2d')!;
  tctx.drawImage(frontImg, 0, 0, sw, sh);
  const srcD = tctx.getImageData(0, 0, sw, sh).data;

  let minX = sw, minY = sh, maxX = -1, maxY = -1;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (srcD[(y * sw + x) * 4 + 3] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX - minX < 8 || maxY - minY < 8) {
    minX = 0; minY = 0; maxX = sw - 1; maxY = sh - 1;
  }
  const cw = maxX - minX + 1;
  const ch = maxY - minY + 1;

  const maxGrid = 78;
  const gw = cw >= ch ? maxGrid : Math.max(22, Math.round((maxGrid * cw) / ch));
  const gh = ch >= cw ? maxGrid : Math.max(22, Math.round((maxGrid * ch) / cw));

  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = gw;
  gridCanvas.height = gh;
  const gctx = gridCanvas.getContext('2d')!;
  gctx.drawImage(tmp, minX, minY, cw, ch, 3, 3, gw - 6, gh - 6);
  const gd = gctx.getImageData(0, 0, gw, gh).data;

  const rawMask = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) rawMask[i] = gd[i * 4 + 3] > 96 ? 1 : 0;
  const mask = cleanBinaryMask(rawMask, gw, gh);

  let fgCnt = 0;
  let lumSum = 0;
  for (let i = 0; i < gw * gh; i++) {
    if (mask[i]) {
      fgCnt++;
      lumSum += (0.299 * gd[i * 4] + 0.587 * gd[i * 4 + 1] + 0.114 * gd[i * 4 + 2]) / 255;
    }
  }
  if (fgCnt < 24) {
    for (let y = 3; y < gh - 3; y++) for (let x = 3; x < gw - 3; x++) mask[y * gw + x] = 1;
    fgCnt = (gw - 6) * (gh - 6);
  }
  const meanLum = lumSum / Math.max(1, fgCnt);

  const dist = chamferDistance(mask, gw, gh);
  let maxD = 1;
  for (let i = 0; i < dist.length; i++) if (dist[i] > maxD) maxD = dist[i];

  const smoothD = new Float32Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      const idx = y * gw + x;
      if (!mask[idx]) continue;
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) s += dist[(y + dy) * gw + (x + dx)];
      }
      smoothD[idx] = s / (9 * maxD);
    }
  }

  const depthScale = category === 'shoes' || category === 'accessories' ? 0.22 : category === 'outerwear' ? 0.13 : 0.105;
  const zGrid = new Float32Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    if (!mask[i]) continue;
    const lum = (0.299 * gd[i * 4] + 0.587 * gd[i * 4 + 1] + 0.114 * gd[i * 4 + 2]) / 255;
    zGrid[i] = Math.max(0, depthScale * Math.sqrt(Math.max(0, smoothD[i])) + (lum - meanLum) * 0.010 * smoothD[i]);
  }

  const activeQuads: Array<[number, number]> = [];
  const used = new Uint8Array(gw * gh);
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const i00 = y * gw + x;
      if (mask[i00] && mask[i00 + 1] && mask[i00 + gw] && mask[i00 + gw + 1]) {
        activeQuads.push([x, y]);
        used[i00] = 1;
        used[i00 + 1] = 1;
        used[i00 + gw] = 1;
        used[i00 + gw + 1] = 1;
      }
    }
  }

  const gridToV = new Int32Array(gw * gh).fill(-1);
  const usedCoords: Array<[number, number]> = [];
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (used[y * gw + x]) {
        gridToV[y * gw + x] = usedCoords.length;
        usedCoords.push([x, y]);
      }
    }
  }

  const nShell = usedCoords.length;
  const spanX = cw >= ch ? 1 : cw / ch;
  const spanY = ch >= cw ? 1 : ch / cw;
  const pxArr = new Float32Array(nShell);
  const pyArr = new Float32Array(nShell);
  const pzArr = new Float32Array(nShell);

  for (let i = 0; i < nShell; i++) {
    const [x, y] = usedCoords[i];
    pxArr[i] = (x / Math.max(1, gw - 1) - 0.5) * spanX;
    pyArr[i] = (0.5 - y / Math.max(1, gh - 1)) * spanY;
    pzArr[i] = zGrid[y * gw + x];
  }

  const indices: number[] = [];
  const edgeCounts = new Map<string, number>();
  const frontEdges: Array<[number, number]> = [];
  const adj: Array<Set<number>> = Array.from({ length: nShell }, () => new Set<number>());

  const trackTri = (a: number, b: number, c: number) => {
    indices.push(a, b, c);
    adj[a].add(b); adj[a].add(c);
    adj[b].add(a); adj[b].add(c);
    adj[c].add(a); adj[c].add(b);
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      edgeCounts.set(k, (edgeCounts.get(k) || 0) + 1);
      frontEdges.push([u, v]);
    }
  };

  for (const [x, y] of activeQuads) {
    const v00 = gridToV[y * gw + x];
    const v10 = gridToV[y * gw + x + 1];
    const v01 = gridToV[(y + 1) * gw + x];
    const v11 = gridToV[(y + 1) * gw + x + 1];
    trackTri(v00, v01, v10);
    trackTri(v10, v01, v11);
    indices.push(v00 + nShell, v10 + nShell, v01 + nShell);
    indices.push(v10 + nShell, v11 + nShell, v01 + nShell);
  }

  // Volume-preserving 10-pass Taubin smoothing on silhouette boundary + 2-ring interior relaxation
  const bndAdj = new Map<number, number[]>();
  const isBnd = new Uint8Array(nShell);
  for (const [u, v] of frontEdges) {
    const k = u < v ? `${u}_${v}` : `${v}_${u}`;
    if (edgeCounts.get(k) === 1) {
      isBnd[u] = 1;
      isBnd[v] = 1;
      if (!bndAdj.has(u)) bndAdj.set(u, []);
      if (!bndAdj.has(v)) bndAdj.set(v, []);
      bndAdj.get(u)!.push(v);
      bndAdj.get(v)!.push(u);
    }
  }

  const bndEntries = [...bndAdj.entries()].filter(([, nbrs]) => nbrs.length >= 2);
  let sx = new Float32Array(pxArr);
  let sy = new Float32Array(pyArr);
  for (let it = 0; it < 10; it++) {
    for (const factor of [0.5, -0.52]) {
      const nx = new Float32Array(sx);
      const ny = new Float32Array(sy);
      for (const [v, nbrs] of bndEntries) {
        let ax = 0, ay = 0;
        for (const n of nbrs) { ax += sx[n]; ay += sy[n]; }
        ax /= nbrs.length;
        ay /= nbrs.length;
        nx[v] = sx[v] + factor * (ax - sx[v]);
        ny[v] = sy[v] + factor * (ay - sy[v]);
      }
      sx = nx;
      sy = ny;
    }
  }

  const ring1 = new Set<number>();
  for (const [v] of bndAdj) for (const n of adj[v]) if (!isBnd[n]) ring1.add(n);
  const ring2 = new Set<number>();
  for (const v of ring1) for (const n of adj[v]) if (!isBnd[n] && !ring1.has(n)) ring2.add(n);
  const nearInterior = [...ring1, ...ring2];
  for (let it = 0; it < 4; it++) {
    const nx = new Float32Array(sx);
    const ny = new Float32Array(sy);
    for (const v of nearInterior) {
      const nbrs = adj[v];
      if (nbrs.size === 0) continue;
      let ax = 0, ay = 0;
      for (const n of nbrs) { ax += sx[n]; ay += sy[n]; }
      ax /= nbrs.size;
      ay /= nbrs.size;
      nx[v] = sx[v] + 0.35 * (ax - sx[v]);
      ny[v] = sy[v] + 0.35 * (ay - sy[v]);
    }
    sx = nx;
    sy = ny;
  }

  const positions = new Float32Array(nShell * 2 * 3);
  const uvs = new Float32Array(nShell * 2 * 2);
  const panelPx = 512;
  const padUv = 6 / panelPx;

  for (let i = 0; i < nShell; i++) {
    const px = sx[i];
    const py = sy[i];
    const pz = isBnd[i] ? 0 : pzArr[i];

    const gxF = (px / Math.max(1e-5, spanX) + 0.5) * Math.max(1, gw - 1);
    const gyF = (0.5 - py / Math.max(1e-5, spanY)) * Math.max(1, gh - 1);
    const uNorm = Math.max(0, Math.min(1, (gxF - 3) / Math.max(1, gw - 7)));
    const vNorm = Math.max(0, Math.min(1, (gyF - 3) / Math.max(1, gh - 7)));
    const uF = (padUv + uNorm * (1 - 2 * padUv)) * 0.5;
    const uB = 0.5 + (padUv + (1 - uNorm) * (1 - 2 * padUv)) * 0.5;
    const vUv = 1 - (padUv + vNorm * (1 - 2 * padUv));

    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    uvs[i * 2] = uF;
    uvs[i * 2 + 1] = vUv;

    const bi = i + nShell;
    positions[bi * 3] = px;
    positions[bi * 3 + 1] = py;
    positions[bi * 3 + 2] = -pz;
    uvs[bi * 2] = uB;
    uvs[bi * 2 + 1] = vUv;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld shading normals smoothly across the z=0 perimeter seam
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
  const nA = new THREE.Vector3();
  const nB = new THREE.Vector3();
  for (let i = 0; i < nShell; i++) {
    if (!isBnd[i]) continue;
    nA.fromBufferAttribute(normAttr, i);
    nB.fromBufferAttribute(normAttr, i + nShell);
    nA.add(nB).normalize();
    normAttr.setXYZ(i, nA.x, nA.y, nA.z);
    normAttr.setXYZ(i + nShell, nA.x, nA.y, nA.z);
  }
  normAttr.needsUpdate = true;

  const atlas = document.createElement('canvas');
  atlas.width = panelPx * 2;
  atlas.height = panelPx;
  const actx = atlas.getContext('2d')!;

  let sr = 0, sg = 0, sb = 0, cnt = 0;
  for (let i = 0; i < sw * sh; i += 4) {
    if (srcD[i * 4 + 3] > 160) { sr += srcD[i * 4]; sg += srcD[i * 4 + 1]; sb += srcD[i * 4 + 2]; cnt++; }
  }
  actx.fillStyle = cnt > 0 ? `rgb(${Math.round(sr / cnt)},${Math.round(sg / cnt)},${Math.round(sb / cnt)})` : '#26262a';
  actx.fillRect(0, 0, atlas.width, atlas.height);
  actx.drawImage(tmp, minX, minY, cw, ch, 6, 6, panelPx - 12, panelPx - 12);

  if (backImg) {
    actx.drawImage(backImg, 0, 0, backImg.width, backImg.height, panelPx + 6, 6, panelPx - 12, panelPx - 12);
  } else {
    actx.save();
    actx.translate(panelPx * 2 - 6, 6);
    actx.scale(-1, 1);
    actx.drawImage(tmp, minX, minY, cw, ch, 0, 0, panelPx - 12, panelPx - 12);
    actx.restore();
  }

  const texture = new THREE.CanvasTexture(atlas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.84,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, triCount: Math.floor(indices.length / 3), texture };
}

/**
 * Generates a real binary .glb file locally in the browser using Three.js GLTFExporter
 * (sculpted `/models/tshirt.glb` + sewing-pattern texture for tees; volumetric 2.5D
 * silhouette-inflated mesh for all other garments/shoes/bags/hats) and uploads it to `/api/models`.
 */
export async function generateAndUploadLocalGlb(params: {
  frontImage: string;
  backImage?: string | null;
  category?: string;
  garmentType?: string;
  itemId?: string;
}): Promise<Reconstruct3DResponse> {
  const gtype = (params.garmentType || '').trim().toLowerCase();
  const cat = (params.category || 'tops').trim().toLowerCase();
  const isTee = gtype === 'tee' || gtype === 't-shirt' || gtype === 'tshirt' || (cat === 'tops' && !['hoodie', 'knit', 'shirt'].includes(gtype));
  const exporter = new GLTFExporter();
  const exportScene = new THREE.Scene();
  const disposables: Array<{ dispose: () => void }> = [];
  let triCount = 0;
  let engine = '';

  try {
    if (isTee) {
      const [tplScene, prep] = await Promise.all([
        loadGlbScene('/models/tshirt.glb'),
        buildClientGarmentTextures(params.frontImage, params.backImage, 1024),
      ]);
      const patternUrl = await buildTshirtPatternTexture(prep.textureAtlasUrl, prep.fabricSwatchUrl);
      const patternTex = await loadTexFromUrl(patternUrl, false);
      disposables.push(patternTex);

      tplScene.traverse(obj => {
        if (obj instanceof THREE.Mesh) {
          const g = obj.geometry;
          if (g) {
            triCount += g.index ? Math.floor(g.index.count / 3) : Math.floor((g.attributes.position?.count || 0) / 3);
            disposables.push(g);
          }
          const origMat = (Array.isArray(obj.material) ? obj.material[0] : obj.material) as THREE.MeshStandardMaterial | undefined;
          const nextMat = new THREE.MeshStandardMaterial({
            map: patternTex,
            color: new THREE.Color('#FFFFFF'),
            normalMap: origMat?.normalMap || null,
            normalScale: new THREE.Vector2(0.65, 0.65),
            aoMap: origMat?.aoMap || null,
            aoMapIntensity: 0.65,
            roughness: 0.88,
            metalness: 0.0,
            side: THREE.DoubleSide,
          });
          if (origMat) {
            if (origMat.normalMap) disposables.push(origMat.normalMap);
            if (origMat.aoMap) disposables.push(origMat.aoMap);
            origMat.dispose();
          }
          obj.material = nextMat;
          disposables.push(nextMat);
        }
      });

      exportScene.add(tplScene);
      engine = 'Client CPU Sculpted 3D T-Shirt Baker (Three.js GLTFExporter)';
    } else {
      const frontImg = await loadImageEl(params.frontImage);
      const backImg =
        params.backImage && isRealGarmentImage(params.backImage)
          ? await loadImageEl(params.backImage).catch(() => null)
          : null;
      const built = buildWatertightSilhouetteMesh(frontImg, backImg, params.category || 'tops');
      triCount = built.triCount;
      disposables.push(built.mesh.geometry, built.mesh.material as THREE.Material, built.texture);
      exportScene.add(built.mesh);
      engine = 'Client CPU Volumetric Silhouette-Inflated 3D Builder (GLTFExporter)';
    }

    const glbBuffer = (await exporter.parseAsync(exportScene, { binary: true })) as ArrayBuffer;
    const blob = new Blob([glbBuffer], { type: 'model/gltf-binary' });
    const form = new FormData();
    form.append('file', blob, `${(params.itemId || params.garmentType || 'garment').replace(/[^a-zA-Z0-9_-]/g, '')}.glb`);
    form.append('itemId', params.itemId || params.garmentType || 'garment');

    const uploadRes = await fetch('/api/models', { method: 'POST', body: form });
    if (!uploadRes.ok) {
      throw new Error('Could not persist generated .glb');
    }
    const saved = await uploadRes.json();

    return {
      available: true,
      status: 'ok',
      engine,
      model3dUrl: saved.model3dUrl,
      triangleCount: triCount,
      textureSize: 1024,
      builderVersion: 3,
      message: `Generated 1:1 3D .GLB (${triCount.toLocaleString()} tris, ${Math.round(glbBuffer.byteLength / 1024)} KB) via ${engine}.`,
    };
  } finally {
    disposables.forEach(d => {
      try {
        d.dispose();
      } catch {
        // ignore double-dispose
      }
    });
  }
}

/**
 * Tries FastAPI `/api/ai/reconstruct-3d` first (GPU TripoSR/Hunyuan3D-2 or Python CPU builder),
 * and seamlessly falls back to browser Three.js GLTFExporter so 1:1 .GLB creation ALWAYS succeeds
 * with zero GPU or server restart required.
 */
export async function reconstructGarment3dAuto(params: {
  frontImage: string;
  backImage?: string | null;
  sideImage?: string | null;
  category?: string;
  garmentType?: string;
  itemId?: string;
}): Promise<Reconstruct3DResponse> {
  try {
    const res = await fetch('/api/ai/reconstruct-3d', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        frontImage: params.frontImage,
        backImage: params.backImage || undefined,
        sideImage: params.sideImage || undefined,
        category: params.category || 'tops',
        garmentType: params.garmentType || '',
        itemId: params.itemId || 'garment',
        maxTriangles: 15000,
        maxTextureSize: 1024,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as Reconstruct3DResponse;
      if (data.available && data.model3dUrl && Number(data.builderVersion || 0) >= 3) {
        return data;
      }
    }
  } catch {
    // Fall through to browser CPU GLB builder
  }

  return generateAndUploadLocalGlb(params);
}
