// Deterministic map definitions shared by server (collision) and client (rendering).
import type { MapId } from './constants';

export type BoxKind = 'rock' | 'wood' | 'stone' | 'roof' | 'trunk' | 'pad' | 'platform' | 'wall';

export interface Box {
  x: number; y: number; z: number; // center
  w: number; h: number; d: number; // full sizes
  kind: BoxKind;
}

export interface Tree { x: number; z: number; s: number }

export interface MapDef {
  id: MapId;
  name: string;
  half: number; // playable half-extent (square)
  ground: boolean;
  killY: number;
  boxes: Box[];
  trees: Tree[];
  weaponSpawns: [number, number, number][];
  spawns: [number, number, number][];
  water?: { x: number; z: number; w: number; d: number };
  paths?: [number, number, number, number][]; // visual dirt paths (terrain colouring)
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const B = (x: number, y: number, z: number, w: number, h: number, d: number, kind: BoxKind): Box => ({ x, y, z, w, h, d, kind });

function house(boxes: Box[], x: number, z: number, w: number, d: number, floors: number) {
  const h = 3.2 * floors;
  boxes.push(B(x, h / 2, z, w, h, d, 'stone'));
  boxes.push(B(x, h + 0.25, z, w + 0.8, 0.5, d + 0.8, 'roof'));
  // stairs-ish crates leading up so roofs are reachable
  boxes.push(B(x + w / 2 + 0.9, 0.6, z, 1.6, 1.2, 1.6, 'wood'));
  if (floors > 1) boxes.push(B(x + w / 2 + 0.9, 2.2, z + 1.6, 1.6, 1.0, 1.6, 'wood'));
}

function buildValley(): MapDef {
  const r = rng(1337);
  const boxes: Box[] = [];
  const trees: Tree[] = [];
  const half = 110;
  const RIVER_X = 42;

  // --- central plaza: raised stage ringed by pillars ---
  boxes.push(B(0, 0.5, 0, 12, 1, 12, 'stone'));
  boxes.push(B(0, 1.25, 0, 6, 0.5, 6, 'stone'));
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    boxes.push(B(Math.cos(ang) * 11, 2.5, Math.sin(ang) * 11, 1.2, 5, 1.2, 'stone'));
  }

  // --- river (north-south) with four bridges ---
  const water = { x: RIVER_X, z: 0, w: 9, d: half * 2 };
  for (const bz of [-70, -24, 24, 72]) {
    boxes.push(B(RIVER_X, 1.2, bz, 11, 0.4, 3.6, 'wood'));
    boxes.push(B(RIVER_X - 5, 0.6, bz, 1.5, 1.2, 3.6, 'wood'));
    boxes.push(B(RIVER_X + 5, 0.6, bz, 1.5, 1.2, 3.6, 'wood'));
  }

  // --- west village ---
  house(boxes, -34, -24, 6, 6, 1);
  house(boxes, -48, -8, 7, 6, 2);
  house(boxes, -32, 12, 6, 7, 1);
  house(boxes, -54, 22, 6, 6, 2);
  house(boxes, -22, 36, 6, 6, 1);
  house(boxes, -62, -26, 6, 6, 1);
  boxes.push(B(-44, 0.4, 6, 3, 0.8, 3, 'stone')); // well
  // --- east town across the river ---
  house(boxes, 70, -40, 7, 6, 2);
  house(boxes, 84, -22, 6, 6, 1);
  house(boxes, 66, -8, 6, 7, 1);
  house(boxes, 88, 4, 7, 6, 2);
  house(boxes, 72, 20, 6, 6, 1);
  boxes.push(B(78, 0.5, -10, 8, 1, 8, 'stone')); // market square

  // --- hill fort (south-west): terraced mound, curtain walls, corner towers ---
  const FX = -62, FZ = -72;
  for (let s2 = 0; s2 < 2; s2++) boxes.push(B(FX, 0.75 + s2 * 1.5, FZ, 30 - s2 * 6, 1.5, 26 - s2 * 6, 'rock'));
  const ftop = 3;
  const wallH = 3;
  boxes.push(B(FX, ftop + wallH / 2, FZ - 9.5, 7, wallH, 1, 'wall'));
  boxes.push(B(FX - 8, ftop + wallH / 2, FZ - 9.5, 4, wallH, 1, 'wall'));
  boxes.push(B(FX + 8, ftop + wallH / 2, FZ - 9.5, 4, wallH, 1, 'wall'));
  boxes.push(B(FX, ftop + wallH / 2, FZ + 9.5, 7, wallH, 1, 'wall'));
  boxes.push(B(FX - 11.5, ftop + wallH / 2, FZ, 1, wallH, 12, 'wall'));
  boxes.push(B(FX + 11.5, ftop + wallH / 2, FZ, 1, wallH, 12, 'wall'));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) boxes.push(B(FX + sx * 11.5, ftop + 3.5, FZ + sz * 9.5, 3, 7, 3, 'stone'));
  // ramps (stepped crates) up the mound
  for (let s2 = 0; s2 < 3; s2++) boxes.push(B(FX + 16 + s2 * 1.6, 0.5 + (2 - s2) * 0.9, FZ, 1.6, 1 + (2 - s2) * 1.8, 3, 'wood'));

  // --- terraced hills ---
  const hill = (cx: number, cz: number, rad: number, steps: number) => {
    for (let s2 = 0; s2 < steps; s2++) {
      const size = rad * 2 * (1 - s2 / (steps + 0.5));
      boxes.push(B(cx, 0.75 + s2 * 1.5, cz, size, 1.5, size * 0.85, 'rock'));
    }
  };
  hill(78, -78, 12, 4);
  hill(74, 62, 10, 3);
  hill(-8, -82, 11, 3);
  hill(10, 84, 12, 4);
  hill(-88, 52, 9, 3);
  hill(-90, -10, 8, 2);

  // --- watchtowers ---
  const tower = (tx: number, tz: number) => {
    boxes.push(B(tx, 4, tz, 4, 8, 4, 'stone'));
    boxes.push(B(tx, 8.3, tz, 6, 0.6, 6, 'wood'));
    for (let s2 = 0; s2 < 6; s2++) boxes.push(B(tx + 3.5, 0.6 + s2 * 1.3, tz - 4 + s2 * 1.3, 2, 0.5, 1.4, 'wood'));
  };
  tower(-80, 80);
  tower(92, 88);
  tower(24, -52);

  // --- scattered rocks ---
  const clear = (x: number, z: number, m: number) => !boxes.some((b) => Math.abs(b.x - x) < b.w / 2 + m && Math.abs(b.z - z) < b.d / 2 + m);
  for (let i = 0; i < 70; i++) {
    const x = (r() * 2 - 1) * (half - 6);
    const z = (r() * 2 - 1) * (half - 6);
    if (Math.hypot(x, z) < 16 || Math.abs(x - RIVER_X) < 7 || !clear(x, z, 2)) continue;
    const s = 1 + r() * 2.4;
    boxes.push(B(x, s / 2, z, s * 1.3, s, s, 'rock'));
  }
  // --- trees (trunk collider only), denser in groves ---
  const groves = [[-20, 70], [20, -80], [-95, -50], [95, -55], [60, 95], [-60, 95], [-90, 20], [10, 40], [-20, -45]];
  for (let i = 0; i < 260; i++) {
    let x: number, z: number;
    if (i % 3 === 0) { x = (r() * 2 - 1) * (half - 3); z = (r() * 2 - 1) * (half - 3); }
    else { const g = groves[i % groves.length]; x = g[0] + (r() - 0.5) * 26; z = g[1] + (r() - 0.5) * 26; }
    if (Math.abs(x) > half - 3 || Math.abs(z) > half - 3) continue;
    if (Math.hypot(x, z) < 15 || Math.abs(x - RIVER_X) < 7 || !clear(x, z, 2)) continue;
    const s = 0.8 + r() * 0.7;
    trees.push({ x, z, s });
    boxes.push(B(x, 1.5 * s, z, 0.6 * s, 3 * s, 0.6 * s, 'trunk'));
  }

  const weaponSpawns: [number, number, number][] = [
    [0, 1.9, 0], [8, 0.5, 8], [-8, 0.5, -8],
    [-34, 3.7, -24], [-48, 6.9, -8], [-32, 3.7, 12], [-54, 6.9, 22], [-22, 3.7, 36], [-44, 1.3, 6],
    [70, 6.9, -40], [66, 3.7, -8], [88, 6.9, 4], [78, 1.5, -10], [72, 3.7, 20],
    [FX, ftop + 0.5, FZ], [FX - 6, ftop + 0.5, FZ + 4], [FX + 11.5, ftop + 7.5, FZ - 9.5],
    [RIVER_X, 1.9, -70], [RIVER_X, 1.9, -24], [RIVER_X, 1.9, 24], [RIVER_X, 1.9, 72],
    [78, 6.5, -78], [74, 5, 62], [-8, 5, -82], [10, 6.5, 84], [-88, 5, 52],
    [-80, 9, 80], [92, 9, 88], [24, 9, -52],
    [20, 0.5, -30], [-15, 0.5, 60], [55, 0.5, 45], [-70, 0.5, 0], [10, 0.5, 100], [100, 0.5, -60], [-100, 0.5, -90],
  ];
  const spawns: [number, number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2 + 0.1;
    let sx = Math.cos(ang) * 88, sz = Math.sin(ang) * 88;
    if (Math.abs(sx - RIVER_X) < 7) sx += 9;
    spawns.push([sx, 1, sz]);
  }
  const paths: [number, number, number, number][] = [
    [0, 0, -34, -24], [0, 0, -32, 12], [-34, -24, -48, -8], [-32, 12, -54, 22], [-32, 12, -22, 36], [-34, -24, -62, -26],
    [0, 0, RIVER_X - 6, -24], [0, 0, RIVER_X - 6, 24], [RIVER_X + 6, -24, 70, -40], [RIVER_X + 6, 24, 72, 20], [70, -40, 84, -22], [66, -8, 88, 4], [72, 20, 66, -8],
    [-34, -24, FX + 18, FZ], [0, 0, 24, -52], [RIVER_X - 6, -70, 24, -52], [RIVER_X + 6, 72, 74, 62], [0, 0, 10, 70], [-22, 36, -80, 80], [RIVER_X + 6, -70, 78, -78],
  ];
  return { id: 'valley', name: 'Green Valley', half, ground: true, killY: -30, boxes, trees, weaponSpawns, spawns, water, paths };
}

function buildSky(): MapDef {
  const boxes: Box[] = [];
  // Main hexagon-ish center platform
  boxes.push(B(0, -0.5, 0, 22, 1, 22, 'platform'));
  // Ring of satellite platforms
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const x = Math.cos(ang) * 21, z = Math.sin(ang) * 21;
    boxes.push(B(x, 1.5 + (i % 2) * 1.5, z, 8, 1, 8, 'platform'));
    // jump pads near the edge of the center facing out
    boxes.push(B(Math.cos(ang) * 9, 0.1, Math.sin(ang) * 9, 1.6, 0.2, 1.6, 'pad'));
    // jump pads on the satellites bringing you back
    boxes.push(B(Math.cos(ang) * 23, 2.1 + (i % 2) * 1.5, Math.sin(ang) * 23, 1.6, 0.2, 1.6, 'pad'));
  }
  // Pillars in the middle for cover / wall jumps
  boxes.push(B(5, 2, 5, 1.4, 4, 1.4, 'stone'));
  boxes.push(B(-5, 2, -5, 1.4, 4, 1.4, 'stone'));
  boxes.push(B(-5, 2, 5, 1.4, 4, 1.4, 'stone'));
  boxes.push(B(5, 2, -5, 1.4, 4, 1.4, 'stone'));
  boxes.push(B(0, 5.2, 0, 6, 0.5, 6, 'platform'));

  const weaponSpawns: [number, number, number][] = [[0, 6, 0], [7, 0.5, 0], [-7, 0.5, 0], [0, 0.5, 7], [0, 0.5, -7]];
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    weaponSpawns.push([Math.cos(ang) * 20, 2.6 + (i % 2) * 1.5, Math.sin(ang) * 20]);
  }
  const spawns: [number, number, number][] = [];
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    spawns.push([Math.cos(ang) * 5.5, 1, Math.sin(ang) * 5.5]);
  }
  return { id: 'sky', name: 'Sky Arena', half: 40, ground: false, killY: -15, boxes, trees: [], weaponSpawns, spawns };
}

function buildDojo(): MapDef {
  const boxes: Box[] = [];
  const trees: Tree[] = [];
  const half = 34;
  // polished training floor (planked deck) with a raised master's dais
  boxes.push(B(0, 0.15, 0, 40, 0.3, 40, 'wood'));
  boxes.push(B(0, 0.8, -15, 8, 1, 4, 'stone'));
  for (let i = 0; i < 3; i++) boxes.push(B(-1.5 + i * 1.5, 0.45, -12.6, 1.2, 0.3, 0.8, 'wood'));
  // four columns for wall-jump practice
  for (const [x, z] of [[-7, -6], [7, -6], [-7, 6], [7, 6]]) boxes.push(B(x, 2.8, z, 1.2, 5, 1.2, 'stone'));
  // practice wall + vault blocks
  boxes.push(B(14, 2.3, 12, 6, 4, 1, 'wall'));
  boxes.push(B(-12, 0.95, 12, 3, 1.3, 2, 'wood'));
  boxes.push(B(-12, 1.6, 15, 3, 2.6, 2, 'wood'));
  // courtyard walls with gates
  const wallH = 3.2;
  for (const s of [-1, 1]) {
    boxes.push(B(-12, 0.3 + wallH / 2, s * 21, 16, wallH, 1, 'wall'));
    boxes.push(B(12, 0.3 + wallH / 2, s * 21, 16, wallH, 1, 'wall'));
    boxes.push(B(s * 21, 0.3 + wallH / 2, -12, 1, wallH, 16, 'wall'));
    boxes.push(B(s * 21, 0.3 + wallH / 2, 12, 1, wallH, 16, 'wall'));
  }
  for (const [x, z] of [[-21, -21], [21, -21], [-21, 21], [21, 21]]) boxes.push(B(x, 3.2, z, 3, 6.4, 3, 'stone'));
  // garden outside the walls
  const r = rng(808);
  for (let i = 0; i < 60; i++) {
    const a = r() * Math.PI * 2, d = 24 + r() * 8;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, s = 0.8 + r() * 0.6;
    if (Math.abs(x) < 3 || Math.abs(z) < 3) continue;
    trees.push({ x, z, s });
    boxes.push(B(x, 1.5 * s, z, 0.6 * s, 3 * s, 0.6 * s, 'trunk'));
  }
  // weapon rack along the west side (one of every weapon)
  const weaponSpawns: [number, number, number][] = [];
  for (let i = 0; i < 18; i++) weaponSpawns.push([-17, 0.3, -13.6 + i * 1.6]);
  // 0: player, 1: master, 2-4: dummies
  const spawns: [number, number, number][] = [[0, 0.3, 9], [0, 1.3, -15], [10, 0.3, -4], [11, 0.3, 0], [10, 0.3, 4]];
  return { id: 'dojo', name: 'Midori Dojo', half, ground: true, killY: -20, boxes, trees, weaponSpawns, spawns };
}

export const MAPS: Record<MapId, MapDef> = { valley: buildValley(), sky: buildSky(), dojo: buildDojo() };
