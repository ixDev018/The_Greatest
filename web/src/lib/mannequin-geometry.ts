import * as THREE from 'three';

export interface LoftRing {
  y: number;
  rx: number;
  rzFront: number;
  rzBack: number;
  zOff?: number;
  bust?: number;
  sternum?: number;
  glute?: number;
  pleatFreq?: number;
  pleatAmp?: number;
}

export interface GarmentUVRegion {
  /** Horizontal UV span inside the Front half of the atlas (default [0, 0.5]) */
  frontU?: [number, number];
  /** Horizontal UV span inside the Back half of the atlas (default [0.5, 1.0]) */
  backU?: [number, number];
  /** Vertical UV span [bottomV, topV] (default [0, 1]) */
  vRange?: [number, number];
}

/**
 * Computes seam-free U coordinate inside a combined Front [0..0.5] + Back [0.5..1.0] UV atlas.
 * Uses a mild angular + planar blend so chest/back prints keep natural orthographic proportions
 * while wrapping smoothly around side seams without stretching.
 */
function computeAtlasU(
  theta: number,
  isFront: boolean,
  frontU: [number, number],
  backU: [number, number]
): number {
  const twoPi = Math.PI * 2;
  // Normalize theta to [-pi/2, 3*pi/2]
  const a = (((theta + Math.PI * 0.5) % twoPi) + twoPi) % twoPi - Math.PI * 0.5;

  if (isFront) {
    // a in [-pi/2, +pi/2]: -pi/2 (-X, viewer's left) -> 0 (+Z, center) -> +pi/2 (+X, viewer's right)
    const clamped = Math.max(-Math.PI * 0.5, Math.min(Math.PI * 0.5, a));
    const angular = (clamped + Math.PI * 0.5) / Math.PI;
    const planar = (Math.sin(clamped) + 1) * 0.5;
    const t = Math.max(0, Math.min(1, 0.65 * angular + 0.35 * planar));
    return frontU[0] + t * (frontU[1] - frontU[0]);
  }

  // Back hemisphere: a in [+pi/2, +3*pi/2]: +pi/2 (+X, viewer's left from behind) -> pi (-Z, center) -> 3*pi/2 (-X, viewer's right)
  const clamped = Math.max(Math.PI * 0.5, Math.min(Math.PI * 1.5, a));
  const angular = (clamped - Math.PI * 0.5) / Math.PI;
  const planar = (-Math.sin(clamped) + 1) * 0.5;
  const t = Math.max(0, Math.min(1, 0.65 * angular + 0.35 * planar));
  return backU[0] + t * (backU[1] - backU[0]);
}

function averageSeamNormals(geo: THREE.BufferGeometry, pairs: Array<[number, number]>) {
  if (pairs.length === 0) return;
  const normAttr = geo.getAttribute('normal');
  if (!normAttr) return;
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  for (const [i1, i2] of pairs) {
    n1.fromBufferAttribute(normAttr, i1);
    n2.fromBufferAttribute(normAttr, i2);
    n1.add(n2).normalize();
    normAttr.setXYZ(i1, n1.x, n1.y, n1.z);
    normAttr.setXYZ(i2, n1.x, n1.y, n1.z);
  }
  normAttr.needsUpdate = true;
}

/**
 * Builds a smooth, anatomically asymmetric lofted mesh from horizontal cross-section rings.
 * Supports front/back curvature (bust, sternum groove, lumbar curve, glute projection),
 * vertical cloth pleats, open-front garments (blazers, coats, trenches), and clean
 * Front (cos(theta) >= 0) / Back (cos(theta) < 0) UV hemisphere splitting with zero seam stretching.
 */
export function createAnatomicalLoft(
  rings: LoftRing[],
  radialSegments = 48,
  openFrontRad = 0,
  uvRegion?: GarmentUVRegion
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const frontU: [number, number] = uvRegion?.frontU ?? [0.0, 0.5];
  const backU: [number, number] = uvRegion?.backU ?? [0.5, 1.0];
  const [vMin, vMax] = uvRegion?.vRange ?? [0.0, 1.0];

  const isClosed = openFrontRad <= 0.001;
  const minY = rings.length > 0 ? rings[0].y : 0;
  const maxY = rings.length > 0 ? rings[rings.length - 1].y : 1;
  const ySpan = Math.max(1e-4, maxY - minY);

  // Split circumference into clean Front (cos >= 0) and Back (cos < 0) arcs so UVs never stretch across seams
  interface AngularArc {
    start: number;
    end: number;
    isFront: boolean;
    segs: number;
  }

  const arcs: AngularArc[] = [];
  if (isClosed) {
    const nFront = Math.max(6, Math.round(radialSegments * 0.5));
    const nBack = Math.max(6, radialSegments - nFront);
    arcs.push({ start: -Math.PI * 0.5, end: Math.PI * 0.5, isFront: true, segs: nFront });
    arcs.push({ start: Math.PI * 0.5, end: Math.PI * 1.5, isFront: false, segs: nBack });
  } else {
    const halfOpen = openFrontRad * 0.5;
    const totalSpan = Math.PI * 2 - openFrontRad;
    if (halfOpen < Math.PI * 0.5 - 0.001) {
      const rightSpan = Math.PI * 0.5 - halfOpen;
      const backSpan = Math.PI;
      const leftSpan = Math.PI * 0.5 - halfOpen;
      const nRight = Math.max(3, Math.round((radialSegments * rightSpan) / totalSpan));
      const nBack = Math.max(6, Math.round((radialSegments * backSpan) / totalSpan));
      const nLeft = Math.max(3, radialSegments - nRight - nBack);
      arcs.push({ start: halfOpen, end: Math.PI * 0.5, isFront: true, segs: nRight });
      arcs.push({ start: Math.PI * 0.5, end: Math.PI * 1.5, isFront: false, segs: nBack });
      arcs.push({ start: Math.PI * 1.5, end: Math.PI * 2 - halfOpen, isFront: true, segs: nLeft });
    } else {
      arcs.push({ start: halfOpen, end: Math.PI * 2 - halfOpen, isFront: false, segs: Math.max(6, radialSegments) });
    }
  }

  const arcMeta: Array<{ baseVertex: number; cols: number; segs: number }> = [];

  for (const arc of arcs) {
    const baseVertex = positions.length / 3;
    const cols = arc.segs + 1;
    arcMeta.push({ baseVertex, cols, segs: arc.segs });

    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      const vNorm = rings.length > 1 ? Math.max(0, Math.min(1, (ring.y - minY) / ySpan)) : 0;
      const v = vMin + vNorm * (vMax - vMin);
      const zOff = ring.zOff ?? 0;

      for (let c = 0; c < cols; c++) {
        const frac = c / arc.segs;
        const theta = arc.start + frac * (arc.end - arc.start);
        const sinT = Math.sin(theta); // X axis (left/right)
        const cosT = Math.cos(theta); // Z axis (+front / -back)

        let x = ring.rx * sinT;
        const rz = cosT >= 0 ? ring.rzFront : ring.rzBack;
        let z = zOff + rz * cosT;

        // Subtle anatomical bust / pectoral twin-lobe contour on front upper torso
        if (ring.bust && cosT > 0.05) {
          const lobe = Math.sin(theta * 2) ** 2;
          z += ring.bust * cosT * (0.55 + 0.45 * lobe);
        }
        // Subtle center sternum valley
        if (ring.sternum && cosT > 0.7) {
          const centerFocus = Math.pow(Math.max(0, cosT), 8);
          z -= ring.sternum * centerFocus;
        }
        // Subtle glute dual-contour on rear hips
        if (ring.glute && cosT < -0.1) {
          const backCos = -cosT;
          const lobe = Math.sin(theta * 2) ** 2;
          z -= ring.glute * backCos * (0.45 + 0.55 * lobe);
        }
        // Subtle fabric drape pleats for skirts, pleated trousers, and relaxed coats
        if (ring.pleatFreq && ring.pleatAmp) {
          const wave = Math.sin(theta * ring.pleatFreq) * ring.pleatAmp;
          x += sinT * wave;
          z += cosT * wave;
        }

        const u = computeAtlasU(theta, arc.isFront, frontU, backU);
        positions.push(x, ring.y, z);
        uvs.push(u, v);
      }
    }

    for (let r = 0; r < rings.length - 1; r++) {
      for (let c = 0; c < arc.segs; c++) {
        const a = baseVertex + r * cols + c;
        const b = a + 1;
        const d = baseVertex + (r + 1) * cols + c;
        const e = d + 1;
        // Counter-clockwise outward winding: (+X) x (+Y) = +Z outward normal
        indices.push(a, b, d);
        indices.push(b, e, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld shading normals smoothly across UV hemisphere side seams
  const seamPairs: Array<[number, number]> = [];
  for (let aIdx = 0; aIdx < arcMeta.length - 1; aIdx++) {
    const cur = arcMeta[aIdx];
    const nxt = arcMeta[aIdx + 1];
    for (let r = 0; r < rings.length; r++) {
      seamPairs.push([cur.baseVertex + r * cur.cols + cur.segs, nxt.baseVertex + r * nxt.cols]);
    }
  }
  if (isClosed && arcMeta.length >= 2) {
    const first = arcMeta[0];
    const last = arcMeta[arcMeta.length - 1];
    for (let r = 0; r < rings.length; r++) {
      seamPairs.push([last.baseVertex + r * last.cols + last.segs, first.baseVertex + r * first.cols]);
    }
  }
  averageSeamNormals(geo, seamPairs);

  return geo;
}

/**
 * Sweeps a smooth variable-radius tube along a 3D CatmullRomCurve3 using a world-front-locked
 * frame so front (cos(theta) >= 0) and back (cos(theta) < 0) always map cleanly to the garment's
 * Front and Back UV texture regions without Frenet twist or seam stretching.
 */
export function createVariableTube(
  curve: THREE.CatmullRomCurve3,
  radiusAtT: (t: number, theta: number) => number,
  tubularSegments = 28,
  radialSegments = 24,
  tStart = 0,
  tEnd = 1,
  capEnds = false,
  uvRegion?: GarmentUVRegion
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const frontU: [number, number] = uvRegion?.frontU ?? [0.0, 0.5];
  const backU: [number, number] = uvRegion?.backU ?? [0.5, 1.0];
  const [vMin, vMax] = uvRegion?.vRange ?? [0.0, 1.0];

  const nFront = Math.max(4, Math.round(radialSegments * 0.5));
  const nBack = Math.max(4, radialSegments - nFront);
  const arcs = [
    { start: -Math.PI * 0.5, end: Math.PI * 0.5, isFront: true, segs: nFront },
    { start: Math.PI * 0.5, end: Math.PI * 1.5, isFront: false, segs: nBack },
  ];

  // Precompute curve points & world-front-aligned orthonormal bases (forward = +Z, right = +X)
  const worldZ = new THREE.Vector3(0, 0, 1);
  const worldY = new THREE.Vector3(0, 1, 0);
  const samplePts: THREE.Vector3[] = [];
  const sampleTs: number[] = [];
  const sampleRights: THREE.Vector3[] = [];
  const sampleForwards: THREE.Vector3[] = [];

  for (let i = 0; i <= tubularSegments; i++) {
    const frac = i / tubularSegments;
    const t = Math.max(0, Math.min(1, tStart + frac * (tEnd - tStart)));
    const pt = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();

    // Project +Z perpendicular to tangent so cos(theta) >= 0 always faces front (+Z)
    const ref = Math.abs(tangent.dot(worldZ)) < 0.94 ? worldZ : worldY;
    const forward = ref.clone().addScaledVector(tangent, -ref.dot(tangent)).normalize();
    const right = new THREE.Vector3().crossVectors(forward, tangent).normalize();

    samplePts.push(pt);
    sampleTs.push(t);
    sampleRights.push(right);
    sampleForwards.push(forward);
  }

  const rows = tubularSegments + 1;
  const arcMeta: Array<{ baseVertex: number; cols: number; segs: number }> = [];

  for (const arc of arcs) {
    const baseVertex = positions.length / 3;
    const cols = arc.segs + 1;
    arcMeta.push({ baseVertex, cols, segs: arc.segs });

    for (let i = 0; i <= tubularSegments; i++) {
      const frac = i / tubularSegments;
      const t = sampleTs[i];
      // t=tStart is top of sleeve/leg (vMax), t=tEnd is bottom hem/cuff (vMin)
      const v = vMax - frac * (vMax - vMin);
      const pt = samplePts[i];
      const right = sampleRights[i];
      const forward = sampleForwards[i];

      for (let j = 0; j <= arc.segs; j++) {
        const theta = arc.start + (j / arc.segs) * (arc.end - arc.start);
        const r = radiusAtT(t, theta);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);

        const vx = pt.x + r * (sinT * right.x + cosT * forward.x);
        const vy = pt.y + r * (sinT * right.y + cosT * forward.y);
        const vz = pt.z + r * (sinT * right.z + cosT * forward.z);

        const u = computeAtlasU(theta, arc.isFront, frontU, backU);
        positions.push(vx, vy, vz);
        uvs.push(u, v);
      }
    }

    for (let i = 0; i < tubularSegments; i++) {
      for (let j = 0; j < arc.segs; j++) {
        const a = baseVertex + i * cols + j;
        const b = a + 1;
        const d = baseVertex + (i + 1) * cols + j;
        const e = d + 1;
        // Outward winding: (d - a) x (b - a) = (+T) x (+dtheta) = +outward normal
        indices.push(a, d, b);
        indices.push(b, d, e);
      }
    }
  }

  if (capEnds) {
    const startPt = samplePts[0];
    const endPt = samplePts[tubularSegments];
    const startCenterIdx = positions.length / 3;
    positions.push(startPt.x, startPt.y, startPt.z);
    uvs.push((frontU[0] + frontU[1]) * 0.5, vMax);

    for (const meta of arcMeta) {
      for (let j = 0; j < meta.segs; j++) {
        indices.push(startCenterIdx, meta.baseVertex + j, meta.baseVertex + j + 1);
      }
    }

    const endCenterIdx = positions.length / 3;
    positions.push(endPt.x, endPt.y, endPt.z);
    uvs.push((frontU[0] + frontU[1]) * 0.5, vMin);

    for (const meta of arcMeta) {
      const lastRow = meta.baseVertex + tubularSegments * meta.cols;
      for (let j = 0; j < meta.segs; j++) {
        indices.push(endCenterIdx, lastRow + j + 1, lastRow + j);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // Weld shading normals cleanly across Front/Back tube side seams
  const seamPairs: Array<[number, number]> = [];
  const frontMeta = arcMeta[0];
  const backMeta = arcMeta[1];
  for (let i = 0; i < rows; i++) {
    seamPairs.push([frontMeta.baseVertex + i * frontMeta.cols + frontMeta.segs, backMeta.baseVertex + i * backMeta.cols]);
    seamPairs.push([backMeta.baseVertex + i * backMeta.cols + backMeta.segs, frontMeta.baseVertex + i * frontMeta.cols]);
  }
  averageSeamNormals(geo, seamPairs);

  return geo;
}

/**
 * Generates realistic sculpted studio mannequin head with natural jawline,
 * chin, cheekbones, subtle nose bridge, brow ridge, ears, and tapered skull.
 */
export function createSculptedHeadGroup(skinMat: THREE.Material): THREE.Group {
  const group = new THREE.Group();

  // Contoured anatomical head & neck loft (y = 1.545 .. 1.885)
  const headRings: LoftRing[] = [
    { y: 1.545, rx: 0.064, rzFront: 0.056, rzBack: 0.058, zOff: -0.004 }, // neck base / trapezius merge
    { y: 1.590, rx: 0.048, rzFront: 0.047, rzBack: 0.049, zOff: -0.002 }, // mid neck
    { y: 1.635, rx: 0.045, rzFront: 0.047, rzBack: 0.049, zOff: 0.002 },  // upper neck under jaw
    { y: 1.658, rx: 0.042, rzFront: 0.068, rzBack: 0.052, zOff: 0.006 },  // chin / jawline point
    { y: 1.690, rx: 0.063, rzFront: 0.082, rzBack: 0.068, zOff: 0.007 },  // lower cheeks / jaw
    { y: 1.730, rx: 0.074, rzFront: 0.088, rzBack: 0.082, zOff: 0.005 },  // cheekbones
    { y: 1.768, rx: 0.076, rzFront: 0.089, rzBack: 0.091, zOff: 0.002 },  // brow / temples
    { y: 1.812, rx: 0.074, rzFront: 0.084, rzBack: 0.092, zOff: -0.002 }, // forehead / occiput
    { y: 1.852, rx: 0.058, rzFront: 0.066, rzBack: 0.072, zOff: -0.004 }, // upper cranium
    { y: 1.878, rx: 0.030, rzFront: 0.035, rzBack: 0.038, zOff: -0.004 }, // crown
    { y: 1.888, rx: 0.003, rzFront: 0.004, rzBack: 0.004, zOff: -0.004 }, // apex
  ];

  const headMesh = new THREE.Mesh(createAnatomicalLoft(headRings, 40, 0), skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  group.add(headMesh);

  // Subtle sculptural nose bridge (soft couture mannequin profile)
  const noseGeo = new THREE.CapsuleGeometry(0.0085, 0.024, 8, 12);
  noseGeo.scale(0.85, 1.0, 1.18);
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, 1.744, 0.090);
  nose.rotation.x = -0.22;
  group.add(nose);

  // Subtle sculpted ears
  ([-1, 1] as const).forEach(side => {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 12), skinMat);
    ear.scale.set(0.42, 1.35, 0.72);
    ear.position.set(side * 0.076, 1.742, -0.004);
    ear.rotation.z = side * -0.1;
    group.add(ear);
  });

  return group;
}

/**
 * Generates a realistic sculpted hand with palm, thumb, and naturally relaxed fingers.
 */
export function createSculptedHand(
  wristPos: THREE.Vector3,
  side: -1 | 1,
  skinMat: THREE.Material
): THREE.Group {
  const hand = new THREE.Group();
  hand.position.copy(wristPos);
  // Subtle natural palm turn inward toward thigh
  hand.rotation.y = side * -0.25;
  hand.rotation.z = side * 0.06;

  // Palm
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 14), skinMat);
  palm.scale.set(0.58, 1.35, 1.15);
  palm.position.set(0, -0.036, 0.004);
  palm.castShadow = true;
  hand.add(palm);

  // Tapered relaxed fingers (smoothly grouped sculpted mannequin fingers)
  const fingers = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.011, 0.062, 14), skinMat);
  fingers.scale.set(0.55, 1, 1.55);
  fingers.position.set(side * -0.004, -0.088, 0.010);
  fingers.rotation.x = 0.14;
  fingers.rotation.z = side * -0.10;
  fingers.castShadow = true;
  hand.add(fingers);

  // Thumb
  const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.006, 0.044, 12), skinMat);
  thumb.position.set(side * -0.005, -0.052, 0.030);
  thumb.rotation.x = 0.42;
  thumb.rotation.z = side * -0.14;
  hand.add(thumb);

  return hand;
}

/**
 * Generates a realistic arched bare mannequin foot (only shown when no shoes are equipped).
 */
export function createSculptedFoot(anklePos: THREE.Vector3, side: -1 | 1, skinMat: THREE.Material): THREE.Group {
  const foot = new THREE.Group();
  foot.position.set(anklePos.x, 0.042, anklePos.z);
  foot.rotation.y = side * 0.09; // natural slight toe-out runway stance

  // Heel
  const heel = new THREE.Mesh(new THREE.SphereGeometry(0.030, 16, 14), skinMat);
  heel.scale.set(0.92, 0.85, 1.05);
  heel.position.set(0, 0.024, -0.016);
  foot.add(heel);

  // Midfoot bridge / arch
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.030, 0.105, 16), skinMat);
  bridge.rotation.x = Math.PI / 2 - 0.18;
  bridge.scale.set(1.05, 1.0, 0.72);
  bridge.position.set(0, 0.030, 0.035);
  foot.add(bridge);

  // Tapered forefoot / toe box
  const toe = new THREE.Mesh(new THREE.SphereGeometry(0.032, 16, 14), skinMat);
  toe.scale.set(1.02, 0.56, 1.48);
  toe.position.set(0, 0.018, 0.092);
  foot.add(toe);

  return foot;
}

/**
 * Procedural tileable fabric micro-weave bump maps cached in memory for PBR cloth realism
 * (wool twill, cotton jersey, rib knit, denim twill, satin sheen, pebbled leather).
 */
const textureCache: Record<string, THREE.CanvasTexture> = {};

export function getFabricBumpTexture(kind: 'wool' | 'knit' | 'denim' | 'cotton' | 'satin' | 'leather'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (textureCache[kind]) return textureCache[kind];

  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  if (kind === 'knit') {
    // Crisp vertical rib-knit channels
    for (let x = 0; x < size; x += 6) {
      ctx.fillStyle = '#a4a4a4';
      ctx.fillRect(x, 0, 3, size);
      ctx.fillStyle = '#5e5e5e';
      ctx.fillRect(x + 3, 0, 3, size);
    }
  } else if (kind === 'denim' || kind === 'wool') {
    // Fine diagonal twill weave
    ctx.strokeStyle = kind === 'denim' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = kind === 'denim' ? 2 : 1.2;
    const step = kind === 'denim' ? 5 : 4;
    for (let i = -size; i < size * 2; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
    }
  } else if (kind === 'leather') {
    // Subtle organic grain
    for (let i = 0; i < 600; i++) {
      const x = (i * 47) % size;
      const y = (i * 83) % size;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (kind === 'cotton') {
    // Subtle jersey slub weave
    for (let y = 0; y < size; y += 3) {
      ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';
      ctx.fillRect(0, y, size, 1.5);
    }
  } else {
    // Satin: ultra-smooth micro sheen
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, '#858585');
    g.addColorStop(0.5, '#7c7c7c');
    g.addColorStop(1, '#858585');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(kind === 'knit' ? 7 : 5, kind === 'knit' ? 4 : 5);
  tex.userData = { ...(tex.userData || {}), sharedCached: true };
  textureCache[kind] = tex;
  return tex;
}
