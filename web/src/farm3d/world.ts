import * as THREE from 'three';
import type { LatLng } from '../geo';
import type { Growth } from '../growth';
import type { Landmark } from '../types';
import { characterShape, faceTexture, inkOf, plantShape, Shapes, signTexture, toonSteps, type Mood } from './shapes';

export interface WorldPlot {
  id: number;
  cropId: string;
  growth: Growth;
  border: LatLng[];
  thirsty: boolean;
  badge?: 'water' | 'work';
  sign?: string;
}

export interface WorldSky {
  /** 0 to 24 on the farmer's clock */
  hour: number;
  /** 0 none, 1 some, 2 a lot */
  rain: 0 | 1 | 2;
  /** Part of the sky covered, 0 to 1 */
  cloud: number;
  windKmh: number;
  storm: boolean;
  hot: boolean;
}

export type Tap = { kind: 'crop'; id: number } | { kind: 'land'; plotId: number } | { kind: 'place'; index: number } | { kind: 'farmer' } | { kind: 'sky' };

export interface WorldFarm {
  border: LatLng[];
  soil: string;
  /** Every plot the farmer has drawn, also the empty ones */
  land: { id: number; border: LatLng[] }[];
  places: { kind: Landmark['kind']; at: LatLng }[];
}

export interface World {
  setPlots(plots: WorldPlot[]): void;
  setSky(sky: WorldSky): void;
  /** Full screen: one finger also tilts, two fingers zoom */
  setFree(free: boolean): void;
  setTalking(who: number | 'farmer' | null): void;
  cheer(kind: 'water' | 'work'): void;
  dispose(): void;
}

const FARM_SIZE = 11; // the longest side of any farm, in world units
const EDGE = 2.6; // grass around the farm
const MOST_PLANTS = 320;
const FRAME_MS = 32; // 30 pictures a second look smooth and save battery
const SLOW_FRAME_MS = 85;
const TAP_PX = 10;
const TAP_MS = 500;
const INK = '#24402F';

type P = [number, number]; // x to the east, z to the south

const inside = ([x, z]: P, area: P[]) => {
  let is = false;
  area.forEach(([ax, az], i) => {
    const [bx, bz] = area[(i + 1) % area.length];
    if (az > z !== bz > z && x < ax + ((z - az) * (bx - ax)) / (bz - az)) is = !is;
  });
  return is;
};
const toBorder = ([x, z]: P, area: P[]) =>
  Math.min(
    ...area.map(([ax, az], i) => {
      const [bx, bz] = area[(i + 1) % area.length];
      const long = (bx - ax) ** 2 + (bz - az) ** 2;
      const k = long ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / long)) : 0;
      return Math.hypot(ax + k * (bx - ax) - x, az + k * (bz - az) - z);
    })
  );
const middleOf = (area: P[]): P => [area.reduce((s, p) => s + p[0], 0) / area.length, area.reduce((s, p) => s + p[1], 0) / area.length];
/** The same small surprise every time, so a farm always looks like itself */
const chance = (n: number) => {
  const x = Math.sin(n * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

interface Character {
  group: THREE.Group;
  body: THREE.Group;
  face: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  umbrella: THREE.Object3D;
  mood: Mood;
  phase: number;
}

/**
 * The farm as a small cartoon island: its real shape, its plots and its water where they really are.
 * Throws when the phone cannot draw 3D.
 */
export function createWorld(holder: HTMLElement, farm: WorldFarm, on: { tap: (tap: Tap, xPercent: number) => void; slow: () => void; fail: () => void }): World {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y';
  holder.append(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 200);
  const steps = toonSteps();
  const toon = (options: THREE.MeshToonMaterialParameters) => new THREE.MeshToonMaterial({ gradientMap: steps, ...options });
  const painted = toon({ vertexColors: true });
  const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });

  // ---------- places in the world
  const lat0 = farm.border.reduce((s, p) => s + p[0], 0) / farm.border.length;
  const lng0 = farm.border.reduce((s, p) => s + p[1], 0) / farm.border.length;
  const flat = ([lat, lng]: LatLng): P => [(lng - lng0) * Math.cos((lat0 * Math.PI) / 180), -(lat - lat0)];
  const raw = farm.border.map(flat);
  const [xs, zs] = [raw.map((p) => p[0]), raw.map((p) => p[1])];
  const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = FARM_SIZE / Math.max(maxX - minX, maxZ - minZ, 1e-9);
  const place = (at: LatLng): P => {
    const [x, z] = flat(at);
    return [(x - (minX + maxX) / 2) * scale, (z - (minZ + maxZ) / 2) * scale];
  };
  const field = farm.border.map(place);
  const R = Math.max(...field.map(([x, z]) => Math.hypot(x, z))) + EDGE;

  // ---------- things that never change
  const still = new THREE.Group();
  scene.add(still);
  const taps: THREE.Object3D[] = [];
  const tapBall = (parent: THREE.Object3D, tap: Tap, r: number, y: number) => {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    ball.position.y = y;
    ball.userData.tap = tap;
    parent.add(ball);
    taps.push(ball);
  };
  const inked = (geometry: THREE.BufferGeometry, width = 0.045, material: THREE.Material = painted) => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, material), new THREE.Mesh(inkOf(geometry, width), ink));
    return group;
  };

  const grass = toon({ color: '#7CCB6B' });
  const island = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.96, 0.5, 56), grass);
  island.position.y = -0.26;
  const earth = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.96, R * 0.66, 2.4, 56), toon({ color: '#A9744A' }));
  earth.position.y = -1.7;
  const rock = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.66, R * 0.3, 1.4, 40), toon({ color: '#8A5C3B' }));
  rock.position.y = -3.6;
  still.add(island, earth, rock);

  const slab = (area: P[], color: string, height: number, map?: THREE.Texture) => {
    const shape = new THREE.Shape(area.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return new THREE.Mesh(g, toon({ color, map: map ?? null }));
  };
  still.add(slab(field, '#C9A873', 0.08)); // the paths between the plots
  const shrink = (area: P[]): P[] => {
    const [mx, mz] = middleOf(area);
    return area.map(([x, z]) => {
      const d = Math.hypot(x - mx, z - mz) || 1;
      const k = Math.max(0.5, (d - 0.3) / d);
      return [mx + (x - mx) * k, mz + (z - mz) * k];
    });
  };
  /** Furrows, drawn along the longest side */
  const furrows = (angle: number) => {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 32;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 4, 32);
    g.fillStyle = '#c3b8b0';
    g.fillRect(0, 0, 4, 11);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.rotation = angle;
    texture.repeat.set(1, 1.1);
    return texture;
  };
  const sideAngle = (area: P[]) => {
    let best = 0;
    let angle = 0;
    area.forEach(([ax, az], i) => {
      const [bx, bz] = area[(i + 1) % area.length];
      const long = Math.hypot(bx - ax, bz - az);
      if (long > best) [best, angle] = [long, Math.atan2(bz - az, bx - ax)];
    });
    return angle;
  };

  // posts and a rope along the border
  const postAt: P[] = [];
  field.forEach(([ax, az], i) => {
    const [bx, bz] = field[(i + 1) % field.length];
    const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.7));
    for (let k = 0; k < n; k++) postAt.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  });
  const fence = new Shapes();
  postAt.forEach(([x, z], i) => {
    const [nx, nz] = postAt[(i + 1) % postAt.length];
    fence.tube([x, 0.3, z], 0.07, 0.08, 0.7, '#F5E1C0', 6).stick([x, 0.5, z], [nx, 0.5, nz], 0.025, '#D8B483');
  });
  still.add(new THREE.Mesh(fence.done(), painted));

  // a house and trees where the farm is not
  const lamp = new THREE.MeshBasicMaterial({ color: '#7DB7DD' });
  const spots = [...Array(13)].map((_, i) => {
    const a = (i / 13) * Math.PI * 2 + 0.2;
    const at: P = [Math.cos(a) * (R - 1.15), Math.sin(a) * (R - 1.15)];
    return { at, a, free: toBorder(at, field) };
  }).filter((s) => !inside(s.at, field));
  const roomy = [...spots].sort((a, b) => b.free - a.free);
  const home = roomy[0];
  if (home) {
    const house = inked(
      new Shapes().box([0, 0.75, 0], [1.9, 1.5, 1.5], '#FFF1D6').box([0, 1.72, 0.45], [2.3, 0.14, 1.3], '#E2583E', [0.6, 0, 0]).box([0, 1.72, -0.45], [2.3, 0.14, 1.3], '#C9472F', [-0.6, 0, 0])
        .box([-0.35, 0.5, 0.77], [0.5, 1, 0.06], '#8B5E3C').done()
    );
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.06), lamp);
    glass.position.set(0.45, 0.85, 0.77);
    house.add(glass);
    house.position.set(home.at[0], 0, home.at[1]);
    house.rotation.y = Math.atan2(-home.at[0], -home.at[1]);
    still.add(house);
  }
  spots.filter((s) => s !== home && s.free > 1.1).forEach(({ at: [x, z], a }, i) => {
    if (home && Math.hypot(x - home.at[0], z - home.at[1]) < 2.4) return;
    const s = new Shapes();
    if (i % 3 === 1) s.ball([0, 0.35, 0], 0.5, '#4CB45C', [1.1, 0.8, 1]).ball([0.4, 0.25, 0.1], 0.35, '#3BA04F');
    else s.tube([0, 0.55, 0], 0.12, 0.17, 1.1, '#94653F', 6).ball([0, 1.5, 0], 0.75, '#43AE57', [1, 1, 1], true).ball([0.45, 1.25, 0.15], 0.48, '#57C169').ball([-0.42, 1.3, -0.1], 0.5, '#36994A');
    const tree = inked(s.done(0.72 + chance(i + 3) * 0.35), 0.05);
    tree.position.set(x, 0, z);
    tree.rotation.y = a;
    still.add(tree);
  });

  const flowers = new Shapes();
  for (let i = 0; i < 46; i++) {
    const a = chance(i + 70) * Math.PI * 2;
    const r = Math.sqrt(chance(i + 90)) * (R - 0.4);
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    if (inside([x, z], field) || toBorder([x, z], field) < 0.5) continue;
    if (i % 2) flowers.ball([x, 0.09, z], 0.08, ['#FF8FB1', '#FFFFFF', '#FFD93D'][i % 3]).stick([x, 0, z], [x, 0.09, z], 0.015, '#3BA04F');
    else for (const lean of [-0.07, 0, 0.07]) flowers.stick([x + lean * 0.5, 0, z], [x + lean, 0.2 - Math.abs(lean), z], 0.03, '#58B04E', 0.005);
  }
  flowers.ball([0, -0.3, 0], 0.1, '#7CCB6B'); // never empty, even when the farm covers the island
  still.add(new THREE.Mesh(flowers.done(), painted));

  // wells, pumps, tanks and water, where the farmer put them
  const water = toon({ color: '#4CC2F1' });
  const shine = new THREE.MeshBasicMaterial({ color: '#E0F7FF', transparent: true, opacity: 0.7 });
  const ripples: THREE.Mesh[] = [];
  const taken: P[] = [];
  farm.places.forEach(({ kind, at }, index) => {
    let [x, z] = place(at);
    const far = Math.hypot(x, z);
    if (far > R - 1.6) [x, z] = [(x / far) * (R - 1.6), (z / far) * (R - 1.6)]; // outside the island: at the edge, in its direction
    if (taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.4)) return;
    taken.push([x, z]);
    const group = new THREE.Group();
    group.position.set(x, inside([x, z], field) ? 0.2 : 0, z);
    if (['pond', 'river', 'canal', 'water'].includes(kind)) {
      const long = kind === 'pond' || kind === 'water' ? 1 : 1.9;
      const pool = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.1, 28), water);
      const bank = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.3, 0.07, 28), toon({ color: '#E7D3A1' }));
      const ripple = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.5, 28), shine);
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.09;
      ripples.push(ripple);
      group.add(bank, pool, ripple);
      group.scale.set(long, 1, long > 1 ? 0.7 : 0.85);
      group.rotation.y = Math.atan2(x, z);
    } else {
      const s = new Shapes();
      if (kind === 'well') {
        s.tube([0, 0.3, 0], 0.6, 0.62, 0.6, '#C5CCD6', 14).tube([0, 0.61, 0], 0.46, 0.46, 0.03, '#2E7FB8', 14).box([-0.55, 0.85, 0], [0.09, 1.2, 0.09], '#94653F').box([0.55, 0.85, 0], [0.09, 1.2, 0.09], '#94653F')
          .box([0, 1.55, 0.24], [1.5, 0.08, 0.65], '#E2583E', [0.55, 0, 0]).box([0, 1.55, -0.24], [1.5, 0.08, 0.65], '#C9472F', [-0.55, 0, 0]);
      } else if (kind === 'tank') {
        s.box([0, 0.3, 0], [1, 0.6, 1], '#C5CCD6').tube([0, 1.1, 0], 0.5, 0.55, 1, '#3A4350', 14).tube([0, 1.68, 0], 0.2, 0.42, 0.18, '#4B5563', 14);
      } else if (kind === 'shed') {
        s.box([0, 0.5, 0], [1.5, 1, 1.1], '#F2C879').box([0, 1.1, 0], [1.75, 0.12, 1.4], '#7E8B99', [0.12, 0, 0]).box([0, 0.4, 0.56], [0.6, 0.8, 0.05], '#94653F');
      } else if (kind === 'gate') {
        s.box([-0.7, 0.5, 0], [0.16, 1, 0.16], '#94653F').box([0.7, 0.5, 0], [0.16, 1, 0.16], '#94653F').box([0, 0.65, 0], [1.3, 0.12, 0.08], '#E2B273').box([0, 0.35, 0], [1.3, 0.12, 0.08], '#E2B273');
      } else {
        s.tube([0, 0.12, 0], 0.5, 0.55, 0.24, '#C5CCD6', 12).tube([0, 0.6, 0], 0.13, 0.13, 0.9, '#2F80ED', 10).box([0, 1.05, 0], [0.4, 0.3, 0.35], '#1D5FBF').tube([0.3, 0.8, 0], 0.07, 0.07, 0.5, '#2F80ED', 8, [0, 0, Math.PI / 2]).ball([0.58, 0.55, 0], 0.11, '#7DD3FC', [0.8, 2.4, 0.8]);
      }
      group.add(inked(s.done(), 0.04));
    }
    tapBall(group, { kind: 'place', index }, 0.95, 0.5);
    still.add(group);
  });

  // north, so the farmer can compare with the map
  const north = signTexture('text', 'N');
  const northSign = new THREE.Sprite(new THREE.SpriteMaterial({ map: north.texture, depthTest: true }));
  northSign.position.set(0, 0.7, -(R - 0.7));
  northSign.scale.set(0.9 * north.wide, 0.9, 1);
  still.add(northSign);

  // ---------- characters
  const faces = new Map<Mood, THREE.CanvasTexture>();
  const faceOf = (mood: Mood) => faces.get(mood) ?? faces.set(mood, faceTexture(mood)).get(mood)!;
  const umbrellaShape = new Shapes().tube([0, 0.35, 0], 0.02, 0.8, 0.42, '#FF5C8A', 10).stick([0, -0.6, 0], [0, 0.6, 0], 0.03, '#7C5A3A').done();
  const umbrellaInk = inkOf(umbrellaShape, 0.03);
  const glowing = new THREE.MeshBasicMaterial({ vertexColors: true }); // sun and moon need no light on them
  const character = (body: THREE.BufferGeometry, faceY: number, faceZ: number, faceSize: number, top: number, material: THREE.Material = painted): Character => {
    const group = new THREE.Group();
    const inner = inked(body, 0.04, material);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(faceSize, faceSize * 0.78), new THREE.MeshBasicMaterial({ map: faceOf('open'), transparent: true, depthWrite: false }));
    face.position.set(0, faceY, faceZ);
    face.renderOrder = 2;
    const umbrella = new THREE.Group();
    umbrella.add(new THREE.Mesh(umbrellaShape, painted), new THREE.Mesh(umbrellaInk, ink));
    umbrella.position.set(0.1, top, -0.05);
    umbrella.visible = false;
    inner.add(face, umbrella);
    group.add(inner);
    return { group, body: inner, face, umbrella, mood: 'open', phase: chance(top * 9 + body.getAttribute('position').count) * 6 };
  };
  const setMood = (c: Character, mood: Mood) => {
    if (c.mood === mood) return;
    c.mood = mood;
    c.face.material.map = faceOf(mood);
  };

  const walkerBody = new Shapes()
    .tube([0, 0.78, 0], 0.2, 0.42, 0.75, '#FFFFFF', 12).ball([0, 1.45, 0], 0.42, '#D9A06B', [1, 1, 0.95], true)
    .ball([0, 1.7, -0.03], 0.44, '#FF8A1F', [1.08, 0.55, 1.05], true).ball([0.22, 1.92, 0.12], 0.16, '#FFB04D').ball([-0.4, 0.88, 0.1], 0.11, '#D9A06B').ball([0.4, 0.88, 0.1], 0.11, '#D9A06B')
    .stick([-0.16, 1.05, 0], [-0.4, 0.88, 0.08], 0.09, '#FFFFFF').stick([0.16, 1.05, 0], [0.4, 0.88, 0.08], 0.09, '#FFFFFF').box([0.02, 0.95, 0.24], [0.14, 0.55, 0.06], '#E2583E', [0, 0, 0.15])
    .done();
  const walker = character(walkerBody, 1.42, 0.42, 0.62, 2.3);
  const legs = [-0.15, 0.15].map((x) => {
    const leg = new THREE.Mesh(new Shapes().tube([0, -0.2, 0], 0.09, 0.08, 0.42, '#EDE4D3', 6).ball([0, -0.42, 0.06], 0.11, '#7C4A2D', [1, 0.7, 1.5]).done(), painted);
    leg.position.set(x, 0.46, 0);
    walker.body.add(leg);
    return leg;
  });
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), new THREE.MeshBasicMaterial({ color: '#FFE58A' }));
  lantern.position.set(0.44, 0.7, 0.15);
  walker.body.add(lantern);
  tapBall(walker.group, { kind: 'farmer' }, 0.95, 1.05);
  scene.add(walker.group);
  const track = field.map(([x, z]): P => {
    const d = Math.hypot(x, z) || 1;
    return [x * (1 + 0.8 / d), z * (1 + 0.8 / d)];
  });
  const trackSides = track.map(([ax, az], i) => {
    const [bx, bz] = track[(i + 1) % track.length];
    return Math.hypot(bx - ax, bz - az);
  });
  const trackLength = trackSides.reduce((a, b) => a + b, 0);

  // ---------- crops
  const wind = { uPhase: { value: 0 }, uWind: { value: 0.05 } };
  const swaying = <T extends THREE.Material>(material: T): T => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, wind);
      shader.vertexShader = `uniform float uPhase;\nuniform float uWind;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float sway = sin(uPhase + instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.5);
          transformed.x += (sway + 0.4) * uWind * position.y * position.y;
          transformed.z += sway * uWind * 0.5 * position.y * position.y;
        #endif`
      );
    };
    return material;
  };
  const leafy = swaying(toon({ vertexColors: true }));
  const leafyInk = swaying(new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }));

  let crops = new THREE.Group();
  let characters = new Map<number, Character & { thirsty: boolean; badge?: THREE.Sprite }>();
  let cropTaps: THREE.Object3D[] = [];
  let built = '';
  scene.add(crops);

  const free = (root: THREE.Object3D) => {
    const keep = new Set<unknown>([painted, ink, leafy, leafyInk, glowing, steps, umbrellaShape, umbrellaInk, ...faces.values()]);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry && !keep.has(mesh.geometry)) mesh.geometry.dispose();
      for (const m of [mesh.material].flat().filter((x) => x && !keep.has(x)) as (THREE.Material & { map?: THREE.Texture | null })[]) {
        if (m.map && !keep.has(m.map)) m.map.dispose();
        m.dispose();
      }
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    });
  };

  const setPlots = (plots: WorldPlot[]) => {
    const key = JSON.stringify(plots.map((p) => [p.id, p.cropId, p.growth.phase, Math.round(p.growth.part * 40), p.thirsty, p.badge, p.sign, p.border.length]));
    if (key === built) return;
    built = key;
    scene.remove(crops);
    free(crops);
    crops = new THREE.Group();
    cropTaps = [];
    characters = new Map();

    const areas = plots.map((p) => p.border.map(place));
    // Drawn plots lie on top of a crop that grows on the whole farm
    const drawn = farm.land.map((l) => ({ id: l.id, area: l.border.map(place) })).filter((l) => l.area.length > 2);
    const usedAreas = areas.filter((a) => a.length > 2);
    const wholeFarm = plots.some((p) => p.border === farm.border);
    drawn.forEach(({ id, area }) => {
      const [mx, mz] = middleOf(area);
      if (wholeFarm || usedAreas.some((a) => Math.hypot(middleOf(a)[0] - mx, middleOf(a)[1] - mz) < 0.01)) return;
      const mesh = slab(shrink(area), '#9CCB6E', 0.16);
      mesh.userData.tap = { kind: 'land', plotId: id } satisfies Tap;
      cropTaps.push(mesh);
      crops.add(mesh);
    });

    const most = MOST_PLANTS / Math.max(1, plots.length);
    plots.forEach((plot, n) => {
      const area = areas[n];
      if (area.length < 3) return;
      const others = plot.border === farm.border ? areas.filter((_, i) => i !== n && plots[i].border !== farm.border) : [];
      const angle = sideAngle(area);
      const soil = slab(shrink(area), farm.soil, plot.border === farm.border ? 0.14 : 0.2, furrows(angle));
      soil.userData.tap = { kind: 'crop', id: plot.id } satisfies Tap;
      cropTaps.push(soil);
      crops.add(soil);

      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [mx, mz] = middleOf(area);
      const layout = (gap: number): P[] => {
        const found: P[] = [];
        const reach = Math.ceil(FARM_SIZE / gap);
        for (let i = -reach; i <= reach; i++) {
          for (let k = -reach; k <= reach; k++) {
            const [u, v] = [i * gap, k * gap * 1.15];
            const p: P = [mx + u * cos - v * sin, mz + u * sin + v * cos];
            if (inside(p, area) && toBorder(p, area) > 0.5 && !others.some((o) => inside(p, o) || toBorder(p, o) < 0.4)) found.push(p);
          }
        }
        return found;
      };
      let gap = plot.cropId === 'wheat' ? 0.75 : 1;
      let at = layout(gap);
      if (at.length > most) at = layout((gap *= Math.sqrt(at.length / most)));
      at = at.slice(0, Math.ceil(most));
      if (!at.length) at = [[mx, mz]];
      const spot = at.reduce((a, b) => (Math.hypot(b[0] - mx, b[1] - mz) < Math.hypot(a[0] - mx, a[1] - mz) ? b : a));
      const stands = at.filter((p) => Math.hypot(p[0] - spot[0], p[1] - spot[1]) > 1.2 && !taken.some((w) => Math.hypot(p[0] - w[0], p[1] - w[1]) < 1.2));

      const shape = plantShape(plot.cropId, plot.growth);
      if (shape && stands.length) {
        const big = Math.min(1.7, Math.max(1, gap / (plot.cropId === 'wheat' ? 0.65 : 0.85)));
        const dummy = new THREE.Object3D();
        const pair = [new THREE.InstancedMesh(shape, leafy, stands.length), new THREE.InstancedMesh(inkOf(shape, 0.028), leafyInk, stands.length)];
        stands.forEach(([x, z], i) => {
          const s = big * (0.88 + chance(i + n * 50) * 0.24);
          dummy.position.set(x, 0.2, z);
          dummy.rotation.set(plot.thirsty ? 0.45 : 0, chance(i * 3 + 1) * 6.3, plot.thirsty ? 0.4 : 0);
          dummy.scale.set(s, plot.thirsty ? s * 0.78 : s, s);
          dummy.updateMatrix();
          for (const mesh of pair) mesh.setMatrixAt(i, dummy.matrix);
          pair[0].setColorAt(i, new THREE.Color(plot.thirsty ? '#E9D78A' : '#FFFFFF'));
        });
        for (const mesh of pair) {
          mesh.frustumCulled = false;
          crops.add(mesh);
        }
      }

      const { body, faceY, faceZ, faceSize } = characterShape(plot.cropId);
      const who = Object.assign(character(body, faceY, faceZ, faceSize, 2.15), { thirsty: plot.thirsty, badge: undefined as THREE.Sprite | undefined });
      who.phase += n * 1.7;
      who.group.position.set(spot[0], 0.3, spot[1]);
      who.group.scale.setScalar(1.4);
      tapBall(who.group, { kind: 'crop', id: plot.id }, 1, 0.9);
      cropTaps.push(taps.pop()!);
      if (plot.badge) {
        const badge = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(plot.badge).texture, depthTest: false }));
        badge.scale.setScalar(0.85);
        badge.renderOrder = 5;
        who.group.add(badge);
        who.badge = badge;
      }
      if (plot.sign) {
        const sign = signTexture('text', plot.sign);
        const board = new THREE.Sprite(new THREE.SpriteMaterial({ map: sign.texture, depthTest: false }));
        board.scale.set(0.5 * sign.wide, 0.5, 1);
        board.position.y = -0.25;
        board.center.set(0.5, 1);
        board.renderOrder = 4;
        who.group.add(board);
      }
      characters.set(plot.id, who);
      crops.add(who.group);
    });
    scene.add(crops);
  };

  // ---------- sky
  const soft = new THREE.HemisphereLight('#ffffff', '#9BBF8A', 1.6);
  const sunLight = new THREE.DirectionalLight('#FFF4D6', 2.2);
  scene.add(soft, sunLight);
  const sun = character(new Shapes().ball([0, 0, 0], 1, '#FFC933', [1, 1, 1], true).done(), 0, 1.02, 1.5, 9, glowing);
  for (let i = 0; i < 10; i++) {
    const ray = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 6), new THREE.MeshBasicMaterial({ color: '#FFB020' }));
    ray.position.set(Math.cos(i * 0.628) * 1.42, Math.sin(i * 0.628) * 1.42, -0.1);
    ray.rotation.z = i * 0.628 - Math.PI / 2;
    sun.body.add(ray);
  }
  const moon = character(new Shapes().ball([0, 0, 0], 0.95, '#FFF6C9', [1, 1, 1], true).ball([0.5, 0.45, 0.62], 0.16, '#EADFA0', [1, 1, 0.4]).ball([-0.55, -0.42, 0.6], 0.12, '#EADFA0', [1, 1, 0.4]).done(), 0, 0.97, 1.3, 9, glowing);
  setMood(moon, 'sleep');
  for (const light of [sun, moon]) {
    tapBall(light.group, { kind: 'sky' }, 1.4, 0);
    scene.add(light.group);
  }

  const cloudWhite = toon({ color: '#FFFFFF' });
  const puff = new Shapes().ball([0, 0, 0], 0.9, '#fff', [1.2, 0.8, 1], true).ball([0.95, -0.12, 0.1], 0.65, '#fff', [1.2, 0.8, 1], true).ball([-0.95, -0.15, 0], 0.7, '#fff', [1.2, 0.8, 1], true).ball([0.3, 0.42, -0.1], 0.65, '#fff', [1, 1, 1], true).done();
  const clouds = [...Array(7)].map((_, i) => {
    const cloud = new THREE.Mesh(puff, cloudWhite);
    cloud.position.set((chance(i + 1) * 2 - 1) * R * 0.8, 5.6 + chance(i + 9) * 1.4, (chance(i + 20) * 1.4 - 1) * R * 0.8);
    cloud.scale.setScalar(0.01);
    tapBall(cloud, { kind: 'sky' }, 1.3, 0);
    scene.add(cloud);
    return cloud;
  });

  const DROPS = 420;
  const drops = [...Array(DROPS)].map((_, i) => {
    const a = chance(i) * Math.PI * 2;
    const r = Math.sqrt(chance(i + 0.5)) * R * 0.97;
    return [Math.cos(a) * r, chance(i + 0.25) * 7, Math.sin(a) * r];
  });
  const rainLines = new THREE.BufferGeometry();
  rainLines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROPS * 6), 3).setUsage(THREE.DynamicDrawUsage));
  const rain = new THREE.LineSegments(rainLines, new THREE.LineBasicMaterial({ color: '#8FD3FF', transparent: true, opacity: 0.85 }));
  rain.frustumCulled = false;
  scene.add(rain);

  const bolt = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([[0.3, 3], [-0.7, 1.2], [-0.1, 1.2], [-0.5, -1], [0.8, 1.6], [0.15, 1.6], [0.8, 3]].map(([x, y]) => new THREE.Vector2(x, y)))), new THREE.MeshBasicMaterial({ color: '#FFE34D', side: THREE.DoubleSide }));
  bolt.visible = false;
  scene.add(bolt);

  const points = (count: number, color: string, size: number, spot: (i: number) => [number, number, number]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...Array(count)].flatMap((_, i) => spot(i))), 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ color, size, transparent: true, sizeAttenuation: true }));
    scene.add(p);
    return p;
  };
  const stars = points(70, '#FFFFFF', 0.22, (i) => {
    const a = chance(i + 2) * Math.PI * 2;
    return [Math.cos(a) * R * (1 + chance(i) * 0.5), 3 + chance(i + 5) * 9, Math.sin(a) * R * (1 + chance(i + 7) * 0.5)];
  });
  const fireflies = points(26, '#FDF58A', 0.2, (i) => [(chance(i) * 2 - 1) * R * 0.7, 0.9 + chance(i + 4) * 1.6, (chance(i + 11) * 2 - 1) * R * 0.7]);

  const leafMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 5, 3).scale(1, 0.25, 0.6), toon({ color: '#A7D65C' }), 14);
  leafMesh.frustumCulled = false;
  scene.add(leafMesh);

  const bits = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.2), new THREE.MeshBasicMaterial(), 70);
  bits.frustumCulled = false;
  bits.visible = false;
  scene.add(bits);
  let party: { kind: 'water' | 'work'; start: number } | null = null;

  let sky: WorldSky = { hour: 10, rain: 0, cloud: 0.2, windKmh: 6, storm: false, hot: false };
  const isNight = () => sky.hour < 5.5 || sky.hour >= 19.5;
  const setSky = (next: WorldSky) => {
    sky = next;
  };

  // ---------- looking around
  let yaw = 0.5;
  let pitch = 0.5;
  let zoom = 1;
  let spin = 0;
  let freeLook = false;
  let touched = false;
  let talking: number | 'farmer' | null = null;
  const look = new THREE.Vector3(0, 1.4, 0);
  const lookWanted = new THREE.Vector3(0, 1.4, 0);
  let near = 1;
  const fingers = new Map<number, { x: number; y: number }>();
  let pressed: { x: number; y: number; at: number } | null = null;
  let pinch = 0;

  const ray = new THREE.Raycaster();
  const onDown = (e: PointerEvent) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pressed = fingers.size === 1 ? { x: e.clientX, y: e.clientY, at: e.timeStamp } : null;
    pinch = 0;
    spin = 0;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2 && freeLook) {
      const [a, b] = [...fingers.values()];
      const wide = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoom = Math.min(2.6, Math.max(0.75, (zoom * wide) / pinch));
      pinch = wide;
      return;
    }
    touched = true;
    yaw -= dx * 0.009;
    spin = -dx * 0.009;
    if (freeLook) pitch = Math.min(1.25, Math.max(0.2, pitch + dy * 0.006));
  };
  const onUp = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    if (!pressed || Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > TAP_PX || e.timeStamp - pressed.at > TAP_MS) return;
    pressed = null;
    const box = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2), camera);
    const hits = ray.intersectObjects([...taps, ...cropTaps], false).filter((h) => {
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (!o.visible) return false;
      return h.object.getWorldScale(new THREE.Vector3()).x > 0.1; // clouds that are not there
    });
    // A character counts before the ground in front of it
    const hit = hits.find((h) => ['crop', 'farmer'].includes(h.object.userData.tap.kind) && h.object.position.y > 0) ?? hits[0];
    if (hit) on.tap(hit.object.userData.tap, ((e.clientX - box.left) / box.width) * 100);
  };
  const onCancel = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    pressed = null;
  };
  const onWheel = (e: WheelEvent) => {
    if (!freeLook) return;
    e.preventDefault();
    zoom = Math.min(2.6, Math.max(0.75, zoom * (1 - e.deltaY * 0.001)));
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onCancel);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('webglcontextlost', on.fail);

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = holder;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const watchSize = new ResizeObserver(resize);
  watchSize.observe(holder);
  resize();

  // ---------- every picture
  const colors = { day: new THREE.Color('#FFF4D6'), low: new THREE.Color('#FFB36B'), night: new THREE.Color('#8FA8FF'), grey: new THREE.Color('#C7D2DE') };
  const cloudColors = { fair: new THREE.Color('#FFFFFF'), rain: new THREE.Color('#8C9BB0'), night: new THREE.Color('#8794BE') };
  const wanted = new THREE.Color();
  const dummy = new THREE.Object3D();
  const quiet = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let walked = 0;
  let time = 0;
  let brightness = 1;

  const pose = (c: Character, idle: Mood, now: number, name: number | 'farmer' | null, hops: boolean) => {
    const talks = name !== null && talking === name;
    if (party) setMood(c, 'happy');
    else if (talks) setMood(c, Math.sin(now * 14) > 0 ? 'talk' : idle === 'sleep' ? 'open' : idle);
    else setMood(c, idle === 'open' && (now + c.phase) % 3.6 < 0.14 ? 'blink' : idle);
    c.umbrella.visible = sky.rain > 0;
    if (!hops || quiet) return;
    const jump = party ? Math.abs(Math.sin(now * 7 + c.phase)) * 0.7 : talks ? Math.abs(Math.sin(now * 6)) * 0.22 : 0;
    const breath = Math.sin(now * (idle === 'sleep' ? 1.4 : 2.6) + c.phase) * 0.035;
    c.body.position.y = jump;
    c.body.scale.set(1 - breath, 1 + breath, 1 - breath);
    c.body.rotation.z = idle === 'sad' ? Math.sin(now * 1.5) * 0.05 : Math.sin(now * 1.8 + c.phase) * (0.04 + Math.min(0.12, sky.windKmh / 400));
  };

  const draw = (dt: number) => {
    time += dt;
    const now = time;
    const night = isNight();
    const ease = Math.min(1, dt * 3);

    // camera
    if (!fingers.size) {
      yaw += spin;
      spin *= 0.92;
      if (!touched && !quiet) yaw = 0.5 + Math.sin(now * 0.16) * 0.55; // slowly shows the farm from both sides
    }
    const focus = talking === 'farmer' ? walker.group : talking !== null ? characters.get(talking)?.group : null;
    lookWanted.set(0, freeLook ? 0.9 : 1.5, 0);
    if (focus) lookWanted.set(focus.position.x * 0.75, 1.5, focus.position.z * 0.75);
    look.lerp(lookWanted, ease);
    near += ((focus ? 0.72 : 1) - near) * ease;
    const half = Math.tan((camera.fov * Math.PI) / 360);
    const distance = (Math.max((R * (freeLook ? 0.92 : 1)) / (half * camera.aspect), (R * 0.84) / half) / zoom) * near;
    camera.position.set(look.x + distance * Math.cos(pitch) * Math.sin(yaw), look.y + distance * Math.sin(pitch), look.z + distance * Math.cos(pitch) * Math.cos(yaw));
    camera.lookAt(look);
    const facing = (o: THREE.Object3D) => Math.atan2(camera.position.x - o.position.x, camera.position.z - o.position.z);

    // sun, moon and light: up in the east, down in the west
    const day = (sky.hour - 5.5) / 14;
    const arc = (k: number, o: THREE.Object3D) => o.position.set(Math.cos(Math.PI * k) * R * 0.68, 4 + Math.sin(Math.PI * k) * 3.6, -R * 0.55);
    sun.group.visible = !night && sky.rain < 2;
    moon.group.visible = night;
    arc(Math.min(0.96, Math.max(0.04, day)), sun.group);
    arc(((sky.hour + 4.5) % 24) / 10, moon.group);
    for (const c of [sun, moon]) {
      c.group.lookAt(camera.position);
      c.umbrella.visible = false;
    }
    setMood(sun, sky.hot ? 'cool' : party ? 'happy' : (now + 1) % 4.4 < 0.14 ? 'blink' : 'open');
    const low = !night && (day < 0.14 || day > 0.86);
    sunLight.position.set(night ? 6 : Math.cos(Math.PI * day) * 14, night ? 12 : 5 + Math.sin(Math.PI * day) * 12, 7);
    sunLight.color.lerp(night ? colors.night : sky.rain ? colors.grey : low ? colors.low : colors.day, ease);
    const flash = sky.storm && now % 5 < 0.22;
    brightness += ((night ? 0.42 : sky.rain ? 0.72 : 1) - brightness) * ease;
    sunLight.intensity = 2.3 * brightness;
    soft.intensity = 1.55 * brightness + (flash ? 0.7 : 0);
    lamp.color.set(night ? '#FFE07A' : '#7DB7DD');
    lantern.visible = night;
    bolt.visible = flash;
    if (flash) {
      const k = Math.floor(now / 5);
      bolt.position.set((chance(k) - 0.5) * R, 3.6, -R * 0.5 + (chance(k + 1) - 0.5) * 4);
      bolt.rotation.y = facing(bolt);
    }

    // clouds, rain, leaves in the wind
    const count = Math.round(Math.max(sky.cloud, sky.rain ? 0.8 : 0, sky.storm ? 1 : 0) * clouds.length);
    wanted.copy(sky.rain || sky.storm ? cloudColors.rain : night ? cloudColors.night : cloudColors.fair);
    cloudWhite.color.lerp(wanted, ease);
    clouds.forEach((cloud, i) => {
      const s = i < count ? 0.6 + chance(i + 30) * 0.35 : 0.01;
      cloud.scale.lerp(dummy.scale.set(s, s, s), ease);
      cloud.position.x += dt * (0.12 + sky.windKmh * 0.02);
      if (cloud.position.x > R * 1.05) cloud.position.x = -R * 1.05;
    });
    rain.visible = sky.rain > 0;
    if (rain.visible) {
      const at = rainLines.getAttribute('position') as THREE.BufferAttribute;
      const shown = sky.rain === 2 ? DROPS : DROPS / 2.4;
      const lean = Math.min(0.25, sky.windKmh / 160);
      drops.forEach((d, i) => {
        d[1] -= dt * 11;
        if (d[1] < 0) d[1] += 7;
        const y = i < shown ? d[1] : -90;
        at.setXYZ(i * 2, d[0] + d[1] * -lean, y, d[2]);
        at.setXYZ(i * 2 + 1, d[0] + (d[1] + 0.5) * -lean, y + 0.5, d[2]);
      });
      at.needsUpdate = true;
    }
    leafMesh.visible = sky.windKmh >= 18;
    if (leafMesh.visible) {
      for (let i = 0; i < 14; i++) {
        const k = (now * (0.1 + sky.windKmh * 0.004) + chance(i)) % 1;
        dummy.position.set((k * 2 - 1) * R, 1 + chance(i + 8) * 3.5 + Math.sin(now * 3 + i) * 0.4, (chance(i + 16) * 2 - 1) * R * 0.8);
        dummy.rotation.set(now * 4 + i, now * 3, i);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        leafMesh.setMatrixAt(i, dummy.matrix);
      }
      leafMesh.instanceMatrix.needsUpdate = true;
    }
    wind.uPhase.value += dt * (1.6 + sky.windKmh * 0.09);
    wind.uWind.value = quiet ? 0 : 0.05 + Math.min(0.3, sky.windKmh * 0.006);
    stars.visible = night && !sky.rain;
    (stars.material as THREE.PointsMaterial).opacity = 0.65 + Math.sin(now * 2) * 0.3;
    fireflies.visible = night && !sky.rain;
    fireflies.position.set(Math.sin(now * 0.6) * 0.6, Math.sin(now * 1.1) * 0.3, Math.cos(now * 0.5) * 0.6);
    ripples.forEach((r, i) => {
      const k = (now * 0.45 + i * 0.3) % 1;
      r.scale.setScalar(0.4 + k * 1.6);
    });

    // characters
    const idle: Mood = night ? 'sleep' : sky.hot ? 'cool' : 'open';
    for (const [id, c] of characters) {
      c.group.rotation.y = facing(c.group);
      pose(c, c.thirsty ? 'sad' : idle, now, id, true);
      if (c.badge) c.badge.position.y = 2.5 + Math.abs(Math.sin(now * 3)) * 0.28 + (sky.rain ? 0.75 : 0);
    }
    const stops = talking === 'farmer' || !!party;
    if (!stops && !quiet) walked = (walked + dt * 1.05) % trackLength;
    let along = walked;
    let side = 0;
    while (side < trackSides.length - 1 && along > trackSides[side]) along -= trackSides[side++];
    const [ax, az] = track[side];
    const [bx, bz] = track[(side + 1) % track.length];
    const k = along / (trackSides[side] || 1);
    walker.group.position.set(ax + (bx - ax) * k, 0, az + (bz - az) * k);
    walker.group.rotation.y = stops ? facing(walker.group) : Math.atan2(bx - ax, bz - az);
    pose(walker, sky.hot ? 'cool' : 'open', now, 'farmer', stops);
    if (!stops) walker.body.position.y = Math.abs(Math.sin(now * 6)) * 0.06;
    legs.forEach((leg, i) => (leg.rotation.x = stops || quiet ? 0 : Math.sin(now * 6 + i * Math.PI) * 0.6));

    // water or stars when a job is finished
    if (party) {
      const age = now - party.start;
      bits.visible = age < 3.2;
      for (let i = 0; i < bits.count; i++) {
        const k = (age * 0.8 + chance(i)) % 1;
        const a = chance(i + 40) * Math.PI * 2;
        const r = Math.sqrt(chance(i + 60)) * (R - EDGE) * 0.8;
        dummy.position.set(Math.cos(a) * r, party.kind === 'water' ? 6 * (1 - k) + 0.4 : 0.5 + k * 5, Math.sin(a) * r);
        dummy.rotation.set(0, now * 3 + i, 0);
        dummy.scale.set(1, party.kind === 'water' ? 1.7 : 1, 1).multiplyScalar(Math.sin(Math.PI * k) * 1.1 + 0.05);
        dummy.updateMatrix();
        bits.setMatrixAt(i, dummy.matrix);
      }
      bits.instanceMatrix.needsUpdate = true;
      if (age > 3.2) party = null;
    } else bits.visible = false;

    renderer.render(scene, camera);
  };

  // Stands still when nobody can see it. A phone that cannot keep up gets the simple picture instead.
  let onScreen = true;
  const watchView = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting));
  watchView.observe(holder);
  let frame = 0;
  let last = 0;
  let measured: number[] | null = [];
  const loop = (at: number) => {
    frame = requestAnimationFrame(loop);
    const gone = at - last;
    if (!onScreen || document.hidden || gone < FRAME_MS - 4) return;
    last = at;
    draw(Math.min(gone, 100) / 1000);
    if (!measured) return;
    measured.push(gone);
    if (measured.length < 45) return;
    const middle = measured.slice(10).sort((a, b) => a - b)[17]; // the first pictures are always slow
    measured = null;
    if (middle > SLOW_FRAME_MS) on.slow();
  };
  frame = requestAnimationFrame(loop);

  return {
    setPlots,
    setSky,
    setFree(next) {
      freeLook = next;
      canvas.style.touchAction = next ? 'none' : 'pan-y';
      zoom = 1;
      pitch = 0.5;
    },
    setTalking(who) {
      talking = who;
    },
    cheer(kind) {
      party = { kind, start: time };
      for (let i = 0; i < bits.count; i++) bits.setColorAt(i, new THREE.Color(kind === 'water' ? '#4CC2F1' : i % 2 ? '#FFD93D' : '#FF7AA8'));
      if (bits.instanceColor) bits.instanceColor.needsUpdate = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      watchSize.disconnect();
      watchView.disconnect();
      canvas.removeEventListener('webglcontextlost', on.fail);
      free(scene);
      for (const x of [painted, ink, leafy, leafyInk, glowing, steps, umbrellaShape, umbrellaInk, ...faces.values()]) x.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
