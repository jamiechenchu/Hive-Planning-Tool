// Publish for players: builds one HTML file with the map, the coordinates on
// hover, and a "Find your HQ" search box. Players open the file in a browser.
// Nothing in that file can change the plan.

import { toJSON } from './model.js';

async function readText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Cannot read ${url}`);
  return res.text();
}

// Read the source of the drawing code and the viewer.
export async function loadPlayerSources() {
  const base = import.meta.url;
  const [model, render, viewer] = await Promise.all([
    readText(new URL('./model.js', base)),
    readText(new URL('./render.js', base)),
    readText(new URL('./viewer.js', base)),
  ]);
  return { model, render, viewer };
}

// Turn the planner modules into plain script code: no import and no export lines.
export function toPlainScript(src) {
  return String(src)
    .replace(/^import\s[^;]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
    .replace(/^export\s+/gm, '');
}

// JSON that is safe inside a <script> tag.
function embedJSON(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const PLAYER_CSS = `
:root { --bg:#0d141b; --panel:#121c26; --line:#22313f; --text:#e6edf3; --muted:#8fa3b3; --accent:#35e3f4; }
* { box-sizing: border-box; }
html, body { margin:0; height:100%; background:var(--bg); color:var(--text); font:14px/1.4 "Segoe UI", system-ui, -apple-system, sans-serif; }
body { display:flex; flex-direction:column; height:100vh; }
.vhead { display:flex; align-items:center; gap:10px 16px; flex-wrap:wrap; padding:10px 14px; background:var(--panel); border-bottom:1px solid var(--line); }
.vbrand { flex:1 1 auto; min-width:0; }
.vbrand h1 { margin:0; font-size:17px; }
.vbrand p { margin:2px 0 0; color:var(--muted); font-size:12px; }
.vsearch { display:flex; align-items:center; gap:8px; }
.vsearch label { color:var(--muted); font-size:12.5px; white-space:nowrap; }
.vsearch input { width:230px; max-width:56vw; background:#0d1720; border:1px solid var(--line); border-radius:8px; color:var(--text); font:inherit; padding:7px 10px; outline:none; }
.vsearch input:focus { border-color:var(--accent); box-shadow:0 0 0 2px rgba(53,227,244,.18); }
#vstage { position:relative; flex:1; min-height:0; overflow:hidden; }
#vmap { display:block; width:100%; height:100%; touch-action:none; cursor:grab; }
#vmap.drag { cursor:grabbing; }
.vzoom { position:absolute; top:12px; right:12px; display:flex; gap:4px; background:rgba(18,28,38,.92); border:1px solid var(--line); border-radius:9px; padding:4px; }
.vzoom button { min-width:32px; height:30px; padding:0 8px; border:0; border-radius:6px; background:transparent; color:var(--text); font:inherit; font-size:14px; font-weight:600; cursor:pointer; }
.vzoom button:hover { background:rgba(53,227,244,.14); color:var(--accent); }
.vstatus { position:absolute; left:12px; bottom:12px; max-width:calc(100% - 24px); padding:7px 12px; background:rgba(13,20,27,.9); border:1px solid var(--line); border-radius:8px; color:var(--muted); font-size:12.5px; font-variant-numeric:tabular-nums; pointer-events:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.vpin { position:absolute; top:12px; left:50%; transform:translateX(-50%); min-width:200px; max-width:min(92vw, 440px); padding:9px 18px 11px; text-align:center; background:rgba(13,20,27,.96); border:1px solid var(--accent); border-radius:12px; box-shadow:0 8px 24px rgba(0,0,0,.5); pointer-events:none; }
.vpin[hidden] { display:none; }
.vpin.outside { border-color:#ff5d55; }
.vpin.outside .vpin-kind { color:#ff5d55; }
.vpin-kind { font-size:11.5px; color:var(--accent); font-weight:700; text-transform:uppercase; letter-spacing:.5px; }
.vpin-name { font-size:17px; font-weight:700; margin-top:2px; overflow-wrap:anywhere; }
.vpin-name:empty { display:none; }
.vpin-coord { font-size:22px; font-weight:800; font-variant-numeric:tabular-nums; margin-top:2px; letter-spacing:.3px; }
.vlegend { position:absolute; right:12px; bottom:12px; display:flex; gap:10px; flex-wrap:wrap; justify-content:flex-end; max-width:62%; padding:6px 10px; background:rgba(13,20,27,.9); border:1px solid var(--line); border-radius:8px; color:var(--muted); font-size:11.5px; pointer-events:none; }
.vlegend span { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
.vlegend i { display:inline-block; width:11px; height:11px; border-radius:3px; }
@media (max-width: 800px) { .vlegend { display:none; } .vpin-coord { font-size:19px; } }
`;

// Build the published file. `state` is the planner state. `sources` comes from loadPlayerSources().
export function buildPlayerHTML(state, sources) {
  const data = embedJSON(toJSON(state));
  const script = [toPlainScript(sources.model), toPlainScript(sources.render), toPlainScript(sources.viewer)].join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hive Seating Plan</title>
<link rel="icon" href="data:,">
<style>${PLAYER_CSS}</style>
</head>
<body>
<header class="vhead">
  <div class="vbrand">
    <h1>Hive Seating Plan</h1>
    <p>Hover over a tile to see its coordinate. Click a tile or an HQ to keep the coordinate on screen.</p>
  </div>
  <div class="vsearch">
    <label for="vfind">Find your HQ</label>
    <input id="vfind" type="search" list="vnames" placeholder="Type your name" autocomplete="off" spellcheck="false">
    <datalist id="vnames"></datalist>
  </div>
</header>
<main id="vstage">
  <canvas id="vmap"></canvas>
  <div class="vzoom">
    <button id="vzoom-out" type="button" title="Zoom out">−</button>
    <button id="vzoom-in" type="button" title="Zoom in">+</button>
    <button id="vfit" type="button" title="Show the whole map">Fit</button>
  </div>
  <div id="vpin" class="vpin" hidden>
    <div id="vpin-kind" class="vpin-kind"></div>
    <div id="vpin-name" class="vpin-name"></div>
    <div id="vpin-coord" class="vpin-coord"></div>
  </div>
  <div id="vstatus" class="vstatus">Move the pointer over a tile to see its coordinate. Drag to move the map. Scroll to zoom.</div>
  <div class="vlegend">
    <span><i style="background:rgba(53,227,244,.45);border:1px solid #35e3f4"></i>Territory</span>
    <span><i style="background:#616a78"></i>Mountain</span>
    <span><i style="background:#4a3427"></i>Mud</span>
    <span><i style="background:#22c55e"></i>HQ</span>
    <span><i style="background:#f29b45"></i>Building</span>
    <span><i style="background:#f6b466;border-radius:50%"></i>Out post</span>
  </div>
</main>
<script type="application/json" id="plan-data">${data}</script>
<script>
'use strict';
${script}
</script>
</body>
</html>
`;
}
