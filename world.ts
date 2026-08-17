import * as THREE from 'three';
import {
  Network,
  RLink,
  RNode,
  LANE_W,
  signalState,
  LightState,
} from './network';

// ---------------------------------------------------------------------------
// small deterministic RNG
// ---------------------------------------------------------------------------
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// geometry builder
// ---------------------------------------------------------------------------
class MeshBuilder {
  pos: number[] = [];
  norm: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  useColor: boolean;
  constructor(useColor = false) { this.useColor = useColor; }

  quad(
    p: number[][], n: number[], uv: number[][], c?: [number, number, number],
  ) {
    const base = this.pos.length / 3;
    for (let i = 0; i < 4; i++) {
      this.pos.push(p[i][0], p[i][1], p[i][2]);
      this.norm.push(n[0], n[1], n[2]);
      this.uv.push(uv[i][0], uv[i][1]);
      if (this.useColor) this.col.push(c![0], c![1], c![2]);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** flat quad on the XZ plane given 4 corners in CCW order seen from above */
  flat(pts: number[][], y: number, uvScale = 0.125, c?: [number, number, number]) {
    this.quad(
      pts.map((q) => [q[0], y, q[1]]),
      [0, 1, 0],
      pts.map((q) => [q[0] * uvScale, q[1] * uvScale]),
      c,
    );
  }

  /** axis aligned strip (rectangle) defined by centre line + width */
  strip(x1: number, z1: number, x2: number, z2: number, w: number, y: number, uvScale = 0.125, c?: [number, number, number]) {
    const dx = x2 - x1, dz = z2 - z1;
    const l = Math.hypot(dx, dz) || 1;
    const rx = (-dz / l) * w * 0.5, rz = (dx / l) * w * 0.5;
    this.flat([
      [x1 - rx, z1 - rz], [x2 - rx, z2 - rz], [x2 + rx, z2 + rz], [x1 + rx, z1 + rz],
    ], y, uvScale, c);
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, uvScale = 0.25, c?: [number, number, number]) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const X = [cx - hx, cx + hx], Y = [cy - hy, cy + hy], Z = [cz - hz, cz + hz];
    const uw = sx * uvScale, ud = sz * uvScale, uh = sy * uvScale;
    // top
    this.quad([[X[0], Y[1], Z[1]], [X[1], Y[1], Z[1]], [X[1], Y[1], Z[0]], [X[0], Y[1], Z[0]]], [0, 1, 0], [[0, 0], [uw, 0], [uw, ud], [0, ud]], c);
    // +z
    this.quad([[X[0], Y[0], Z[1]], [X[1], Y[0], Z[1]], [X[1], Y[1], Z[1]], [X[0], Y[1], Z[1]]], [0, 0, 1], [[0, 0], [uw, 0], [uw, uh], [0, uh]], c);
    // -z
    this.quad([[X[1], Y[0], Z[0]], [X[0], Y[0], Z[0]], [X[0], Y[1], Z[0]], [X[1], Y[1], Z[0]]], [0, 0, -1], [[0, 0], [uw, 0], [uw, uh], [0, uh]], c);
    // +x
    this.quad([[X[1], Y[0], Z[1]], [X[1], Y[0], Z[0]], [X[1], Y[1], Z[0]], [X[1], Y[1], Z[1]]], [1, 0, 0], [[0, 0], [ud, 0], [ud, uh], [0, uh]], c);
    // -x
    this.quad([[X[0], Y[0], Z[0]], [X[0], Y[0], Z[1]], [X[0], Y[1], Z[1]], [X[0], Y[1], Z[0]]], [-1, 0, 0], [[0, 0], [ud, 0], [ud, uh], [0, uh]], c);
  }

  toGeometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.useColor) g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------
// canvas textures
// ---------------------------------------------------------------------------
function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat = 1) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d')!;
  draw(ctx);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}

function asphaltTexture() {
  return canvasTex(256, 256, (c) => {
    // Base asphalt
    const grad = c.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#3a3c42');
    grad.addColorStop(1, '#32343a');
    c.fillStyle = grad;
    c.fillRect(0, 0, 256, 256);
    // Aggregate texture
    for (let i = 0; i < 8000; i++) {
      const v = 25 + Math.random() * 50;
      const a = 0.25 + Math.random() * 0.35;
      c.fillStyle = `rgba(${v},${v},${v + 3},${a})`;
      const s = 0.8 + Math.random() * 2.2;
      c.fillRect(Math.random() * 256, Math.random() * 256, s, s);
    }
    // Subtle wear patterns
    for (let i = 0; i < 12; i++) {
      c.strokeStyle = `rgba(60,55,50,${0.08 + Math.random() * 0.12})`;
      c.lineWidth = 1 + Math.random() * 2;
      c.beginPath();
      c.moveTo(Math.random() * 256, Math.random() * 256);
      for (let j = 0; j < 5; j++) {
        c.lineTo(Math.random() * 256, Math.random() * 256);
      }
      c.stroke();
    }
  });
}

function grassTexture() {
  return canvasTex(256, 256, (c) => {
    // Base grass with variation
    for (let y = 0; y < 256; y += 4) {
      for (let x = 0; x < 256; x += 4) {
        const g = 85 + Math.random() * 45;
        const b = 50 + Math.random() * 30;
        c.fillStyle = `rgb(${g * 0.65},${g},${b * 0.55})`;
        c.fillRect(x, y, 4, 4);
      }
    }
    // Grass blades
    for (let i = 0; i < 4000; i++) {
      const g = 70 + Math.random() * 55;
      c.fillStyle = `rgba(${g * 0.7},${g},${g * 0.5},${0.6 + Math.random() * 0.4})`;
      const w = 1.5 + Math.random() * 2;
      const h = 3 + Math.random() * 4;
      c.fillRect(Math.random() * 256, Math.random() * 256, w, h);
    }
    // Dirt patches
    for (let i = 0; i < 80; i++) {
      c.fillStyle = `rgba(95,85,60,${0.15 + Math.random() * 0.2})`;
      const r = 3 + Math.random() * 8;
      c.beginPath();
      c.arc(Math.random() * 256, Math.random() * 256, r, 0, Math.PI * 2);
      c.fill();
    }
  });
}

function facadeTexture() {
  return canvasTex(256, 256, (c) => {
    c.fillStyle = '#9a958c';
    c.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const shade = 40 + Math.random() * 55;
        c.fillStyle = `rgb(${shade + 25},${shade + 30},${shade + 38})`;
        c.fillRect(x * 64 + 14, y * 64 + 16, 36, 30);
        c.fillStyle = 'rgba(255,255,255,0.16)';
        c.fillRect(x * 64 + 14, y * 64 + 16, 36, 8);
      }
    }
    c.strokeStyle = 'rgba(0,0,0,0.14)';
    c.lineWidth = 2;
    for (let y = 0; y <= 4; y++) { c.beginPath(); c.moveTo(0, y * 64); c.lineTo(256, y * 64); c.stroke(); }
  });
}

function skyTexture(dusk: boolean) {
  return canvasTex(8, 128, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 128);
    if (dusk) {
      g.addColorStop(0, '#152036'); g.addColorStop(0.45, '#3a4a6b');
      g.addColorStop(0.72, '#9b6d59'); g.addColorStop(1, '#d99a63');
    } else {
      g.addColorStop(0, '#3f74c4'); g.addColorStop(0.45, '#84b0e6');
      g.addColorStop(0.8, '#cfe0ee'); g.addColorStop(1, '#e8eef2');
    }
    c.fillStyle = g; c.fillRect(0, 0, 8, 128);
  });
}

function signTexture(kind: string, label = '') {
  return canvasTex(128, 128, (c) => {
    c.clearRect(0, 0, 128, 128);
    if (kind === 'stop') {
      c.fillStyle = '#b81d1d';
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI / 4) * i + Math.PI / 8;
        const x = 64 + Math.cos(a) * 60, y = 64 + Math.sin(a) * 60;
        i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.closePath(); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 5; c.stroke();
      c.fillStyle = '#fff'; c.font = 'bold 40px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('STOP', 64, 66);
    } else if (kind === 'speed') {
      c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill();
      c.strokeStyle = '#c31f1f'; c.lineWidth = 13; c.beginPath(); c.arc(64, 64, 52, 0, 7); c.stroke();
      c.fillStyle = '#1b1b1b'; c.font = 'bold 54px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, 64, 68);
    } else if (kind === 'yield') {
      c.fillStyle = '#fff';
      c.beginPath(); c.moveTo(64, 118); c.lineTo(6, 16); c.lineTo(122, 16); c.closePath(); c.fill();
      c.strokeStyle = '#c31f1f'; c.lineWidth = 12; c.stroke();
      c.fillStyle = '#222'; c.font = 'bold 26px Helvetica, Arial'; c.textAlign = 'center';
      c.fillText('YIELD', 64, 62);
    } else if (kind === 'ped') {
      c.fillStyle = '#1c53a8'; c.fillRect(8, 8, 112, 112);
      c.fillStyle = '#fff'; c.fillRect(14, 14, 100, 100);
      c.fillStyle = '#1c53a8';
      c.beginPath(); c.arc(64, 36, 9, 0, 7); c.fill();
      c.fillRect(58, 46, 12, 30);
      c.fillRect(44, 50, 40, 7);
      c.fillRect(52, 74, 8, 28); c.fillRect(68, 74, 8, 28);
    } else if (kind === 'parking') {
      c.fillStyle = '#1c53a8'; c.fillRect(6, 6, 116, 116);
      c.fillStyle = '#fff'; c.font = 'bold 92px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('P', 64, 68);
    } else if (kind === 'round') {
      c.fillStyle = '#1c53a8'; c.beginPath(); c.arc(64, 64, 60, 0, 7); c.fill();
      c.strokeStyle = '#fff'; c.lineWidth = 9;
      c.beginPath(); c.arc(64, 64, 32, 0.5, 5.6); c.stroke();
      c.beginPath(); c.moveTo(84, 34); c.lineTo(96, 56); c.lineTo(70, 54); c.closePath(); c.fillStyle = '#fff'; c.fill();
    }
  });
}

export interface ParkingBay {
  x: number; z: number; heading: number; id: number;
}

export interface WorldRefs {
  group: THREE.Group;
  bays: ParkingBay[];
  updateSignals: (time: number) => void;
  setDusk: (dusk: boolean) => void;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Mesh;
}

interface LampRef { node: RNode; axis: 'ns' | 'ew' | 'diag'; mats: THREE.MeshBasicMaterial[]; }

const M_WHITE: [number, number, number] = [0.92, 0.92, 0.9];
const M_YELLOW: [number, number, number] = [0.92, 0.78, 0.25];

export function buildWorld(scene: THREE.Scene, net: Network): WorldRefs {
  const group = new THREE.Group();
  scene.add(group);
  const rnd = mulberry(20260419);

  // pad radii from link widths -------------------------------------------
  for (const n of net.nodeList) {
    if (n.kind === 'roundabout') continue;
    let mx = 3.2;
    for (const lid of n.links) mx = Math.max(mx, net.linkById[lid].half);
    n.radius = mx + 1.2;
  }

  // ---- ground ------------------------------------------------------------
  const groundMat = new THREE.MeshLambertMaterial({ map: grassTexture() });
  (groundMat.map as THREE.Texture).repeat.set(220, 220);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1800, 1800), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.03;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- roads -------------------------------------------------------------
  const road = new MeshBuilder();
  const mark = new MeshBuilder(true);
  const walk = new MeshBuilder();

  const rb = net.nodes['rbt'];

  for (const l of net.links) {
    const na = net.nodes[l.a], nb = net.nodes[l.b];
    const ra = na.kind === 'roundabout' ? na.radius : na.radius;
    const rbd = nb.kind === 'roundabout' ? nb.radius : nb.radius;
    const x1 = l.ax + l.dx * ra, z1 = l.az + l.dz * ra;
    const x2 = l.bx - l.dx * rbd, z2 = l.bz - l.dz * rbd;
    road.strip(x1, z1, x2, z2, l.half * 2, 0, 0.09);

    const rx = -l.dz, rz = l.dx;
    // edge lines
    for (const s of [-1, 1]) {
      mark.strip(
        x1 + rx * s * (l.half - 0.22), z1 + rz * s * (l.half - 0.22),
        x2 + rx * s * (l.half - 0.22), z2 + rz * s * (l.half - 0.22),
        0.16, 0.012, 1, M_WHITE,
      );
    }
    // centre line: dashed white for residential, solid yellow-ish for main/highway
    const segLen = Math.hypot(x2 - x1, z2 - z1);
    if (l.kind === 'highway') {
      for (const s of [-1, 1]) {
        mark.strip(x1 + rx * s * 0.18, z1 + rz * s * 0.18, x2 + rx * s * 0.18, z2 + rz * s * 0.18, 0.16, 0.012, 1, M_YELLOW);
      }
      // lane divider dashes between the 2 lanes each way
      for (const s of [-1, 1]) {
        const off = s * (l.half - LANE_W - 0.6);
        for (let t = 2; t < segLen - 3; t += 9) {
          const len = Math.min(4.5, segLen - 3 - t);
          mark.strip(
            x1 + l.dx * t + rx * off, z1 + l.dz * t + rz * off,
            x1 + l.dx * (t + len) + rx * off, z1 + l.dz * (t + len) + rz * off,
            0.14, 0.012, 1, M_WHITE,
          );
        }
      }
    } else if (l.kind === 'lot') {
      // no centre line
    } else {
      const dash = l.kind === 'residential';
      if (dash) {
        for (let t = 1; t < segLen - 2; t += 7) {
          const len = Math.min(3.2, segLen - 2 - t);
          mark.strip(x1 + l.dx * t, z1 + l.dz * t, x1 + l.dx * (t + len), z1 + l.dz * (t + len), 0.14, 0.012, 1, M_WHITE);
        }
      } else {
        for (const s of [-1, 1]) {
          mark.strip(x1 + rx * s * 0.16, z1 + rz * s * 0.16, x2 + rx * s * 0.16, z2 + rz * s * 0.16, 0.13, 0.012, 1, M_YELLOW);
        }
      }
    }

    // sidewalks along city streets
    if (l.kind === 'main' || l.kind === 'residential') {
      const off = l.half + 1.7;
      for (const s of [-1, 1]) {
        const cx1 = x1 + rx * s * off, cz1 = z1 + rz * s * off;
        const cx2 = x2 + rx * s * off, cz2 = z2 + rz * s * off;
        const mx = (cx1 + cx2) / 2, mz = (cz1 + cz2) / 2;
        walk.box(mx, 0.075, mz,
          Math.abs(l.dx) > 0.5 ? Math.hypot(cx2 - cx1, cz2 - cz1) : 3.2, 0.15,
          Math.abs(l.dx) > 0.5 ? 3.2 : Math.hypot(cx2 - cx1, cz2 - cz1), 0.5);
      }
    }
  }

  // intersection pads + crossings + stop lines
  for (const n of net.nodeList) {
    if (n.kind === 'roundabout') continue;
    const R = n.radius;
    road.flat([[n.x - R, n.z - R], [n.x + R, n.z - R], [n.x + R, n.z + R], [n.x - R, n.z + R]], 0.001, 0.09);
    if (n.kind === 'signal' || n.kind === 'stop') {
      // corner sidewalks
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        walk.box(n.x + sx * (R + 1.6), 0.075, n.z + sz * (R + 1.6), 3.2, 0.15, 3.2, 0.5);
      }
      for (const lid of n.links) {
        const l = net.linkById[lid];
        const away = l.a === n.id ? 1 : -1;
        const dx = l.dx * away, dz = l.dz * away;
        const rx = -dz, rz = dx;
        // zebra crossing
        const c0 = R + 0.9;
        for (let k = -3; k <= 3; k++) {
          const off = k * 0.85;
          if (Math.abs(off) > l.half - 0.35) continue;
          mark.strip(
            n.x + dx * c0 + rx * off, n.z + dz * c0 + rz * off,
            n.x + dx * (c0 + 2.9) + rx * off, n.z + dz * (c0 + 2.9) + rz * off,
            0.52, 0.014, 1, M_WHITE,
          );
        }
        // stop line (right half only)
        const sl = R + 4.3;
        mark.strip(
          n.x + dx * sl + rx * 0.1, n.z + dz * sl + rz * 0.1,
          n.x + dx * sl + rx * (l.half - 0.1), n.z + dz * sl + rz * (l.half - 0.1),
          0.4, 0.014, 1, M_WHITE,
        );
      }
    }
  }

  // ---- roundabout --------------------------------------------------------
  {
    const outer = rb.radius, inner = 9;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 48),
      new THREE.MeshLambertMaterial({ map: asphaltTexture() }),
    );
    (ring.material as THREE.MeshLambertMaterial).map!.repeat.set(6, 6);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rb.x, 0.002, rb.z);
    ring.receiveShadow = true;
    group.add(ring);

    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(inner, inner + 0.4, 0.35, 32),
      new THREE.MeshLambertMaterial({ color: 0x6f8a57 }),
    );
    island.position.set(rb.x, 0.16, rb.z);
    island.receiveShadow = true;
    group.add(island);
    const monument = new THREE.Mesh(
      new THREE.ConeGeometry(1.6, 6, 6),
      new THREE.MeshLambertMaterial({ color: 0xb9b3a6 }),
    );
    monument.position.set(rb.x, 3.3, rb.z);
    monument.castShadow = true;
    group.add(monument);

    // dashed circulation line
    for (let i = 0; i < 40; i++) {
      const a0 = (i / 40) * Math.PI * 2, a1 = a0 + 0.055;
      const r = (inner + outer) / 2;
      mark.strip(rb.x + Math.cos(a0) * r, rb.z + Math.sin(a0) * r, rb.x + Math.cos(a1) * r, rb.z + Math.sin(a1) * r, 0.14, 0.014, 1, M_WHITE);
    }
  }

  // ---- parking lot -------------------------------------------------------
  const bays: ParkingBay[] = [];
  {
    const cx = 200, z0 = -18, z1 = 100;
    road.flat([[cx - 26, z0], [cx + 26, z0], [cx + 26, z1], [cx - 26, z1]], 0.001, 0.09);
    let id = 0;
    for (let z = z0 + 8; z < z1 - 8; z += 3.0) {
      for (const s of [-1, 1]) {
        // bay separator lines
        mark.strip(cx + s * 6.4, z, cx + s * 20, z, 0.13, 0.013, 1, M_WHITE);
        if (z + 3.0 < z1 - 8) {
          bays.push({ x: cx + s * 13.2, z: z + 1.5, heading: s > 0 ? -Math.PI / 2 : Math.PI / 2, id: id++ });
        }
      }
    }
    for (const s of [-1, 1]) {
      mark.strip(cx + s * 20, z0 + 8, cx + s * 20, z1 - 8, 0.14, 0.013, 1, M_WHITE);
    }
  }

  const asphaltMat = new THREE.MeshLambertMaterial({ map: asphaltTexture() });
  const roadMesh = new THREE.Mesh(road.toGeometry(), asphaltMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  const markMesh = new THREE.Mesh(
    mark.toGeometry(),
    new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  );
  markMesh.renderOrder = 1;
  group.add(markMesh);

  const walkMesh = new THREE.Mesh(
    walk.toGeometry(),
    new THREE.MeshLambertMaterial({ color: 0xb3b0a8 }),
  );
  walkMesh.receiveShadow = true;
  group.add(walkMesh);

  // ---- buildings ---------------------------------------------------------
  const walls = new MeshBuilder();
  const roofs = new MeshBuilder();
  const GX = [-120, -40, 40, 120];
  const GZ = [-120, -40, 40, 120];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const x0 = GX[i] + 12, x1 = GX[i + 1] - 12;
      const z0 = GZ[j] + 12, z1 = GZ[j + 1] - 12;
      const downtown = i === 1 && (j === 1 || j === 0);
      const count = downtown ? 5 : 6;
      for (let k = 0; k < count; k++) {
        const side = k % 4;
        const t = 0.18 + rnd() * 0.64;
        let bx = 0, bz = 0, w = 0, d = 0;
        w = 10 + rnd() * 12; d = 9 + rnd() * 10;
        if (side === 0) { bx = x0 + (x1 - x0) * t; bz = z0 + d / 2; }
        else if (side === 1) { bx = x0 + (x1 - x0) * t; bz = z1 - d / 2; }
        else if (side === 2) { bx = x0 + w / 2; bz = z0 + (z1 - z0) * t; }
        else { bx = x1 - w / 2; bz = z0 + (z1 - z0) * t; }
        const h = downtown ? 14 + rnd() * 30 : 5 + rnd() * 8;
        walls.box(bx, h / 2, bz, w, h, d, 0.16);
        roofs.box(bx, h + 0.25, bz, w + 0.5, 0.5, d + 0.5, 0.16);
      }
    }
  }
  // a couple of highway-side warehouses
  for (let k = 0; k < 6; k++) {
    const bx = -260 + k * 95 + rnd() * 20;
    const bz = -430 - rnd() * 30;
    walls.box(bx, 6, bz, 40, 12, 22, 0.1);
    roofs.box(bx, 12.3, bz, 41, 0.6, 23, 0.1);
  }
  const facade = facadeTexture();
  const wallMesh = new THREE.Mesh(walls.toGeometry(), new THREE.MeshLambertMaterial({ map: facade, color: 0xd8d4cc }));
  wallMesh.castShadow = true; wallMesh.receiveShadow = true;
  group.add(wallMesh);
  const roofMesh = new THREE.Mesh(roofs.toGeometry(), new THREE.MeshLambertMaterial({ color: 0x6c6a66 }));
  roofMesh.castShadow = true;
  group.add(roofMesh);

  // ---- trees & lamps -----------------------------------------------------
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 2.2, 5);
  const crownGeo = new THREE.SphereGeometry(1.7, 7, 5);
  const treeCount = 120;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x6b4f36 }), treeCount);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x4e7a41 }), treeCount);
  crowns.castShadow = true;
  const m4 = new THREE.Matrix4();
  let ti = 0;
  for (const l of net.links) {
    if (l.kind !== 'residential' && l.kind !== 'main') continue;
    const steps = Math.floor(l.len / 22);
    for (let s = 1; s < steps && ti < treeCount; s++) {
      for (const sd of [-1, 1]) {
        if (ti >= treeCount) break;
        if (rnd() < 0.45) continue;
        const t = s * 22;
        const off = (l.half + 4.6) * sd;
        const x = l.ax + l.dx * t + -l.dz * off;
        const z = l.az + l.dz * t + l.dx * off;
        const sc = 0.8 + rnd() * 0.6;
        m4.makeTranslation(x, 1.1 * sc, z); m4.scale(new THREE.Vector3(sc, sc, sc));
        trunks.setMatrixAt(ti, m4);
        m4.makeTranslation(x, (2.2 + 1.5) * sc, z); m4.scale(new THREE.Vector3(sc, sc * 1.15, sc));
        crowns.setMatrixAt(ti, m4);
        ti++;
      }
    }
  }
  for (let k = ti; k < treeCount; k++) {
    m4.makeScale(0.001, 0.001, 0.001);
    trunks.setMatrixAt(k, m4); crowns.setMatrixAt(k, m4);
  }
  trunks.instanceMatrix.needsUpdate = true; crowns.instanceMatrix.needsUpdate = true;
  group.add(trunks, crowns);

  // street lamps
  const lampGeo = new THREE.CylinderGeometry(0.09, 0.12, 7, 5);
  const lampPoles = new THREE.InstancedMesh(lampGeo, new THREE.MeshLambertMaterial({ color: 0x50555a }), 60);
  const headGeo = new THREE.BoxGeometry(0.7, 0.16, 0.34);
  const headMat = new THREE.MeshBasicMaterial({ color: 0x2a2c2e });
  const lampHeads = new THREE.InstancedMesh(headGeo, headMat, 60);
  let li = 0;
  for (const l of net.links) {
    if (l.kind === 'lot') continue;
    const steps = Math.max(1, Math.floor(l.len / 40));
    for (let s = 1; s <= steps && li < 60; s++) {
      const t = (s * l.len) / (steps + 1);
      const off = (l.half + 2.4) * (s % 2 ? 1 : -1);
      const x = l.ax + l.dx * t + -l.dz * off;
      const z = l.az + l.dz * t + l.dx * off;
      m4.makeTranslation(x, 3.5, z); lampPoles.setMatrixAt(li, m4);
      m4.makeTranslation(x - -l.dz * off * 0.12, 7.0, z - l.dx * off * 0.12); lampHeads.setMatrixAt(li, m4);
      li++;
    }
  }
  for (let k = li; k < 60; k++) { m4.makeScale(0.001, 0.001, 0.001); lampPoles.setMatrixAt(k, m4); lampHeads.setMatrixAt(k, m4); }
  lampPoles.instanceMatrix.needsUpdate = true; lampHeads.instanceMatrix.needsUpdate = true;
  group.add(lampPoles, lampHeads);

  // ---- signs -------------------------------------------------------------
  const postB = new MeshBuilder();
  const plateB: Record<string, MeshBuilder> = {};
  const signMats: Record<string, THREE.MeshBasicMaterial> = {};

  const addSign = (x: number, z: number, faceX: number, faceZ: number, kind: string, label = '') => {
    postB.box(x, 1.3, z, 0.075, 2.6, 0.075, 0.5);
    const key = kind + label;
    if (!signMats[key]) {
      signMats[key] = new THREE.MeshBasicMaterial({
        map: signTexture(kind, label), transparent: true, side: THREE.DoubleSide, toneMapped: false,
      });
      plateB[key] = new MeshBuilder();
    }
    const l = Math.hypot(faceX, faceZ) || 1;
    const dx = faceX / l, dz = faceZ / l;
    // right vector of a plate whose normal is (dx,0,dz)
    const rx = dz, rz = -dx;
    const h = 0.44, w = 0.44, cy = 2.45;
    const b = plateB[key];
    b.quad(
      [
        [x - rx * w, cy - h, z - rz * w],
        [x + rx * w, cy - h, z + rz * w],
        [x + rx * w, cy + h, z + rz * w],
        [x - rx * w, cy + h, z - rz * w],
      ],
      [dx, 0, dz],
      [[0, 0], [1, 0], [1, 1], [0, 1]],
    );
  };

  for (const n of net.nodeList) {
    if (n.kind === 'stop') {
      for (const lid of n.links) {
        const l = net.linkById[lid];
        const away = l.a === n.id ? 1 : -1;
        const dx = l.dx * away, dz = l.dz * away;
        const rx = -dz, rz = dx;
        const px = n.x + dx * (n.radius + 4.6) - rx * (l.half + 1.6);
        const pz = n.z + dz * (n.radius + 4.6) - rz * (l.half + 1.6);
        addSign(px, pz, dx, dz, 'stop');
      }
    }
    if (n.kind === 'signal') {
      for (const lid of n.links) {
        const l = net.linkById[lid];
        const away = l.a === n.id ? 1 : -1;
        const dx = l.dx * away, dz = l.dz * away;
        const rx = -dz, rz = dx;
        addSign(n.x + dx * (n.radius + 5.4) - rx * (l.half + 1.7), n.z + dz * (n.radius + 5.4) - rz * (l.half + 1.7), dx, dz, 'ped');
      }
    }
  }
  // speed limit + info signs along links
  for (const l of net.links) {
    if (l.len < 40) continue;
    const t = l.len * 0.35;
    const off = l.half + 1.9;
    addSign(l.ax + l.dx * t + -l.dz * off, l.az + l.dz * t + l.dx * off, -l.dx, -l.dz, 'speed', String(l.speed));
    if (l.len > 90) {
      const t2 = l.len * 0.7;
      addSign(l.ax + l.dx * t2 + l.dz * off, l.az + l.dz * t2 - l.dx * off, l.dx, l.dz, 'speed', String(l.speed));
    }
  }
  // roundabout warning + yields
  for (const lid of rb.links) {
    const l = net.linkById[lid];
    const away = l.a === rb.id ? 1 : -1;
    const dx = l.dx * away, dz = l.dz * away;
    addSign(rb.x + dx * (rb.radius + 6) + dz * (l.half + 1.8), rb.z + dz * (rb.radius + 6) - dx * (l.half + 1.8), dx, dz, 'yield');
    addSign(rb.x + dx * (rb.radius + 12) + dz * (l.half + 1.8), rb.z + dz * (rb.radius + 12) - dx * (l.half + 1.8), dx, dz, 'round');
  }
  addSign(200 - 24, 44, -1, 0, 'parking');
  addSign(200 + 24, 44, 1, 0, 'parking');

  const postMesh = new THREE.Mesh(postB.toGeometry(), new THREE.MeshLambertMaterial({ color: 0x8d9195 }));
  postMesh.castShadow = false;
  group.add(postMesh);
  for (const key of Object.keys(plateB)) {
    const m = new THREE.Mesh(plateB[key].toGeometry(), signMats[key]);
    m.renderOrder = 2;
    group.add(m);
  }

  // ---- traffic lights ----------------------------------------------------
  const lampRefs: LampRef[] = [];
  const housingGeo = new THREE.BoxGeometry(0.42, 1.15, 0.3);
  const housingMat = new THREE.MeshLambertMaterial({ color: 0x22262a });
  const bulbGeo = new THREE.SphereGeometry(0.13, 8, 6);
  const armGeo = new THREE.CylinderGeometry(0.07, 0.07, 3.4, 6);
  const poleGeo = new THREE.CylinderGeometry(0.11, 0.13, 5.6, 6);

  for (const n of net.nodeList) {
    if (n.kind !== 'signal') continue;
    for (const lid of n.links) {
      const l = net.linkById[lid];
      const away = l.a === n.id ? 1 : -1;
      const dx = l.dx * away, dz = l.dz * away;
      const rx = -dz, rz = dx;
      const bx = n.x + dx * (n.radius + 1.2) + rx * (l.half + 1.5);
      const bz = n.z + dz * (n.radius + 1.2) + rz * (l.half + 1.5);
      const g = new THREE.Group();
      const pole = new THREE.Mesh(poleGeo, housingMat);
      pole.position.y = 2.8;
      g.add(pole);
      const arm = new THREE.Mesh(armGeo, housingMat);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(-1.7, 5.4, 0);
      g.add(arm);
      const head = new THREE.Mesh(housingGeo, housingMat);
      head.position.set(-3.2, 4.85, 0);
      g.add(head);
      const mats: THREE.MeshBasicMaterial[] = [];
      for (let k = 0; k < 3; k++) {
        const m = new THREE.MeshBasicMaterial({ color: 0x20130f, toneMapped: false });
        const b = new THREE.Mesh(bulbGeo, m);
        b.position.set(-3.2, 5.22 - k * 0.37, -0.16);
        g.add(b);
        mats.push(m);
      }
      g.position.set(bx, 0, bz);
      g.rotation.y = Math.atan2(-dx, -dz);
      group.add(g);
      lampRefs.push({ node: n, axis: l.axis, mats });
    }
  }

  const COL: Record<LightState, [number, number, number]> = {
    red: [0xff2a1c, 0x2a1210, 0x141414],
    yellow: [0x2a1210, 0xffb114, 0x141414],
    green: [0x2a1210, 0x241a08, 0x2fe05a],
  };
  const OFF = [0x321412, 0x30240c, 0x11301a];

  const updateSignals = (time: number) => {
    for (const r of lampRefs) {
      const st = signalState(r.node, r.axis, time);
      const c = COL[st];
      for (let k = 0; k < 3; k++) {
        const on = c[k] > 0x400000 || (k === 2 && st === 'green') || (k === 1 && st === 'yellow') || (k === 0 && st === 'red');
        r.mats[k].color.setHex(on ? [0xff2a1c, 0xffb114, 0x2fe05a][k] : OFF[k]);
      }
    }
  };

  // ---- lighting ----------------------------------------------------------
  // Naturalistic ambient light
  const hemi = new THREE.HemisphereLight(0xa8c4e8, 0x4a5240, 0.85);
  scene.add(hemi);
  // Warm sunlight
  const sun = new THREE.DirectionalLight(0xffecd0, 1.35);
  sun.position.set(80, 95, 50);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera as THREE.OrthographicCamera;
  sc.left = -65; sc.right = 65; sc.top = 65; sc.bottom = -65; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  scene.add(sun.target);

  const skyGeo = new THREE.SphereGeometry(900, 20, 12);
  const skyMatDay = new THREE.MeshBasicMaterial({ map: skyTexture(false), side: THREE.BackSide, depthWrite: false, fog: false });
  const skyMatDusk = new THREE.MeshBasicMaterial({ map: skyTexture(true), side: THREE.BackSide, depthWrite: false, fog: false });
  (skyMatDay.map as THREE.Texture).repeat.set(1, 1);
  (skyMatDusk.map as THREE.Texture).repeat.set(1, 1);
  const sky = new THREE.Mesh(skyGeo, skyMatDay);
  sky.renderOrder = -10;
  scene.add(sky);

  const setDusk = (dusk: boolean) => {
    sky.material = dusk ? skyMatDusk : skyMatDay;
    hemi.intensity = dusk ? 0.42 : 1.0;
    hemi.color.setHex(dusk ? 0x35486b : 0xbcd4ee);
    hemi.groundColor.setHex(dusk ? 0x241f1c : 0x5d6650);
    sun.intensity = dusk ? 0.42 : 1.55;
    sun.color.setHex(dusk ? 0xffb27a : 0xfff2dc);
    sun.position.set(dusk ? -120 : 70, dusk ? 26 : 90, dusk ? -30 : 40);
    headMat.color.setHex(dusk ? 0xffe9b0 : 0x2a2c2e);
    (scene.fog as THREE.Fog).color.setHex(dusk ? 0x4a4256 : 0xc6d6e4);
    (scene.background as THREE.Color).setHex(dusk ? 0x4a4256 : 0xc6d6e4);
    (groundMat.color as THREE.Color).setScalar(dusk ? 0.42 : 1);
    (asphaltMat.color as THREE.Color).setScalar(dusk ? 0.5 : 1);
    (wallMesh.material as THREE.MeshLambertMaterial).color.setScalar(dusk ? 0.55 : 0.85);
  };

  scene.background = new THREE.Color(0xc6d6e4);
  return { group, bays, updateSignals, setDusk, sun, hemi, sky };
}

export function nearestLink(net: Network, x: number, z: number): { link: RLink; t: number; lat: number; dist: number } | null {
  let best: { link: RLink; t: number; lat: number; dist: number } | null = null;
  for (const l of net.links) {
    const rx = x - l.ax, rz = z - l.az;
    let t = rx * l.dx + rz * l.dz;
    const lat = rx * -l.dz + rz * l.dx;
    const clamped = Math.max(0, Math.min(l.len, t));
    const dx = rx - l.dx * clamped, dz = rz - l.dz * clamped;
    const dist = Math.hypot(dx, dz);
    if (!best || dist < best.dist) best = { link: l, t, lat, dist };
  }
  return best;
}
