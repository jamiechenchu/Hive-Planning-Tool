// Canvas drawing for the map. All coordinates are in "world" pixels.
import {
  TW,
  TH,
  tileCenter,
  tileKey,
  parseKey,
  inGrid,
  objectDiamond,
  isHqOutside,
  KIND_INFO,
} from './model.js';

const C = {
  tileA: '#233e30',
  tileB: '#264434',
  tileEdge: 'rgba(8, 18, 13, 0.55)',
  terrFill: 'rgba(53, 227, 244, 0.20)',
  terrLine: '#35e3f4',
  mud: '#4a3427',
  mudInner: 'rgba(255, 255, 255, 0.045)',
  mudEdge: '#2e1f16',
  mount: '#616a78',
  mountEdge: '#353b45',
  mountPeak: '#9aa3b2',
  hq: '#22c55e',
  hqEdge: '#0b4a26',
  bld: '#f29b45',
  bldEdge: '#7c4410',
  out: '#f6b466',
  outEdge: '#7c4410',
  ghostOk: 'rgba(255, 255, 255, 0.22)',
  ghostBad: 'rgba(255, 93, 85, 0.28)',
  warn: '#ff5d55',
  sel: '#ffffff',
};

const FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';

export function worldBBox(state) {
  const { cols, rows } = state;
  return {
    minX: -TW,
    maxX: (rows + cols - 2) * TW + TW,
    minY: -cols * TH,
    maxY: rows * TH,
  };
}

function diamond(ctx, x, y, hw, hh) {
  ctx.beginPath();
  ctx.moveTo(x, y - hh);
  ctx.lineTo(x + hw, y);
  ctx.lineTo(x, y + hh);
  ctx.lineTo(x - hw, y);
  ctx.closePath();
}

function eachTile(set, fn) {
  for (const k of set) {
    const { r, c } = parseKey(k);
    fn(tileCenter(r, c), r, c);
  }
}

function wrapLines(ctx, text, maxWidth) {
  const out = [];
  let cur = '';
  const flush = () => {
    if (cur) {
      out.push(cur);
      cur = '';
    }
  };
  for (const word of String(text).split(/\s+/)) {
    if (!word) continue;
    const cand = cur ? cur + ' ' + word : word;
    if (ctx.measureText(cand).width <= maxWidth) {
      cur = cand;
      continue;
    }
    flush();
    if (ctx.measureText(word).width <= maxWidth) {
      cur = word;
      continue;
    }
    let chunk = '';
    for (const ch of word) {
      if (ctx.measureText(chunk + ch).width <= maxWidth) {
        chunk += ch;
      } else {
        if (chunk) out.push(chunk);
        chunk = ch;
      }
    }
    cur = chunk;
  }
  flush();
  return out;
}

function layoutLabel(ctx, text, maxWidth, maxLines, maxFont, minFont) {
  text = String(text || '').trim();
  if (!text) return { lines: [], font: maxFont };
  let best = null;
  for (let size = maxFont; size >= minFont; size--) {
    ctx.font = `700 ${size}px ${FONT}`;
    const lines = wrapLines(ctx, text, maxWidth);
    best = { lines, font: size };
    if (lines.length <= maxLines) break;
  }
  if (best.lines.length > maxLines) {
    const lines = best.lines.slice(0, maxLines);
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
    best = { lines, font: best.font };
  }
  return best;
}

function shortOutpostLabel(name) {
  const m = /(\d+)\s*$/.exec(String(name || '').trim());
  if (m) return m[1];
  const initials = String(name || '')
    .trim()
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return initials || '?';
}

function drawObject(ctx, state, obj, { selected = false, ghost = false, invalid = false } = {}) {
  const d = objectDiamond(obj);
  const isOut = obj.kind === 'outpost';

  if (ghost) {
    diamond(ctx, d.x, d.y, d.hw, d.hh);
    ctx.fillStyle = invalid ? C.ghostBad : C.ghostOk;
    ctx.fill();
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = invalid ? C.warn : 'rgba(255, 255, 255, 0.85)';
    ctx.stroke();
    ctx.setLineDash([]);
    return;
  }

  const outside = isHqOutside(state, obj);
  const fill = isOut ? C.out : obj.kind === 'hq' ? C.hq : C.bld;
  const edge = isOut ? C.outEdge : obj.kind === 'hq' ? C.hqEdge : C.bldEdge;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  diamond(ctx, d.x, d.y, d.hw, d.hh);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  diamond(ctx, d.x, d.y, d.hw, d.hh);
  ctx.lineWidth = selected ? 3.5 : outside ? 3 : 2;
  ctx.strokeStyle = selected ? C.sel : outside ? C.warn : edge;
  ctx.stroke();

  // Label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (isOut) {
    ctx.font = `800 13px ${FONT}`;
    ctx.fillStyle = '#3a2208';
    ctx.fillText(shortOutpostLabel(obj.name || KIND_INFO.outpost.label), d.x, d.y + 0.5);
  } else {
    const { lines, font } = layoutLabel(ctx, obj.name, d.hw * 1.12, 4, 13, 9);
    if (lines.length) {
      ctx.font = `700 ${font}px ${FONT}`;
      const lh = font + 2;
      const y0 = d.y - ((lines.length - 1) * lh) / 2;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillStyle = '#ffffff';
      lines.forEach((line, i) => {
        const y = y0 + i * lh;
        ctx.strokeText(line, d.x, y);
        ctx.fillText(line, d.x, y);
      });
    }
  }

  // Warning badge for an HQ with no tile in the territory.
  if (outside) {
    const bx = d.x + d.hw * 0.56;
    const by = d.y - d.hh * 0.52;
    ctx.beginPath();
    ctx.arc(bx, by, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#e23b34';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.font = `800 12px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('!', bx, by + 0.5);
  }
}

export function drawMap(ctx, state, opts = {}) {
  const { selectedId = null, hoverTile = null, hoverObjId = null, ghost = null } = opts;
  const { cols, rows } = state;
  ctx.lineJoin = 'round';

  // Base tiles
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const { x, y } = tileCenter(r, c);
      diamond(ctx, x, y, TW, TH);
      ctx.fillStyle = (r + c) % 2 ? C.tileA : C.tileB;
      ctx.fill();
      ctx.strokeStyle = C.tileEdge;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Territory fill
  ctx.fillStyle = C.terrFill;
  eachTile(state.territory, ({ x, y }) => {
    diamond(ctx, x, y, TW, TH);
    ctx.fill();
  });

  // Mud
  eachTile(state.mud, ({ x, y }) => {
    diamond(ctx, x, y, TW, TH);
    ctx.fillStyle = C.mud;
    ctx.fill();
    ctx.strokeStyle = C.mudEdge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x, y + 1, TW * 0.42, TH * 0.34, 0, 0, Math.PI * 2);
    ctx.fillStyle = C.mudInner;
    ctx.fill();
  });

  // Mountains
  eachTile(state.mountain, ({ x, y }) => {
    diamond(ctx, x, y, TW, TH);
    ctx.fillStyle = C.mount;
    ctx.fill();
    ctx.strokeStyle = C.mountEdge;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - TH * 0.62);
    ctx.lineTo(x + TW * 0.52, y + TH * 0.38);
    ctx.lineTo(x + TW * 0.18, y + TH * 0.38);
    ctx.lineTo(x + TW * 0.04, y + TH * 0.12);
    ctx.lineTo(x - TW * 0.14, y + TH * 0.38);
    ctx.lineTo(x - TW * 0.52, y + TH * 0.38);
    ctx.closePath();
    ctx.fillStyle = C.mountPeak;
    ctx.fill();
  });

  // Territory outline: edges between a territory tile and a non-territory tile.
  if (state.territory.size) {
    const has = (r, c) => state.territory.has(tileKey(r, c));
    ctx.beginPath();
    eachTile(state.territory, ({ x, y }, r, c) => {
      const xl = x - TW;
      const xr = x + TW;
      const yt = y - TH;
      const yb = y + TH;
      if (!has(r + 1, c)) { ctx.moveTo(xr, y); ctx.lineTo(x, yb); } // down-right side
      if (!has(r, c + 1)) { ctx.moveTo(x, yt); ctx.lineTo(xr, y); } // up-right side
      if (!has(r - 1, c)) { ctx.moveTo(x, yt); ctx.lineTo(xl, y); } // up-left side
      if (!has(r, c - 1)) { ctx.moveTo(xl, y); ctx.lineTo(x, yb); } // down-left side
    });
    ctx.strokeStyle = C.terrLine;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Hover tile outline
  if (hoverTile && inGrid(state, hoverTile.r, hoverTile.c)) {
    const { x, y } = tileCenter(hoverTile.r, hoverTile.c);
    diamond(ctx, x, y, TW, TH);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Hovered object outline
  if (hoverObjId && hoverObjId !== selectedId) {
    const o = state.objects.find((it) => it.id === hoverObjId);
    if (o) {
      const d = objectDiamond(o);
      diamond(ctx, d.x, d.y, d.hw, d.hh);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Objects. Draw the selected one last so its label stays readable.
  const selected = selectedId ? state.objects.find((o) => o.id === selectedId) : null;
  for (const o of state.objects) {
    if (o !== selected) drawObject(ctx, state, o);
  }
  if (selected) drawObject(ctx, state, selected, { selected: true });

  // Ghost preview for a new object
  if (ghost) drawObject(ctx, state, ghost.obj, { ghost: true, invalid: !ghost.valid });
}
