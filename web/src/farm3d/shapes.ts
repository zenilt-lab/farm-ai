import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { lookOf } from '../cropLooks';
import { TURNS, type Growth } from '../growth';

type Color = string | THREE.Color;

/** Three flat shades instead of smooth ones: this is what makes it look like a cartoon */
export function toonSteps(): THREE.DataTexture {
  const steps = new THREE.DataTexture(new Uint8Array([120, 200, 255]), 3, 1, THREE.RedFormat);
  steps.minFilter = steps.magFilter = THREE.NearestFilter;
  steps.needsUpdate = true;
  return steps;
}

function painted(geometry: THREE.BufferGeometry, color: Color, matrix: THREE.Matrix4): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  g.deleteAttribute('uv');
  g.applyMatrix4(matrix);
  const c = new THREE.Color(color);
  const colors = new Float32Array(g.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

const matrix = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

type Vec = [number, number, number];

/** Collects simple shapes and joins them into one, so a whole plant is drawn in one go */
export class Shapes {
  private parts: THREE.BufferGeometry[] = [];

  ball([x, y, z]: Vec, r: number, color: Color, [sx, sy, sz]: Vec = [1, 1, 1], fine = false, turn: Vec = [0, 0, 0]) {
    this.parts.push(painted(new THREE.SphereGeometry(r, fine ? 20 : 7, fine ? 14 : 5), color, matrix(x, y, z, sx, sy, sz, ...turn)));
    return this;
  }

  box([x, y, z]: Vec, [w, h, d]: Vec, color: Color, turn: Vec = [0, 0, 0]) {
    this.parts.push(painted(new THREE.BoxGeometry(w, h, d), color, matrix(x, y, z, 1, 1, 1, ...turn)));
    return this;
  }

  tube([x, y, z]: Vec, top: number, bottom: number, h: number, color: Color, sides = 12, turn: Vec = [0, 0, 0]) {
    this.parts.push(painted(new THREE.CylinderGeometry(top, bottom, h, sides), color, matrix(x, y, z, 1, 1, 1, ...turn)));
    return this;
  }

  stick(a: Vec, b: Vec, r: number, color: Color, tip = r) {
    const from = new THREE.Vector3(...a);
    const way = new THREE.Vector3(...b).sub(from);
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.clone().normalize());
    const m = new THREE.Matrix4().compose(from.addScaledVector(way, 0.5), turn, new THREE.Vector3(1, 1, 1));
    this.parts.push(painted(new THREE.CylinderGeometry(tip, r, way.length(), 5), color, m));
    return this;
  }

  done(scale = 1): THREE.BufferGeometry {
    const all = mergeGeometries(this.parts)!;
    this.parts.forEach((p) => p.dispose());
    if (scale !== 1) all.scale(scale, scale, scale);
    return all;
  }
}

/** The same shape, a little fatter. Drawn inside out behind the real one, it becomes the ink line of a cartoon. */
export function inkOf(geometry: THREE.BufferGeometry, width: number): THREE.BufferGeometry {
  const g = geometry.clone();
  g.deleteAttribute('color');
  const at = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + normal.getX(i) * width, at.getY(i) + normal.getY(i) * width, at.getZ(i) + normal.getZ(i) * width);
  return g;
}

const mix = (a: string, b: string, k: number) => new THREE.Color(a).lerp(new THREE.Color(b), Math.min(1, Math.max(0, k)));
const between = (from: number, to: number, x: number) => Math.min(1, Math.max(0, (x - from) / (to - from)));

/** One plant as it usually looks at this age. Null when nothing stands in the field. */
export function plantShape(cropId: string, { part, phase }: Growth): THREE.BufferGeometry | null {
  if (phase === 'bare') return null;
  const s = new Shapes();
  if (phase === 'over') {
    for (const [x, z] of [[-0.08, 0], [0.05, 0.06], [0.04, -0.07]]) s.stick([x, 0, z], [x * 1.2, 0.17, z], 0.025, '#D9B45F');
    return s.done();
  }
  if (phase === 'seed') {
    return s.ball([0, 0, 0], 0.1, '#5B4636', [1, 0.4, 1]).stick([0, 0, 0], [0, 0.14, 0], 0.018, '#86EFAC').ball([0.05, 0.15, 0], 0.05, '#4ADE80', [1, 0.4, 0.6]).done();
  }
  const turn = TURNS[cropId] ?? TURNS.wheat;
  const size = 0.35 + 0.65 * between(0.04, turn.fruit, part);
  const flowers = phase === 'flower';
  const fruit = phase === 'fruit' || phase === 'ripe';

  if (cropId === 'groundnut') {
    const green = mix('#34C759', '#A3A93B', between(0.85, 1, part));
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const r = i % 2 ? 0.2 : 0.3;
      s.ball([Math.cos(a) * r, 0.14 + (i % 2) * 0.14, Math.sin(a) * r], 0.17, i % 2 ? green : '#1FA04A', [1, 0.42, 0.72], false, [0, -a, 0.35]);
    }
    s.ball([0, 0.34, 0], 0.16, green, [1, 0.5, 1]);
    if (flowers) for (const [x, y, z] of [[0.2, 0.3, 0.12], [-0.16, 0.34, 0.14], [0.02, 0.43, -0.08]] as Vec[]) s.ball([x, y, z], 0.06, '#FACC15');
    if (fruit) for (const [x, z] of [[0.36, 0.1], [-0.3, 0.24], [0.05, -0.38], [-0.14, 0.4]]) s.ball([x, 0.05, z], 0.075, '#E8C48A', [1.7, 1, 1]);
    return s.done(size);
  }

  if (cropId === 'cotton') {
    const green = mix('#22A152', '#8A8F3C', between(0.8, 1, part));
    s.stick([0, 0, 0], [0, 0.95, 0], 0.035, '#7C5A3A', 0.02);
    const tips: Vec[] = [[0.3, 0.55, 0.05], [-0.26, 0.62, 0.12], [0.05, 0.7, -0.3], [0, 1, 0]];
    for (const tip of tips.slice(0, 3)) s.stick([0, tip[1] - 0.25, 0], tip, 0.022, '#7C5A3A');
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4;
      s.ball([Math.cos(a) * 0.22, 0.25 + i * 0.12, Math.sin(a) * 0.22], 0.15, i % 2 ? green : '#15803D', [1, 0.35, 0.8], false, [0, -a, 0.3]);
    }
    if (flowers) tips.forEach((tip) => s.ball(tip, 0.085, '#FFF3C4', [1, 0.8, 1]));
    if (fruit && phase !== 'ripe') tips.forEach((tip) => s.ball(tip, 0.085, '#84CC16', [0.9, 1.2, 0.9]));
    if (phase === 'ripe') for (const [x, y, z] of tips) s.ball([x - 0.06, y, z], 0.1, '#FFFFFF').ball([x + 0.07, y, z + 0.03], 0.1, '#F8FAFC').ball([x, y + 0.08, z - 0.02], 0.1, '#FFFFFF');
    return s.done(size);
  }

  if (cropId === 'tomato') {
    const red = mix('#A3E635', '#EF4444', between(turn.ripe - 0.08, turn.ripe + 0.08, part));
    if (part > 0.22) s.stick([0.06, 0, -0.04], [0.06, 1.1 / size, -0.04], 0.025, '#C49A6C');
    s.stick([0, 0, 0], [0, 0.95, 0], 0.03, '#15803D', 0.018);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.2;
      s.ball([Math.cos(a) * 0.2, 0.2 + i * 0.12, Math.sin(a) * 0.2], 0.16, i % 2 ? '#2FB463' : '#189447', [1, 0.35, 0.7], false, [0, -a, 0.3]);
    }
    const spots: Vec[] = [[0.24, 0.42, 0.12], [-0.22, 0.52, 0.12], [0.08, 0.68, 0.22], [-0.06, 0.4, -0.24], [0.14, 0.78, -0.14]];
    if (flowers) spots.forEach((at) => s.ball(at, 0.055, '#FDE047'));
    if (fruit) spots.forEach((at) => s.ball(at, 0.115, red));
    return s.done(size);
  }

  const look = lookOf(cropId);
  if (look) {
    const green = mix(look.leaf, '#D8B24A', between(0.8, 1, part) * (look.below ? 0.5 : 0.8));
    const color = mix(look.fruit, look.ripe, between(0.75, 0.95, part));
    const grown = between(0.3, 0.85, part);
    if (look.shape === 'grass') {
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1;
        const top: Vec = [Math.cos(a) * 0.14, 0.95 - i * 0.1, Math.sin(a) * 0.14];
        s.stick([Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], top, 0.035, green, 0.015);
        s.ball([Math.cos(a + 1) * 0.16, 0.4 + i * 0.1, Math.sin(a + 1) * 0.16], 0.17, green, [1.2, 0.2, 0.4], false, [0, -a - 1, 0.6]);
        if (flowers || fruit) s.ball([top[0] * 1.1, top[1] + 0.07, top[2] * 1.1], 0.07, flowers ? look.flower : color, [1, flowers ? 1.8 : 2.4, 1]);
      }
    } else if (look.shape === 'bulb') {
      for (let i = 0; i < 5; i++) {
        const a = i * 1.26;
        s.stick([0, 0.05, 0], [Math.cos(a) * 0.22, 0.85 - (i % 2) * 0.15, Math.sin(a) * 0.22], 0.045, green, 0.012);
      }
      if (fruit) s.ball([0, 0.06, 0], 0.09 + 0.11 * grown, color, [1, 0.85, 1]);
    } else {
      s.stick([0, 0, 0], [0, 0.9, 0], 0.03, mix(look.leaf, '#7C5A3A', 0.5), 0.016);
      const spots: Vec[] = [];
      for (let i = 0; i < 7; i++) {
        const a = i * 2.2;
        const r = 0.24 - i * 0.02;
        s.ball([Math.cos(a) * r, 0.2 + i * 0.11, Math.sin(a) * r], 0.15, i % 2 ? green : mix(look.leaf, '#0B5D2A', 0.25), [1, 0.38, 0.72], false, [0, -a, 0.3]);
        if (i % 2 === 0) spots.push([Math.cos(a + 0.8) * (r + 0.06), 0.3 + i * 0.12, Math.sin(a + 0.8) * (r + 0.06)]);
      }
      if (flowers) spots.forEach((at) => s.ball(at, 0.07, look.flower));
      if (fruit && look.below) for (const [x, z] of [[0.3, 0.1], [-0.24, 0.22], [0.02, -0.32]]) s.ball([x, 0.04, z], 0.06 + 0.06 * grown, color, [1.2, 0.85, 1]);
      else if (fruit) spots.forEach((at) => s.ball(at, 0.05, color, [1, 2.1, 1]));
    }
    return s.done(size * look.tall);
  }

  // wheat
  const gold = between(0.74, 0.92, part);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26;
    const lean = i === 0 ? 0.02 : 0.17;
    const top: Vec = [Math.cos(a) * lean, 0.95 - (i % 3) * 0.09, Math.sin(a) * lean];
    s.stick([Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03], top, 0.032, i % 2 ? mix('#34C759', '#F2BD3B', gold) : mix('#15923F', '#DB9C1E', gold), 0.012);
    if (flowers || fruit) s.ball([top[0] * 1.1, top[1] + 0.07, top[2] * 1.1], 0.055, mix('#86D94F', '#F7C948', gold), [1, flowers ? 2 : 2.7, 1]);
  }
  return s.done(size);
}

/** The body of the crop's cartoon character, about 1.5 high. The face is added separately, at +z. */
export function characterShape(cropId: string): { body: THREE.BufferGeometry; faceY: number; faceZ: number; faceSize: number } {
  const s = new Shapes();
  const feet = (color: string) => s.ball([-0.22, 0.08, 0.08], 0.14, color, [1, 0.7, 1.3]).ball([0.22, 0.08, 0.08], 0.14, color, [1, 0.7, 1.3]);
  if (cropId === 'tomato') {
    s.ball([0, 0.68, 0], 0.62, '#F0453A', [1.08, 0.95, 1], true);
    for (let i = 0; i < 6; i++) s.ball([Math.cos(i * 1.047) * 0.22, 1.26, Math.sin(i * 1.047) * 0.22], 0.2, '#22A152', [1.1, 0.25, 0.5], false, [0, -i * 1.047, -0.3]);
    feet('#C53030').stick([0, 1.25, 0], [0.06, 1.5, 0], 0.05, '#15803D');
    return { body: s.done(), faceY: 0.7, faceZ: 0.63, faceSize: 0.95 };
  }
  if (cropId === 'cotton') {
    s.ball([0, 0.72, 0], 0.55, '#FFFFFF', [1, 1, 1], true);
    for (let i = 0; i < 7; i++) s.ball([Math.cos(i * 0.9) * 0.46, 0.72 + Math.sin(i * 0.9) * 0.44, -0.12], 0.27, i % 2 ? '#F1F5F9' : '#FFFFFF');
    for (let i = 0; i < 5; i++) s.ball([Math.cos(i * 1.257) * 0.34, 0.2, Math.sin(i * 1.257) * 0.3], 0.22, '#8B6B3F', [1, 0.35, 0.6], false, [0, -i * 1.257, 0.4]);
    feet('#7C5A3A');
    return { body: s.done(), faceY: 0.74, faceZ: 0.57, faceSize: 0.86 };
  }
  if (cropId === 'groundnut') {
    s.ball([0, 0.56, 0], 0.5, '#E3B673', [1, 1, 0.95], true).ball([0, 1.2, 0], 0.4, '#EBC48A', [1, 1, 0.95], true);
    for (const x of [-0.24, 0, 0.24]) s.ball([x, 0.5, 0.36], 0.045, '#C08F4F', [0.8, 4, 0.8]);
    s.ball([0.12, 1.68, 0], 0.2, '#34C759', [1.3, 0.4, 0.7], false, [0, 0, 0.5]).ball([-0.12, 1.66, 0], 0.18, '#1FA04A', [1.3, 0.4, 0.7], false, [0, 0, -0.5]);
    feet('#B98549');
    return { body: s.done(), faceY: 1.2, faceZ: 0.4, faceSize: 0.68 };
  }
  const look = lookOf(cropId);
  if (look && look.shape !== 'grass') {
    const round = look.shape === 'bulb' || look.below;
    s.ball([0, 0.7, 0], 0.55, look.shape === 'bulb' ? look.ripe : look.fruit, round ? [1.05, 0.95, 1] : [0.85, 1.2, 0.9], true);
    const top = round ? 1.2 : 1.32;
    for (const x of [-0.2, 0, 0.2]) s.stick([x * 0.3, top - 0.08, 0], [x, top + (x ? 0.32 : 0.45), 0], 0.06, look.leaf, 0.025);
    if (look.shape === 'bush') for (const x of [-0.24, 0.24]) s.ball([x, top + 0.2, 0], 0.2, look.leaf, [1.3, 0.35, 0.7], false, [0, 0, -x * 2]).ball([x * 1.2, top + 0.32, 0.05], 0.08, look.flower);
    feet('#8B6B3F');
    return { body: s.done(), faceY: 0.72, faceZ: round ? 0.56 : 0.5, faceSize: 0.86 };
  }
  s.ball([0, 0.72, 0], 0.5, look?.ripe ?? '#F7C948', [1, 1.2, 0.95], true);
  for (let row = 0; row < 3; row++) for (const x of [-0.2, 0.2]) s.ball([x * (1 - row * 0.3), 1.22 + row * 0.2, 0], 0.17, row % 2 ? '#F2B632' : '#FAD567', [0.9, 1.3, 0.9], false, [0, 0, -x * 1.6]);
  s.stick([0, 1.6, 0], [0, 2.05, 0], 0.025, '#D99A1C', 0.008).stick([-0.1, 1.6, 0], [-0.24, 2, 0], 0.025, '#D99A1C', 0.008).stick([0.1, 1.6, 0], [0.24, 2, 0], 0.025, '#D99A1C', 0.008);
  s.ball([-0.52, 0.5, 0], 0.22, '#34C759', [1.5, 0.35, 0.6], false, [0, 0, -0.6]).ball([0.52, 0.5, 0], 0.22, '#34C759', [1.5, 0.35, 0.6], false, [0, 0, 0.6]);
  feet('#C98A17');
  return { body: s.done(), faceY: 0.76, faceZ: 0.5, faceSize: 0.8 };
}

export type Mood = 'open' | 'blink' | 'talk' | 'happy' | 'sad' | 'sleep' | 'cool';

/** Big shiny cartoon eyes on a see-through picture */
export function faceTexture(mood: Mood): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 200;
  const g = c.getContext('2d')!;
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = g.fillStyle = '#3B2417';
  const oval = (x: number, y: number, rx: number, ry: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, 7);
    g.fill();
  };
  const curve = (x: number, y: number, w: number, bend: number, width = 9) => {
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x - w, y);
    g.quadraticCurveTo(x, y + bend, x + w, y);
    g.stroke();
  };
  for (const x of [66, 190]) {
    if (mood === 'cool') continue;
    if (mood === 'blink' || mood === 'sleep') curve(x, 78, 26, 16);
    else if (mood === 'happy') curve(x, 88, 28, -46, 11);
    else {
      oval(x, 78, 31, 42, '#3B2417');
      const iris = g.createLinearGradient(0, 50, 0, 116);
      iris.addColorStop(0, '#4A2A12');
      iris.addColorStop(1, mood === 'sad' ? '#5AA9E6' : '#D9822B');
      g.fillStyle = iris;
      g.beginPath();
      g.ellipse(x, 82, 24, 34, 0, 0, 7);
      g.fill();
      oval(x - 9, 62, 11, 14, '#fff');
      oval(x + 11, 98, 6, 7, '#fff');
      if (mood === 'sad') {
        curve(x, x < 128 ? 26 : 26, 24, -14, 7);
        oval(x + (x < 128 ? -22 : 22), 128, 9, 14, '#7DD3FC');
      }
    }
  }
  if (mood === 'cool') {
    g.fillStyle = '#111827';
    g.beginPath();
    g.roundRect(24, 46, 88, 56, 20);
    g.roundRect(144, 46, 88, 56, 20);
    g.rect(104, 56, 48, 10);
    g.fill();
    g.strokeStyle = '#ffffff99';
    g.lineWidth = 7;
    for (const x of [44, 164]) {
      g.beginPath();
      g.moveTo(x, 84);
      g.lineTo(x + 22, 60);
      g.stroke();
    }
    g.strokeStyle = '#3B2417';
  }
  oval(30, 128, 20, 11, '#FF8FA399');
  oval(226, 128, 20, 11, '#FF8FA399');
  if (mood === 'talk' || mood === 'happy') {
    g.fillStyle = '#8B1E2D';
    g.beginPath();
    g.moveTo(100, 126);
    g.quadraticCurveTo(128, 122, 156, 126);
    g.quadraticCurveTo(152, 172, 128, 172);
    g.quadraticCurveTo(104, 172, 100, 126);
    g.fill();
    oval(128, 160, 15, 9, '#FF8FA3');
  } else if (mood === 'sad') curve(128, 152, 17, -20, 7);
  else if (mood === 'sleep') oval(128, 142, 9, 11, '#8B1E2D');
  else curve(128, 132, 19, 24, 7);
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A small sign with words, a drop or an exclamation mark */
export function signTexture(kind: 'text' | 'water' | 'work', words = ''): { texture: THREE.CanvasTexture; wide: number } {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  c.height = 96;
  c.width = 96;
  if (kind === 'text') {
    g.font = '700 46px Inter, "Noto Sans Gujarati", "Noto Sans Devanagari", sans-serif';
    c.width = Math.ceil(g.measureText(words).width) + 56;
    g.font = '700 46px Inter, "Noto Sans Gujarati", "Noto Sans Devanagari", sans-serif';
    g.fillStyle = '#14532DE6';
    g.beginPath();
    g.roundRect(2, 10, c.width - 4, 76, 38);
    g.fill();
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(words, c.width / 2, 50);
  } else {
    g.fillStyle = '#fff';
    g.strokeStyle = kind === 'water' ? '#0284C7' : '#EA580C';
    g.lineWidth = 8;
    g.beginPath();
    g.arc(48, 48, 42, 0, 7);
    g.fill();
    g.stroke();
    g.fillStyle = kind === 'water' ? '#0EA5E9' : '#EA580C';
    g.beginPath();
    if (kind === 'water') {
      g.moveTo(48, 16);
      g.bezierCurveTo(62, 36, 70, 44, 70, 56);
      g.arc(48, 56, 22, 0, Math.PI);
      g.bezierCurveTo(26, 44, 34, 36, 48, 16);
    } else {
      g.roundRect(42, 20, 12, 34, 6);
      g.roundRect(42, 62, 12, 12, 6);
    }
    g.fill();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, wide: c.width / c.height };
}
