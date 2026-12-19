// Player viewer for the published plan file (hive-plan.html).
// publish.js inlines this code into that file, after model.js and render.js.
// It is not loaded by the planner page.

const V_PLAN = JSON.parse(document.getElementById('plan-data').textContent);
const vState = stateFromData(V_PLAN);
const vCanvas = document.getElementById('vmap');
const vCtx = vCanvas.getContext('2d');
const vView = { zoom: 1, x: 0, y: 0 };
const vHover = { tile: null, objId: null };
let vPinId = null; // object to highlight (from a click or the search box)
let vPinTile = null; // tile to highlight when the card shows a tile with no object
let vDrag = null;
const vPointers = new Map(); // fingers and mouse buttons that are down: id -> {x, y}
let vPinch = null; // two-finger zoom: start distance, start zoom, world point under the fingers
let vFitted = false;
const V_ZMIN = 0.25;
const V_ZMAX = 4;
const V_HOVER_TIP = 'Move the pointer over a tile to see its coordinate. Drag to move the map. Scroll to zoom.';

const vStatusEl = document.getElementById('vstatus');
const vCard = document.getElementById('vpin');
const vCardKind = document.getElementById('vpin-kind');
const vCardName = document.getElementById('vpin-name');
const vCardCoord = document.getElementById('vpin-coord');
const vSearch = document.getElementById('vfind');
const vNames = document.getElementById('vnames');

// ---------- Drawing ----------

function vDraw() {
  const dpr = window.devicePixelRatio || 1;
  const cw = vCanvas.clientWidth;
  const ch = vCanvas.clientHeight;
  const pw = Math.max(1, Math.round(cw * dpr));
  const ph = Math.max(1, Math.round(ch * dpr));
  if (vCanvas.width !== pw || vCanvas.height !== ph) {
    vCanvas.width = pw;
    vCanvas.height = ph;
  }
  vCtx.setTransform(1, 0, 0, 1, 0, 0);
  vCtx.fillStyle = '#0d141b';
  vCtx.fillRect(0, 0, pw, ph);
  vCtx.setTransform(dpr * vView.zoom, 0, 0, dpr * vView.zoom, dpr * vView.x, dpr * vView.y);
  drawMap(vCtx, vState, {
    selectedId: vPinId,
    hoverTile: vHover.tile || vPinTile,
    hoverObjId: vHover.objId,
  });
}

function vFit() {
  const cw = vCanvas.clientWidth;
  const ch = vCanvas.clientHeight;
  if (!cw || !ch) return;
  const b = worldBBox(vState);
  const pad = 24;
  const z = Math.min((cw - 2 * pad) / (b.maxX - b.minX), (ch - 2 * pad) / (b.maxY - b.minY));
  vView.zoom = Math.min(V_ZMAX, Math.max(V_ZMIN, z));
  vView.x = cw / 2 - ((b.minX + b.maxX) / 2) * vView.zoom;
  vView.y = ch / 2 - ((b.minY + b.maxY) / 2) * vView.zoom;
  vFitted = true;
  vDraw();
}

function vZoomAt(mx, my, z) {
  z = Math.min(V_ZMAX, Math.max(V_ZMIN, z));
  vView.x = mx - (mx - vView.x) * (z / vView.zoom);
  vView.y = my - (my - vView.y) * (z / vView.zoom);
  vView.zoom = z;
  vDraw();
}

function vCenterOn(x, y) {
  vView.x = vCanvas.clientWidth / 2 - x * vView.zoom;
  vView.y = vCanvas.clientHeight / 2 - y * vView.zoom;
  vDraw();
}

function vTileFromEvent(e) {
  const rect = vCanvas.getBoundingClientRect();
  const wx = (e.clientX - rect.left - vView.x) / vView.zoom;
  const wy = (e.clientY - rect.top - vView.y) / vView.zoom;
  return tileAtWorld(wx, wy);
}

// ---------- Text for the status bar and the card ----------

function vHoverStatus(t) {
  const o = objectAtTile(vState, t.r, t.c);
  if (o) {
    const xy = cellXY(vState, o.r, o.c);
    const label = KIND_INFO[o.kind].label;
    let s = `${o.name || label} · ${label} · X: ${xy.x} Y: ${xy.y}`;
    if (o.kind === 'hq') {
      const h = hiveStatus(vState, o);
      s += h.count === 0 ? ' · Outside hive' : ' · Inside hive';
    }
    return s;
  }
  const xy = cellXY(vState, t.r, t.c);
  const k = tileKey(t.r, t.c);
  const tags = [];
  if (vState.territory.has(k)) tags.push('Territory');
  if (vState.mountain.has(k)) tags.push('Mountain');
  if (vState.mud.has(k)) tags.push('Mud');
  return `X: ${xy.x} Y: ${xy.y} · row ${t.r + 1} col ${t.c + 1}${tags.length ? ' · ' + tags.join(' · ') : ''}`;
}

function vShowCard(kind, name, xy, outside = false) {
  vCardKind.textContent = kind;
  vCardName.textContent = name;
  vCardCoord.textContent = `X: ${xy.x}  Y: ${xy.y}`;
  // An HQ outside the hive shows its top line and the card outline in red.
  vCard.classList.toggle('outside', outside);
  vCard.hidden = false;
}

function vClearPin() {
  vPinId = null;
  vPinTile = null;
  vCard.hidden = true;
  vDraw();
}

function vPinObject(o, zoomIn) {
  const xy = cellXY(vState, o.r, o.c);
  const label = KIND_INFO[o.kind].label;
  let kind = label;
  let outside = false;
  if (o.kind === 'hq') {
    outside = hiveStatus(vState, o).count === 0;
    kind = outside ? 'HQ · Outside hive' : 'HQ · Inside hive';
  }
  vPinId = o.id;
  vPinTile = null;
  vShowCard(kind, o.name || label, xy, outside);
  if (zoomIn) {
    if (vView.zoom < 1.05) vView.zoom = 1.05;
    const d = objectDiamond(o);
    vCenterOn(d.x, d.y);
  } else {
    vDraw();
  }
}

function vPinTileAt(t) {
  const o = objectAtTile(vState, t.r, t.c);
  if (o) {
    vPinObject(o, false);
    return;
  }
  vPinId = null;
  vPinTile = { r: t.r, c: t.c };
  vShowCard(`Tile · row ${t.r + 1} col ${t.c + 1}`, '', cellXY(vState, t.r, t.c));
  vDraw();
}

// ---------- Search: find your HQ ----------

function vFindHq(text) {
  const s = text.trim().toLowerCase();
  if (!s) return null;
  const hqs = vState.objects.filter((o) => o.kind === 'hq');
  return (
    hqs.find((o) => o.name.toLowerCase() === s) ||
    hqs.find((o) => o.name.toLowerCase().startsWith(s)) ||
    hqs.find((o) => o.name.toLowerCase().includes(s)) ||
    null
  );
}

vSearch.addEventListener('input', () => {
  if (!vSearch.value.trim()) {
    vClearPin();
    return;
  }
  const o = vFindHq(vSearch.value);
  if (o) vPinObject(o, true);
  else vClearPin();
});

// ---------- Pointer, wheel and buttons ----------

function vUpdateHover(e) {
  const t = vTileFromEvent(e);
  const tile = inGrid(vState, t.r, t.c) ? { r: t.r, c: t.c } : null;
  const before = `${vHover.tile ? tileKey(vHover.tile.r, vHover.tile.c) : ''}|${vHover.objId}`;
  vHover.tile = tile;
  vHover.objId = tile ? objectAtTile(vState, tile.r, tile.c)?.id ?? null : null;
  vStatusEl.textContent = tile ? vHoverStatus(tile) : V_HOVER_TIP;
  const after = `${tile ? tileKey(tile.r, tile.c) : ''}|${vHover.objId}`;
  if (after !== before) vDraw();
}

// Two fingers on the map: return the first two pointer positions.
function vTwoPointers() {
  const pts = [...vPointers.values()];
  return pts.length >= 2 ? [pts[0], pts[1]] : null;
}

function vPinchStart() {
  const pair = vTwoPointers();
  if (!pair) return;
  const [a, b] = pair;
  const rect = vCanvas.getBoundingClientRect();
  const mx = (a.x + b.x) / 2 - rect.left;
  const my = (a.y + b.y) / 2 - rect.top;
  vPinch = {
    d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    z0: vView.zoom,
    wx: (mx - vView.x) / vView.zoom,
    wy: (my - vView.y) / vView.zoom,
  };
  // A pinch is not a tap: do not pin a tile when the fingers lift.
  if (vDrag) vDrag.moved = true;
}

// One finger stays after a pinch: it becomes the pan drag again.
function vDragFromRemaining() {
  if (vPointers.size !== 1) return;
  const [id, p] = [...vPointers.entries()][0];
  vDrag = { id, sx: p.x, sy: p.y, vx: vView.x, vy: vView.y, moved: true };
}

vCanvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  vPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try {
    vCanvas.setPointerCapture(e.pointerId);
  } catch {
    // Capture is optional.
  }
  vCanvas.classList.add('drag');
  if (vPointers.size === 1) {
    vDrag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: vView.x, vy: vView.y, moved: false };
    vPinch = null;
  } else if (vPointers.size === 2) {
    vPinchStart();
  }
});

vCanvas.addEventListener('pointermove', (e) => {
  if (vPointers.has(e.pointerId)) vPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (vPinch) {
    const pair = vTwoPointers();
    if (!pair) return;
    const [a, b] = pair;
    const rect = vCanvas.getBoundingClientRect();
    const mx = (a.x + b.x) / 2 - rect.left;
    const my = (a.y + b.y) / 2 - rect.top;
    const z = Math.min(V_ZMAX, Math.max(V_ZMIN, vPinch.z0 * (Math.hypot(a.x - b.x, a.y - b.y) / vPinch.d0)));
    // Keep the world point that was under the fingers in the middle of the fingers.
    vView.zoom = z;
    vView.x = mx - vPinch.wx * z;
    vView.y = my - vPinch.wy * z;
    vDraw();
    return;
  }

  if (vDrag && e.pointerId === vDrag.id) {
    if (!vDrag.moved && Math.hypot(e.clientX - vDrag.sx, e.clientY - vDrag.sy) > 5) vDrag.moved = true;
    if (vDrag.moved) {
      vView.x = vDrag.vx + (e.clientX - vDrag.sx);
      vView.y = vDrag.vy + (e.clientY - vDrag.sy);
      vDraw();
    }
    return;
  }

  if (vPointers.size) return;
  vUpdateHover(e);
});

function vEndDrag(e) {
  if (!vPointers.has(e.pointerId)) return;
  vPointers.delete(e.pointerId);
  try {
    if (vCanvas.hasPointerCapture(e.pointerId)) vCanvas.releasePointerCapture(e.pointerId);
  } catch {
    // Capture is optional.
  }

  if (vPinch) {
    // A finger lifted after a pinch. The other finger continues as a pan.
    vPinch = null;
    vDrag = null;
    vDragFromRemaining();
    if (!vPointers.size) vCanvas.classList.remove('drag');
    return;
  }

  const d = vDrag;
  vDrag = null;
  vCanvas.classList.remove('drag');
  // A short press pins the tile. A drag only moves the map.
  if (d && !d.moved && e.type === 'pointerup') {
    const t = vTileFromEvent(e);
    if (inGrid(vState, t.r, t.c)) vPinTileAt(t);
  }
  vDragFromRemaining();
}

vCanvas.addEventListener('pointerup', vEndDrag);
vCanvas.addEventListener('pointercancel', vEndDrag);
vCanvas.addEventListener('pointerleave', () => {
  if (vDrag || vPinch || vPointers.size) return;
  vHover.tile = null;
  vHover.objId = null;
  vStatusEl.textContent = V_HOVER_TIP;
  vDraw();
});

vCanvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const rect = vCanvas.getBoundingClientRect();
    vZoomAt(e.clientX - rect.left, e.clientY - rect.top, vView.zoom * Math.exp(-e.deltaY * 0.0015));
  },
  { passive: false }
);

document.getElementById('vzoom-in').addEventListener('click', () =>
  vZoomAt(vCanvas.clientWidth / 2, vCanvas.clientHeight / 2, vView.zoom * 1.25)
);
document.getElementById('vzoom-out').addEventListener('click', () =>
  vZoomAt(vCanvas.clientWidth / 2, vCanvas.clientHeight / 2, vView.zoom / 1.25)
);
document.getElementById('vfit').addEventListener('click', () => {
  vClearPin();
  vFit();
});

window.addEventListener('resize', () => {
  if (vFitted) vDraw();
  else vFit();
});

// Fill the "Find your HQ" list with the HQ names.
for (const name of vState.objects
  .filter((o) => o.kind === 'hq')
  .map((o) => o.name)
  .sort((a, b) => a.localeCompare(b))) {
  const opt = document.createElement('option');
  opt.value = name;
  vNames.append(opt);
}

vFit();
