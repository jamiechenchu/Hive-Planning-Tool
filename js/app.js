// Load the other files with the same time stamp as app.js (see index.html). This
// stops GitHub Pages from giving the browser files that are up to 10 minutes old.
const VER = new URL(import.meta.url).search;
const M = await import(`./model.js${VER}`);
const { drawMap, worldBBox } = await import(`./render.js${VER}`);
const P = await import(`./publish.js${VER}`);

const $ = (sel) => document.querySelector(sel);

const canvas = $('#map');
const ctx = canvas.getContext('2d');

const el = {
  tabDomain: $('#tab-domain'),
  tabPlan: $('#tab-plan'),
  panelDomain: $('#panel-domain'),
  panelPlan: $('#panel-plan'),
  panelSel: $('#panel-selected'),
  colsVal: $('#cols-val'),
  rowsVal: $('#rows-val'),
  ox: $('#ox'),
  oy: $('#oy'),
  planTip: $('#plan-tip'),
  selName: $('#sel-name'),
  selBuilding: $('#sel-building'),
  selKind: $('#sel-kind'),
  selCoord: $('#sel-coord'),
  selStatus: $('#sel-status'),
  selDelete: $('#sel-delete'),
  counts: $('#hq-counts'),
  list: $('#obj-list'),
  status: $('#status'),
  toast: $('#toast'),
  fillBtn: $('#fill-btn'),
  fileInput: $('#file-input'),
  colsMinus: $('#cols-minus'),
  colsPlus: $('#cols-plus'),
  rowsMinus: $('#rows-minus'),
  rowsPlus: $('#rows-plus'),
  btnPublish: $('#btn-publish'),
  btnPng: $('#btn-png'),
  btnJson: $('#btn-json'),
  btnImport: $('#btn-import'),
  btnReset: $('#btn-reset'),
  zoomIn: $('#zoom-in'),
  zoomOut: $('#zoom-out'),
  zoomFit: $('#zoom-fit'),
};

const PLAN_TIPS = {
  select: 'Click an HQ or building to select it. Drag it to move it. Press Delete to remove it.',
  hq: 'Click the bottom cell for a new 2×2 HQ. That cell holds the coordinate. Type the name, then press Enter.',
  building: 'Click the bottom cell for a new 2×2 building. That cell holds the coordinate. Pick the name, then press Enter.',
  outpost: 'Click a tile to place a new 1×1 out post.',
};

const ZMIN = 0.25;
const ZMAX = 3.5;

let state = M.loadState();
let mode = 'domain';
let domainTool = 'territory';
let planTool = 'select';
// Which edge the − and + buttons change. 'high' = last column or row; 'low' = column 0 or row 0.
let colSide = 'high';
let rowSide = 'high';
let selectedId = null;
// Id of the object that the text name box shows. The box follows the selected object.
let nameFieldId = null;
let view = { zoom: 1, x: 0, y: 0 };
let viewReady = false;
let hover = { tile: null, objId: null };
let drag = null;
const touches = new Map(); // fingers on the map: pointerId -> { x, y }
let pinch = null; // { d0, z0, wx, wy } while two fingers are down
let spaceDown = false;
let toastTimer = 0;

// ---------- Drawing ----------

function draw() {
  const dpr = window.devicePixelRatio || 1;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  const pw = Math.max(1, Math.round(cw * dpr));
  const ph = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0d141b';
  ctx.fillRect(0, 0, pw, ph);
  ctx.setTransform(dpr * view.zoom, 0, 0, dpr * view.zoom, dpr * view.x, dpr * view.y);

  let ghost = null;
  if (mode === 'plan' && planTool !== 'select' && hover.tile) {
    const obj = { kind: planTool, name: '', r: hover.tile.r, c: hover.tile.c };
    ghost = { obj, valid: M.canPlace(state, obj).ok };
  }

  drawMap(ctx, state, {
    selectedId: mode === 'plan' ? selectedId : null,
    hoverTile: hover.tile,
    hoverObjId: mode === 'plan' ? hover.objId : null,
    ghost,
  });
}

function fitView() {
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;
  const b = worldBBox(state);
  const pad = 30;
  const z = Math.min((cw - 2 * pad) / (b.maxX - b.minX), (ch - 2 * pad) / (b.maxY - b.minY));
  view.zoom = Math.min(ZMAX, Math.max(ZMIN, z));
  view.x = cw / 2 - ((b.minX + b.maxX) / 2) * view.zoom;
  view.y = ch / 2 - ((b.minY + b.maxY) / 2) * view.zoom;
  viewReady = true;
  draw();
}

function centerOn(r, c) {
  const p = M.tileCenter(r, c);
  view.x = canvas.clientWidth / 2 - p.x * view.zoom;
  view.y = canvas.clientHeight / 2 - p.y * view.zoom;
  draw();
}

function zoomAt(mx, my, z) {
  z = Math.min(ZMAX, Math.max(ZMIN, z));
  view.x = mx - (mx - view.x) * (z / view.zoom);
  view.y = my - (my - view.y) * (z / view.zoom);
  view.zoom = z;
  draw();
}

// ---------- Pointer helpers ----------

function toWorld(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left - view.x) / view.zoom,
    y: (e.clientY - rect.top - view.y) / view.zoom,
  };
}

function tileFromEvent(e) {
  const w = toWorld(e);
  return M.tileAtWorld(w.x, w.y);
}

function inside(t) {
  return !!t && M.inGrid(state, t.r, t.c);
}

function capture(e) {
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // Capture is optional.
  }
}

// ---------- UI state ----------

function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2800);
}

function setCursor() {
  const picking = mode === 'plan' && planTool === 'select';
  canvas.classList.toggle('pan', spaceDown);
  canvas.classList.toggle('pick', picking && !spaceDown && hover.objId == null);
  canvas.classList.toggle('move', picking && !spaceDown && hover.objId != null);
  canvas.classList.toggle('moving', !!(drag && drag.type === 'move'));
  canvas.classList.toggle('panning', !!(drag && drag.type === 'pan'));
}

function setMode(m) {
  if (mode === m) return;
  mode = m;
  selectedId = null;
  hover.objId = null;
  refreshUI();
  draw();
}

function selectedObject() {
  return selectedId ? state.objects.find((o) => o.id === selectedId) : null;
}

function select(id) {
  if (selectedId === id) return;
  selectedId = id;
  refreshSelected();
  refreshList();
  setCursor();
  draw();
}

function updateStatus() {
  if (mode === 'plan' && hover.objId != null) {
    const o = state.objects.find((it) => it.id === hover.objId);
    if (o) {
      const xy = M.cellXY(state, o.r, o.c);
      let s = `${o.name || M.KIND_INFO[o.kind].label} · ${M.KIND_INFO[o.kind].label} · X: ${xy.x} Y: ${xy.y}`;
      if (o.kind === 'hq') {
        const h = M.hiveStatus(state, o);
        if (h.count === 0) s += ' · Outside the hive';
        else if (h.count === h.total) s += ' · Inside the hive';
        else s += ` · On top of territory (${h.count} of 4 tiles) · In the hive`;
      }
      el.status.textContent = s;
      return;
    }
  }
  if (hover.tile) {
    const { r, c } = hover.tile;
    const xy = M.cellXY(state, r, c);
    const k = M.tileKey(r, c);
    const tags = [];
    if (state.territory.has(k)) tags.push('Territory');
    if (state.mountain.has(k)) tags.push('Mountain');
    if (state.mud.has(k)) tags.push('Mud');
    el.status.textContent = `X: ${xy.x} Y: ${xy.y} · row ${r + 1} col ${c + 1}${tags.length ? ' · ' + tags.join(' · ') : ''}`;
    return;
  }
  el.status.textContent = 'Move the pointer over a tile to see its coordinate. Hold Space and drag to move the map. Scroll to zoom.';
}

function refreshSelected() {
  const o = selectedObject();
  el.panelSel.classList.toggle('hidden', !o || mode !== 'plan');
  if (!o) {
    nameFieldId = null;
    return;
  }
  el.selKind.textContent = M.KIND_INFO[o.kind].label;
  const xy = M.cellXY(state, o.r, o.c);
  el.selCoord.textContent = `X: ${xy.x} · Y: ${xy.y}`;

  // Buildings pick a name from the list. HQs and out posts use free text.
  const isBuilding = o.kind === 'building';
  el.selName.classList.toggle('hidden', isBuilding);
  el.selBuilding.classList.toggle('hidden', !isBuilding);
  if (isBuilding) {
    const list = M.BUILDING_NAMES;
    const names = list.includes(o.name) ? list : [...list, o.name];
    el.selBuilding.textContent = '';
    for (const n of names) el.selBuilding.add(new Option(n, n));
    el.selBuilding.value = o.name;
    nameFieldId = null;
  } else {
    // Show the name of the selected object, also when the box still has the old name.
    if (nameFieldId !== o.id) el.selName.value = o.name;
    nameFieldId = o.id;
  }

  el.selStatus.className = 'chip';
  el.selStatus.textContent = '';
  if (o.kind === 'hq') {
    const h = M.hiveStatus(state, o);
    if (h.count === 0) {
      el.selStatus.textContent = 'Outside the hive — warning only';
      el.selStatus.classList.add('warn');
    } else if (h.count === h.total) {
      el.selStatus.textContent = 'Inside the hive';
      el.selStatus.classList.add('ok');
    } else {
      el.selStatus.textContent = `On top of territory — ${h.count} of 4 tiles inside. Counts as in the hive.`;
      el.selStatus.classList.add('ok');
    }
  }
}

function refreshList() {
  let hqCount = 0;
  let outside = 0;
  el.list.textContent = '';
  for (const o of state.objects) {
    const isOut = M.isHqOutside(state, o);
    if (o.kind === 'hq') {
      hqCount++;
      if (isOut) outside++;
    }
    const xy = M.cellXY(state, o.r, o.c);
    const li = document.createElement('li');
    li.className = 'obj' + (o.id === selectedId && mode === 'plan' ? ' sel' : '') + (isOut ? ' warn' : '');
    li.title = `${M.KIND_INFO[o.kind].label} · X: ${xy.x} Y: ${xy.y}`;

    const dot = document.createElement('span');
    dot.className = 'dot ' + o.kind;
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = o.name || '(no name)';
    const co = document.createElement('span');
    co.className = 'co';
    co.textContent = `X:${xy.x} Y:${xy.y}`;
    li.append(dot, nm, co);

    if (isOut) {
      const flag = document.createElement('span');
      flag.className = 'flag';
      flag.textContent = '!';
      flag.title = 'Outside the hive';
      li.append(flag);
    }
    li.addEventListener('click', () => {
      if (mode !== 'plan') setMode('plan');
      select(o.id);
      centerOn(o.r, o.c);
    });
    el.list.append(li);
  }
  el.counts.textContent =
    hqCount === 0 ? 'No HQs yet. Use "Place HQ" in step 2.' : `HQs: ${hqCount} · Outside the hive: ${outside}`;
}

function refreshUI() {
  el.tabDomain.classList.toggle('active', mode === 'domain');
  el.tabPlan.classList.toggle('active', mode === 'plan');
  el.panelDomain.classList.toggle('hidden', mode !== 'domain');
  el.panelPlan.classList.toggle('hidden', mode !== 'plan');

  document.querySelectorAll('[data-domain-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.domainTool === domainTool);
  });
  document.querySelectorAll('[data-plan-tool]').forEach((b) => {
    b.classList.toggle('active', b.dataset.planTool === planTool);
  });
  document.querySelectorAll('[data-col-side]').forEach((b) => {
    b.classList.toggle('active', b.dataset.colSide === colSide);
  });
  document.querySelectorAll('[data-row-side]').forEach((b) => {
    b.classList.toggle('active', b.dataset.rowSide === rowSide);
  });

  el.colsMinus.title = colSide === 'low' ? 'Remove column 0 (bottom-left edge)' : 'Remove the last column (top-right edge)';
  el.colsPlus.title = colSide === 'low' ? 'Add a column at the bottom-left edge' : 'Add a column at the top-right edge';
  el.rowsMinus.title = rowSide === 'low' ? 'Remove row 0 (top-left edge)' : 'Remove the last row (bottom-right edge)';
  el.rowsPlus.title = rowSide === 'low' ? 'Add a row at the top-left edge' : 'Add a row at the bottom-right edge';

  el.colsVal.textContent = String(state.cols);
  el.rowsVal.textContent = String(state.rows);
  if (document.activeElement !== el.ox) el.ox.value = String(state.topX);
  if (document.activeElement !== el.oy) el.oy.value = String(state.topY);

  el.planTip.textContent = PLAN_TIPS[planTool];
  refreshSelected();
  refreshList();
  setCursor();
  updateStatus();

  // "Fill in?" shows when territory tiles surround at least one tile.
  const enclosed = mode === 'domain' ? M.enclosedTiles(state) : [];
  el.fillBtn.hidden = enclosed.length === 0;
  if (enclosed.length) {
    el.fillBtn.title = `Fill ${enclosed.length} enclosed tile${enclosed.length === 1 ? '' : 's'} with territory`;
  }
}

// ---------- Domain editing ----------

function applyBrush(r, c, brush) {
  const k = M.tileKey(r, c);
  if (brush === 'territory') {
    if (state.mud.has(k) || state.territory.has(k)) return false;
    state.territory.add(k);
    return true;
  }
  if (brush === 'erase') {
    const a = state.territory.delete(k);
    const b = state.mountain.delete(k);
    const c2 = state.mud.delete(k);
    return a || b || c2;
  }
  // Mountain and mud cannot go under an object.
  if (M.objectAtTile(state, r, c)) return false;
  if (brush === 'mountain') {
    if (state.mountain.has(k) && !state.mud.has(k)) return false;
    state.mountain.add(k);
    state.mud.delete(k);
    return true;
  }
  if (brush === 'mud') {
    if (state.mud.has(k)) return false;
    state.mud.add(k);
    state.mountain.delete(k);
    state.territory.delete(k);
    return true;
  }
  return false;
}

function paintLine(a, b, brush) {
  const steps = Math.max(Math.abs(b.r - a.r), Math.abs(b.c - a.c), 1);
  let changed = false;
  for (let i = 1; i <= steps; i++) {
    const r = Math.round(a.r + ((b.r - a.r) * i) / steps);
    const c = Math.round(a.c + ((b.c - a.c) * i) / steps);
    if (M.inGrid(state, r, c) && applyBrush(r, c, brush)) changed = true;
  }
  return changed;
}

// Fill every tile that is fully enclosed by territory tiles.
function fillEnclosed() {
  const keys = M.enclosedTiles(state);
  if (!keys.length) return;
  for (const k of keys) state.territory.add(k);
  M.saveLocal(state);
  refreshUI();
  draw();
  toast(`Territory filled: ${keys.length} new tiles.`);
}

// Change the map size by dc columns and dr rows. The side buttons in "Map size" pick
// the edge. Kept tiles always keep their X/Y coordinates: when the low side changes,
// the tile indexes shift and the top tile X/Y move with them.
function resizeDomain(dc, dr) {
  const cols = state.cols + dc;
  const rows = state.rows + dr;
  if (cols < 2 || cols > 80 || rows < 2 || rows > 80) {
    toast('The map can have 2 to 80 columns and 2 to 80 rows.');
    return;
  }

  const shiftC = colSide === 'low' ? dc : 0;
  const shiftR = rowSide === 'low' ? dr : 0;
  const topX = state.topX + (colSide === 'high' ? dc : 0) - shiftR;
  const topY = state.topY - (colSide === 'high' ? dc : 0) - shiftR;
  const fits = (r, c) => r >= 0 && c >= 0 && r < rows && c < cols;

  const remap = (set) => {
    const out = new Set();
    for (const k of set) {
      const { r, c } = M.parseKey(k);
      const nr = r + shiftR;
      const nc = c + shiftC;
      if (fits(nr, nc)) out.add(M.tileKey(nr, nc));
    }
    return out;
  };
  const territory = remap(state.territory);
  const mountain = remap(state.mountain);
  const mud = remap(state.mud);

  const kept = [];
  const lost = [];
  for (const o of state.objects) {
    const cand = { ...o, r: o.r + shiftR, c: o.c + shiftC };
    if (M.objectTiles(cand).every((t) => fits(t.r, t.c))) kept.push(cand);
    else lost.push(o);
  }

  const tilesLost =
    state.territory.size + state.mountain.size + state.mud.size - (territory.size + mountain.size + mud.size);

  // Ask first when tiles or objects would go away.
  if (cols < state.cols || rows < state.rows) {
    const count = [];
    if (dc) count.push(`${Math.abs(dc)} column${Math.abs(dc) === 1 ? '' : 's'}`);
    if (dr) count.push(`${Math.abs(dr)} row${Math.abs(dr) === 1 ? '' : 's'}`);
    const sideName = dc
      ? colSide === 'low' ? 'bottom-left' : 'top-right'
      : rowSide === 'low' ? 'top-left' : 'bottom-right';
    const bits = [];
    if (lost.length) {
      const names = lost.map((o) => o.name || M.KIND_INFO[o.kind].label);
      bits.push(
        `${lost.length} object${lost.length === 1 ? '' : 's'} (${names.slice(0, 3).join(', ')}${names.length > 3 ? ', ...' : ''})`
      );
    }
    if (tilesLost > 0) bits.push(`${tilesLost} tile${tilesLost === 1 ? '' : 's'} with territory, mud or mountains`);
    if (bits.length) {
      const ok = window.confirm(
        `Remove ${count.join(' and ')} from the ${sideName} side of the map? This removes ${bits.join(' and ')}.`
      );
      if (!ok) return;
    }
  }

  state.cols = cols;
  state.rows = rows;
  state.topX = topX;
  state.topY = topY;
  state.territory = territory;
  state.mountain = mountain;
  state.mud = mud;
  state.objects = kept;
  if (selectedId && !state.objects.some((o) => o.id === selectedId)) selectedId = null;

  M.saveLocal(state);
  fitView();
  refreshUI();
  if (lost.length) {
    toast(`${lost.length} object${lost.length === 1 ? '' : 's'} outside the new map ${lost.length === 1 ? 'was' : 'were'} removed.`);
  }
}

function applyOrigin() {
  const toInt = (v) => (String(v).trim() === '' ? null : Math.round(Number(v)));
  const x = toInt(el.ox.value);
  const y = toInt(el.oy.value);
  if (Number.isFinite(x)) state.topX = x;
  if (Number.isFinite(y)) state.topY = y;
  el.ox.value = String(state.topX);
  el.oy.value = String(state.topY);
  M.saveLocal(state);
  refreshUI();
  draw();
}

// ---------- Plan editing ----------

function nextOutpostName() {
  let max = 0;
  for (const o of state.objects) {
    if (o.kind !== 'outpost') continue;
    const m = /(\d+)\s*$/.exec(o.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `Out post ${max + 1}`;
}

// First building name that no other building uses yet.
function nextBuildingName() {
  const used = new Set(state.objects.filter((o) => o.kind === 'building').map((o) => o.name));
  return M.BUILDING_NAMES.find((n) => !used.has(n)) || M.BUILDING_NAMES[0];
}

function placeAt(t) {
  const kind = planTool;
  const name = kind === 'hq' ? 'New HQ' : kind === 'building' ? nextBuildingName() : nextOutpostName();
  const obj = { kind, name, r: t.r, c: t.c };
  const res = M.canPlace(state, obj);
  if (!res.ok) {
    toast(res.reason);
    return;
  }
  obj.id = M.makeId(state);
  state.objects.push(obj);
  selectedId = obj.id;
  hover.objId = obj.id;
  M.saveLocal(state);
  refreshUI();
  draw();
  if (kind === 'building') {
    el.selBuilding.focus({ preventScroll: true });
  } else {
    el.selName.focus({ preventScroll: true });
    el.selName.select();
  }
}

function deleteSelected() {
  if (!selectedId) return;
  state.objects = state.objects.filter((o) => o.id !== selectedId);
  selectedId = null;
  hover.objId = null;
  M.saveLocal(state);
  refreshUI();
  draw();
}

// ---------- Files ----------

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportPNG() {
  const b = worldBBox(state);
  const pad = 56;
  const scale = 2;
  const w = Math.ceil((b.maxX - b.minX + 2 * pad) * scale);
  const h = Math.ceil((b.maxY - b.minY + 2 * pad) * scale);
  const c2 = document.createElement('canvas');
  c2.width = w;
  c2.height = h;
  const x2 = c2.getContext('2d');
  x2.fillStyle = '#0d141b';
  x2.fillRect(0, 0, w, h);
  x2.setTransform(scale, 0, 0, scale, scale * (pad - b.minX), scale * (pad - b.minY));
  drawMap(x2, state);
  c2.toBlob((blob) => {
    if (blob) downloadBlob(blob, 'hive-map.png');
    else toast('Could not make the PNG file.');
  }, 'image/png');
}

const MAP_FILE_NAME = 'hive-map.json';

// Open the browser's save window so the user picks the folder and the name.
// Browsers without this window (Firefox, Safari) download the file instead.
async function saveMapFile() {
  const text = JSON.stringify(M.toJSON(state), null, 2);
  const blob = new Blob([text], { type: 'application/json' });
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        id: 'hive-seating-map',
        suggestedName: MAP_FILE_NAME,
        types: [{ description: 'Map file (JSON)', accept: { 'application/json': ['.json'] } }],
      });
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      toast('Map file saved.');
      return;
    } catch (err) {
      // The user closed the window. Do nothing.
      if (err && err.name === 'AbortError') return;
      // Any other problem: use the download fallback below.
    }
  }
  downloadBlob(blob, MAP_FILE_NAME);
  toast('Map file downloaded. Look in your Downloads folder.');
}

function loadMapFile(file) {
  file
    .text()
    .then((txt) => {
      state = M.fromJSON(JSON.parse(txt));
      selectedId = null;
      hover.objId = null;
      M.saveLocal(state);
      fitView();
      refreshUI();
      toast('Map file loaded. Changes save in this browser.');
    })
    .catch(() => toast('This file is not a valid map file.'))
    .finally(() => {
      el.fileInput.value = '';
    });
}

// ---------- Pointer input ----------

function startPan(e) {
  drag = { type: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  capture(e);
  setCursor();
}

// ---------- Touch: one finger paints, places or selects; two fingers pinch ----------

function touchPair() {
  const pts = [...touches.values()];
  return pts.length >= 2 ? [pts[0], pts[1]] : null;
}

// A pinch starts. Stop the one-finger action, so it does not paint, place or move.
function startPinch() {
  const pair = touchPair();
  if (!pair) return;
  const [a, b] = pair;
  const rect = canvas.getBoundingClientRect();
  const mx = (a.x + b.x) / 2 - rect.left;
  const my = (a.y + b.y) / 2 - rect.top;
  pinch = {
    d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    z0: view.zoom,
    wx: (mx - view.x) / view.zoom,
    wy: (my - view.y) / view.zoom,
  };
  const d = drag;
  drag = null;
  if (d) {
    if (d.type === 'move' && d.moved) {
      const o = state.objects.find((it) => it.id === d.id);
      if (o) {
        o.r = d.start.r;
        o.c = d.start.c;
        refreshSelected();
        refreshList();
        updateStatus();
      }
    }
    if (d.type === 'paint' && d.changed) {
      M.saveLocal(state);
      refreshUI();
    }
    setCursor();
    draw();
  }
}

// One finger down. The action waits: a tap does it, a drag pans or paints,
// and a second finger starts a pinch.
function startTouch(e) {
  capture(e);
  const t = tileFromEvent(e);
  const ok = inside(t);
  if (mode === 'domain') {
    // Paint on the tap or on the drag. Nothing is painted until the finger moves,
    // so a pinch does not paint the tile under the first finger.
    drag = {
      type: 'paint',
      touch: true,
      moved: false,
      start: ok ? { r: t.r, c: t.c } : null,
      last: ok ? { r: t.r, c: t.c } : null,
      changed: false,
    };
    return;
  }
  if (planTool === 'select') {
    const o = ok ? M.objectAtTile(state, t.r, t.c) : null;
    if (o) {
      select(o.id);
      drag = { type: 'move', id: o.id, grab: { r: t.r, c: t.c }, start: { r: o.r, c: o.c }, moved: false };
      setCursor();
      return;
    }
    drag = { type: 'pan', tapMode: 'deselect', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
    return;
  }
  drag = { type: 'pan', tapMode: 'place', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    e.preventDefault();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) startTouch(e);
    else if (touches.size === 2) startPinch();
    return;
  }
  // Do not let the browser move the keyboard focus away from the sidebar.
  // After you place an HQ, the name box keeps the focus so you can type at once.
  if (e.button === 0 || e.button === 1) e.preventDefault();
  if (e.button === 1 || (e.button === 0 && spaceDown)) {
    startPan(e);
    return;
  }
  if (e.button !== 0) return;

  const t = tileFromEvent(e);
  const ok = inside(t);

  if (mode === 'domain') {
    if (!ok) {
      startPan(e);
      return;
    }
    drag = { type: 'paint', last: { r: t.r, c: t.c }, changed: applyBrush(t.r, t.c, domainTool) };
    capture(e);
    draw();
    return;
  }

  if (planTool === 'select') {
    const o = ok ? M.objectAtTile(state, t.r, t.c) : null;
    if (o) {
      select(o.id);
      drag = { type: 'move', id: o.id, grab: { r: t.r, c: t.c }, start: { r: o.r, c: o.c }, moved: false };
      capture(e);
      setCursor();
    } else if (selectedId) {
      select(null);
    }
    return;
  }

  if (ok) placeAt(t);
});

canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      const pair = touchPair();
      if (!pair) return;
      const [a, b] = pair;
      const rect = canvas.getBoundingClientRect();
      const mx = (a.x + b.x) / 2 - rect.left;
      const my = (a.y + b.y) / 2 - rect.top;
      const z = Math.min(ZMAX, Math.max(ZMIN, pinch.z0 * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0)));
      // Keep the map point that was under the fingers in the middle of the fingers.
      view.zoom = z;
      view.x = mx - pinch.wx * z;
      view.y = my - pinch.wy * z;
      draw();
      return;
    }
  }
  const t = tileFromEvent(e);
  const ok = inside(t);
  const before = `${hover.tile ? M.tileKey(hover.tile.r, hover.tile.c) : ''}|${hover.objId}`;

  hover.tile = ok ? { r: t.r, c: t.c } : null;
  hover.objId = ok && mode === 'plan' ? (M.objectAtTile(state, t.r, t.c)?.id ?? null) : null;

  if (drag) {
    if (drag.type === 'pan') {
      // A one-finger pan starts only after the finger moves a little, so a tap is not a pan.
      if (drag.tapMode && !drag.moved) {
        if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) <= 5) return;
        drag.moved = true;
      }
      view.x = drag.vx + (e.clientX - drag.sx);
      view.y = drag.vy + (e.clientY - drag.sy);
      draw();
      return;
    }
    if (drag.type === 'paint') {
      if (!drag.last) {
        if (ok) {
          drag.last = { r: t.r, c: t.c };
          drag.changed = applyBrush(t.r, t.c, domainTool) || drag.changed;
          draw();
        }
        return;
      }
      if (ok && (drag.last.r !== t.r || drag.last.c !== t.c)) {
        drag.changed = paintLine(drag.last, t, domainTool) || drag.changed;
        drag.moved = true;
        drag.last = { r: t.r, c: t.c };
        draw();
      }
      return;
    }
    if (drag.type === 'move') {
      const o = state.objects.find((it) => it.id === drag.id);
      if (!o) return;
      const tr = drag.start.r + (t.r - drag.grab.r);
      const tc = drag.start.c + (t.c - drag.grab.c);
      if (tr !== o.r || tc !== o.c) {
        const cand = { ...o, r: tr, c: tc };
        if (M.canPlace(state, cand, o.id).ok) {
          o.r = tr;
          o.c = tc;
          drag.moved = true;
          refreshSelected();
          refreshList();
          updateStatus();
          draw();
        }
      }
      return;
    }
  }

  const after = `${hover.tile ? M.tileKey(hover.tile.r, hover.tile.c) : ''}|${hover.objId}`;
  if (after !== before) {
    setCursor();
    updateStatus();
    draw();
  }
});

function endDrag(e) {
  const touch = !!e && e.pointerType === 'touch';
  if (touch) {
    touches.delete(e.pointerId);
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      // Capture is optional.
    }
    if (pinch) {
      // A finger lifted after a pinch. The other finger continues as a pan, not a tap.
      pinch = null;
      drag = null;
      if (touches.size) {
        const [, p] = [...touches.entries()][0];
        drag = { type: 'pan', sx: p.x, sy: p.y, vx: view.x, vy: view.y, moved: true };
      }
      setCursor();
      draw();
      return;
    }
  }
  if (!drag) return;
  const d = drag;
  drag = null;
  try {
    if (e && canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  } catch {
    // Capture is optional.
  }
  if (e && e.type === 'pointerup') {
    if (d.type === 'paint' && d.touch && !d.moved && d.start) {
      // A tap with one finger paints one tile.
      if (applyBrush(d.start.r, d.start.c, domainTool)) d.changed = true;
    } else if (d.type === 'pan' && d.tapMode && !d.moved) {
      // A tap with one finger does the click action.
      if (d.tapMode === 'place') {
        const t = tileFromEvent(e);
        if (inside(t)) placeAt(t);
      } else if (d.tapMode === 'deselect' && selectedId) {
        select(null);
      }
    }
  }
  if ((d.type === 'paint' && d.changed) || (d.type === 'move' && d.moved)) {
    M.saveLocal(state);
    refreshUI();
  }
  setCursor();
  draw();
}

canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => {
  if (drag || pinch || touches.size) return;
  hover.tile = null;
  hover.objId = null;
  updateStatus();
  setCursor();
  draw();
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomAt(e.clientX - rect.left, e.clientY - rect.top, view.zoom * Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false }
);

// ---------- Controls ----------

el.tabDomain.addEventListener('click', () => setMode('domain'));
el.tabPlan.addEventListener('click', () => setMode('plan'));

document.querySelectorAll('[data-domain-tool]').forEach((b) => {
  b.addEventListener('click', () => {
    domainTool = b.dataset.domainTool;
    refreshUI();
    draw();
  });
});

document.querySelectorAll('[data-plan-tool]').forEach((b) => {
  b.addEventListener('click', () => {
    planTool = b.dataset.planTool;
    // When you start to place a new object, the old selection is no longer in use.
    if (planTool !== 'select' && selectedId != null) selectedId = null;
    refreshUI();
    draw();
  });
});

document.querySelectorAll('[data-col-side]').forEach((b) => {
  b.addEventListener('click', () => {
    colSide = b.dataset.colSide;
    refreshUI();
  });
});
document.querySelectorAll('[data-row-side]').forEach((b) => {
  b.addEventListener('click', () => {
    rowSide = b.dataset.rowSide;
    refreshUI();
  });
});

el.colsMinus.addEventListener('click', () => resizeDomain(-1, 0));
el.colsPlus.addEventListener('click', () => resizeDomain(1, 0));
el.rowsMinus.addEventListener('click', () => resizeDomain(0, -1));
el.rowsPlus.addEventListener('click', () => resizeDomain(0, 1));
el.ox.addEventListener('change', applyOrigin);
el.oy.addEventListener('change', applyOrigin);

el.selName.addEventListener('input', () => {
  const o = selectedObject();
  if (!o || nameFieldId !== o.id) return;
  o.name = el.selName.value;
  M.saveLocal(state);
  refreshList();
  draw();
});
function blurOnEnter(input) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      input.blur();
    }
  });
}
blurOnEnter(el.selName);
blurOnEnter(el.selBuilding);

el.selBuilding.addEventListener('change', () => {
  const o = selectedObject();
  if (!o || o.kind !== 'building') return;
  o.name = el.selBuilding.value;
  M.saveLocal(state);
  refreshList();
  draw();
});

el.selDelete.addEventListener('click', deleteSelected);
el.fillBtn.addEventListener('click', fillEnclosed);

el.zoomIn.addEventListener('click', () =>
  zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, view.zoom * 1.25)
);
el.zoomOut.addEventListener('click', () =>
  zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, view.zoom / 1.25)
);
el.zoomFit.addEventListener('click', fitView);

el.btnPng.addEventListener('click', exportPNG);
el.btnJson.addEventListener('click', saveMapFile);

// The player file needs the drawing code and the viewer. Read them once.
let playerSources = null;
async function publishForPlayers() {
  try {
    if (!playerSources) playerSources = await P.loadPlayerSources();
    const html = P.buildPlayerHTML(state, playerSources);
    downloadBlob(new Blob([html], { type: 'text/html' }), 'hive-plan.html');
    toast('Player file made: hive-plan.html. Send it to your players.');
  } catch {
    toast('Could not make the player file.');
  }
}
el.btnPublish.addEventListener('click', publishForPlayers);
el.btnImport.addEventListener('click', () => el.fileInput.click());
el.fileInput.addEventListener('change', () => {
  const file = el.fileInput.files && el.fileInput.files[0];
  if (file) loadMapFile(file);
});
el.btnReset.addEventListener('click', () => {
  if (!window.confirm('Reset the map to the default domain? This removes your changes.')) return;
  state = M.defaultState();
  selectedId = null;
  hover.objId = null;
  M.saveLocal(state);
  fitView();
  refreshUI();
  toast('Map reset to the default domain.');
});

// ---------- Keyboard ----------

window.addEventListener('keydown', (e) => {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  const typing = tag === 'INPUT' || tag === 'TEXTAREA';
  if (e.key === ' ' && !typing && !e.repeat) {
    spaceDown = true;
    e.preventDefault();
    setCursor();
    return;
  }
  if (typing) return;

  if (e.key === 'Escape') {
    if (mode === 'plan' && planTool !== 'select') {
      planTool = 'select';
      refreshUI();
      draw();
    } else if (selectedId) {
      select(null);
    }
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && mode === 'plan' && selectedId) {
    e.preventDefault();
    deleteSelected();
  }
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') {
    spaceDown = false;
    setCursor();
  }
});
window.addEventListener('blur', () => {
  spaceDown = false;
  setCursor();
});

// ---------- Start ----------

new ResizeObserver(() => {
  if (!viewReady) fitView();
  else draw();
}).observe(canvas);

refreshUI();
fitView();
