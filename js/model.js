// Geometry, data and rules for the Hive Seating Planner.

export const TW = 34; // tile half-width in world pixels
export const TH = 17; // tile half-height in world pixels

export const KINDS = ['hq', 'building', 'outpost'];
export const KIND_INFO = {
  hq: { label: 'HQ' },
  building: { label: 'Building' },
  outpost: { label: 'Out post' },
};

// Building names.
export const BUILDING_NAMES = ['Fort', 'RSS', 'Warehouse', 'Infirmary', 'Sonic'];

// Old names in saved files and the old default names without the word "Alliance".
export function normalizeBuildingName(name) {
  const n = String(name ?? '').trim();
  if (BUILDING_NAMES.includes(n)) return n;
  const short = n.replace(/^Alliance\s+/i, '');
  if (BUILDING_NAMES.includes(short)) return short;
  if (/^resource$/i.test(short)) return 'RSS';
  if (/^building$/i.test(short)) return BUILDING_NAMES[0];
  return n;
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// Default domain taken from the Seating_Chart sheet.
// Grid: 33 columns x 25 rows. The top tile (row 0, last column) is X:245 Y:437.
// Coordinates: X = topX + row + col - (cols - 1), Y = topY + row - col + (cols - 1).
// No player names are loaded. Territory starts empty.
export const DEFAULT_DATA = {
  cols: 33,
  rows: 25,
  topX: 245,
  topY: 437,
  territory: [],
  mountain: [
    '6,2', '6,3', '7,2', '7,3',
    '9,12', '9,13', '10,12', '10,13',
    '10,29', '10,30', '11,29', '11,30',
    '18,4', '18,5', '19,4', '19,5',
    '22,18', '22,19',
  ],
  mud: [
    ...range(0, 20).map((c) => `23,${c}`),
    ...range(2, 20).map((c) => `24,${c}`),
  ],
  objects: [
    { kind: 'building', name: 'Infirmary', r: 4, c: 11 },
    { kind: 'building', name: 'RSS', r: 6, c: 11 },
    { kind: 'building', name: 'Warehouse', r: 8, c: 11 },
    { kind: 'building', name: 'Fort', r: 18, c: 15 },
    { kind: 'outpost', name: 'Out post 5', r: 7, c: 13 },
    { kind: 'outpost', name: 'Out post 1', r: 12, c: 11 },
    { kind: 'outpost', name: 'Out post 3', r: 12, c: 21 },
    { kind: 'outpost', name: 'Out post 4', r: 16, c: 26 },
    { kind: 'outpost', name: 'Out post 2', r: 17, c: 6 },
  ],
};

export function tileKey(r, c) {
  return `${r},${c}`;
}

export function parseKey(key) {
  const [r, c] = String(key).split(',').map(Number);
  return { r, c };
}

// ---------- Grid <-> world position ----------

// North is up: the sheet's top-right tile (row 0, last column) is the top corner tile.
export function tileCenter(r, c) {
  return { x: (r + c) * TW, y: (r - c) * TH };
}

export function tileAtWorld(wx, wy) {
  const a = wx / TW; // r + c
  const b = wy / TH; // r - c
  return { r: Math.round((a + b) / 2), c: Math.round((a - b) / 2) };
}

// Board coordinate (the game's X/Y) of a tile.
// The stored reference is the top tile (row 0, last column).
export function cellXY(state, r, c) {
  const k = state.cols - 1;
  return { x: state.topX + r + c - k, y: state.topY + r - c + k };
}

export function inGrid(state, r, c) {
  return r >= 0 && c >= 0 && r < state.rows && c < state.cols;
}

// ---------- Objects ----------

// Tiles covered by an object. (r, c) is the coordinate tile: the bottom cell of the
// 2x2 block on the map. In the sheet it is the bottom-left cell of the merged 2x2 range.
export function objectTiles(obj) {
  if (obj.kind === 'outpost') return [{ r: obj.r, c: obj.c }];
  return [
    { r: obj.r - 1, c: obj.c },
    { r: obj.r - 1, c: obj.c + 1 },
    { r: obj.r, c: obj.c },
    { r: obj.r, c: obj.c + 1 },
  ];
}

// Diamond drawn for an object: center and half sizes.
export function objectDiamond(obj) {
  if (obj.kind === 'outpost') {
    const p = tileCenter(obj.r, obj.c);
    return { x: p.x, y: p.y, hw: TW, hh: TH };
  }
  const p = tileCenter(obj.r - 0.5, obj.c + 0.5);
  return { x: p.x, y: p.y, hw: 2 * TW, hh: 2 * TH };
}

// Count how many tiles of an object are inside the territory.
export function hiveStatus(state, obj) {
  const tiles = objectTiles(obj);
  let count = 0;
  for (const t of tiles) {
    if (state.territory.has(tileKey(t.r, t.c))) count++;
  }
  return { count, total: tiles.length };
}

// An HQ is outside the hive when none of its tiles is territory.
export function isHqOutside(state, obj) {
  return obj.kind === 'hq' && hiveStatus(state, obj).count === 0;
}

export function makeId(state) {
  return state.nextId++;
}

// Can this object be placed at its current position?
export function canPlace(state, obj, ignoreId = null) {
  const mine = objectTiles(obj);
  for (const t of mine) {
    if (!inGrid(state, t.r, t.c)) return { ok: false, reason: 'That spot is outside the map.' };
    const k = tileKey(t.r, t.c);
    if (state.mud.has(k)) return { ok: false, reason: 'Mud is here. Nothing can go on mud.' };
    if (state.mountain.has(k)) return { ok: false, reason: 'Mountains are here. Nothing can go on mountains.' };
  }
  const myKeys = new Set(mine.map((t) => tileKey(t.r, t.c)));
  for (const o of state.objects) {
    if (o.id === ignoreId) continue;
    if (objectTiles(o).some((t) => myKeys.has(tileKey(t.r, t.c)))) {
      return { ok: false, reason: 'That spot is taken by another object.' };
    }
  }
  return { ok: true, reason: '' };
}

export function objectAtTile(state, r, c) {
  const k = tileKey(r, c);
  for (let i = state.objects.length - 1; i >= 0; i--) {
    const o = state.objects[i];
    if (objectTiles(o).some((t) => tileKey(t.r, t.c) === k)) return o;
  }
  return null;
}

// ---------- Territory fill ----------

// Tiles that are not territory and are fully surrounded by territory tiles.
// A tile is enclosed when it cannot reach the map border without crossing a territory tile.
// Mud tiles are skipped because territory cannot be on mud.
export function enclosedTiles(state) {
  const { cols, rows } = state;
  const open = new Set(); // non-territory tiles that touch the map border
  const queue = [];
  const visit = (r, c) => {
    if (!inGrid(state, r, c)) return;
    const k = tileKey(r, c);
    if (open.has(k) || state.territory.has(k)) return;
    open.add(k);
    queue.push({ r, c });
  };
  for (let r = 0; r < rows; r++) {
    visit(r, 0);
    visit(r, cols - 1);
  }
  for (let c = 0; c < cols; c++) {
    visit(0, c);
    visit(rows - 1, c);
  }
  while (queue.length) {
    const { r, c } = queue.pop();
    visit(r - 1, c);
    visit(r + 1, c);
    visit(r, c - 1);
    visit(r, c + 1);
  }

  const result = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = tileKey(r, c);
      if (state.territory.has(k) || state.mud.has(k) || open.has(k)) continue;
      result.push(k);
    }
  }
  return result;
}

// ---------- State creation, saving, validation ----------

export function stateFromData(data) {
  const state = {
    cols: data.cols,
    rows: data.rows,
    topX: data.topX,
    topY: data.topY,
    territory: new Set(),
    mountain: new Set(),
    mud: new Set(),
    objects: [],
    nextId: 1,
  };

  const sets = { territory: state.territory, mountain: state.mountain, mud: state.mud };
  for (const field of Object.keys(sets)) {
    for (const raw of data[field] || []) {
      const key = String(raw);
      if (!/^-?\d+,-?\d+$/.test(key)) continue;
      const { r, c } = parseKey(key);
      if (inGrid(state, r, c)) sets[field].add(key);
    }
  }
  // Terrain rules: mud has no territory and no mountains. Territory may cross mountains.
  for (const k of state.mud) {
    state.territory.delete(k);
    state.mountain.delete(k);
  }

  for (const o of data.objects || []) {
    const kind = KINDS.includes(o.kind) ? o.kind : 'hq';
    const obj = {
      id: state.nextId++,
      kind,
      name: kind === 'building' ? normalizeBuildingName(o.name) : String(o.name ?? ''),
      r: o.r,
      c: o.c,
    };
    if (canPlace(state, obj).ok) state.objects.push(obj);
  }
  return state;
}

export function defaultState() {
  return stateFromData(DEFAULT_DATA);
}

export function toJSON(state) {
  return {
    app: 'hive-seating-planner',
    version: 2,
    cols: state.cols,
    rows: state.rows,
    topX: state.topX,
    topY: state.topY,
    territory: [...state.territory],
    mountain: [...state.mountain],
    mud: [...state.mud],
    objects: state.objects.map((o) => ({ kind: o.kind, name: o.name, r: o.r, c: o.c })),
  };
}

export function fromJSON(data) {
  const fail = () => { throw new Error('This file is not a valid map file.'); };
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail();

  const { cols, rows } = data;
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2 || cols > 80 || rows > 80) fail();
  if (!Array.isArray(data.objects)) fail();

  // Version 1 files stored the coordinate of tile (0, 0). Convert it to the top tile.
  let topX;
  let topY;
  if (Number.isFinite(data.topX) && Number.isFinite(data.topY)) {
    topX = data.topX;
    topY = data.topY;
  } else if (Number.isFinite(data.originX) && Number.isFinite(data.originY)) {
    topX = data.originX + cols - 1;
    topY = data.originY - (cols - 1);
  } else {
    fail();
  }

  const clean = { cols, rows, topX, topY, territory: [], mountain: [], mud: [], objects: [] };
  const keyOk = (k) => {
    if (typeof k !== 'string' || !/^-?\d+,-?\d+$/.test(k)) return false;
    const { r, c } = parseKey(k);
    return r >= 0 && c >= 0 && r < rows && c < cols;
  };
  for (const field of ['territory', 'mountain', 'mud']) {
    if (!Array.isArray(data[field])) fail();
    for (const k of data[field]) {
      if (!keyOk(k)) fail();
      clean[field].push(k);
    }
  }
  for (const o of data.objects) {
    if (!o || typeof o !== 'object' || !KINDS.includes(o.kind)) fail();
    if (!Number.isInteger(o.r) || !Number.isInteger(o.c)) fail();
    clean.objects.push({ kind: o.kind, name: String(o.name ?? '').slice(0, 60), r: o.r, c: o.c });
  }
  return stateFromData(clean);
}

const STORAGE_KEY = 'hive-seating-planner-v1';

export function saveLocal(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toJSON(state)));
  } catch {
    // Storage can be full or blocked. The app still works in memory.
  }
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return fromJSON(JSON.parse(raw));
  } catch {
    // Broken data: fall back to the default domain.
  }
  return defaultState();
}
