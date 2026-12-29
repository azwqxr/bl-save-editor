/* BL save editor - editor engine: document state, undo/redo, selection, clipboard and the canvas view.
   No DOM other than the canvas it is given; the UI lives in app.js. */
(function (global) {
  "use strict";

  const F = global.BLFormat, D = global.BLData;
  const GRID = F.GRID;
  const MAX_HISTORY = 100;

  /* the three views: which axes are horizontal / vertical, and which one is the "layer" */
  const PLANES = {
    top:   { u: "x", v: "z", l: "y", flip: false, label: "Top (X / Z, layer = Y)" },
    front: { u: "x", v: "y", l: "z", flip: true,  label: "Front (X / Y, layer = Z)" },
    side:  { u: "z", v: "y", l: "x", flip: true,  label: "Side (Z / Y, layer = X)" },
  };

  const listeners = {};
  const on = (evt, fn) => ((listeners[evt] = listeners[evt] || []).push(fn), fn);
  const emit = (evt, data) => (listeners[evt] || []).forEach((fn) => fn(data));

  const state = {
    components: [],
    endsWithSemicolon: false,
    selection: new Set(),
    clipboard: [],
    plane: "top",
    layer: 0,
    zoom: 24,
    originX: 40,
    originY: 40,
    showGrid: true,
    showGhost: true,
    showWires: false,
    tool: "select",
    placeId: null,
    dirty: false,
    fileName: "",
  };

  let undoStack = [];
  let redoStack = [];

  /* ---------------- helpers ---------------- */
  const byUid = (uid) => state.components.find((c) => c.uid === uid);
  const placed = (c) => !c.problem; // components that have a position
  const selected = () => state.components.filter((c) => state.selection.has(c.uid));
  const axes = () => PLANES[state.plane];

  function snapshot() {
    return { comps: state.components.map(F.clone), sel: [...state.selection], semi: state.endsWithSemicolon };
  }
  function restore(s) {
    state.components = s.comps.map(F.clone);
    state.selection = new Set(s.sel.filter((u) => state.components.some((c) => c.uid === u)));
    state.endsWithSemicolon = s.semi;
  }
  function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
    redoStack = [];
  }
  function changed(markDirty = true) {
    if (markDirty) state.dirty = true;
    emit("change");
    emit("selection");
  }

  /* run a mutation as one undoable step */
  function edit(fn) {
    pushUndo();
    const result = fn();
    changed();
    return result;
  }

  function undo() {
    if (!undoStack.length) return false;
    redoStack.push(snapshot());
    restore(undoStack.pop());
    changed();
    return true;
  }
  function redo() {
    if (!redoStack.length) return false;
    undoStack.push(snapshot());
    restore(redoStack.pop());
    changed();
    return true;
  }
  function discardLastUndo() { undoStack.pop(); }
  const canUndo = () => undoStack.length > 0;
  const canRedo = () => redoStack.length > 0;

  /* ---------------- document ---------------- */
  function load(text, { append = false, history = true } = {}) {
    const parsed = F.parse(text);
    if (history) pushUndo(); else { undoStack = []; redoStack = []; }
    if (append) {
      state.components.push(...parsed.components);
      state.selection = new Set(parsed.components.map((c) => c.uid));
    } else {
      state.components = parsed.components;
      state.endsWithSemicolon = parsed.endsWithSemicolon;
      state.selection = new Set();
      state.layer = 0;
    }
    changed(history);
    return parsed.components.length;
  }
  function reset() {
    undoStack = []; redoStack = [];
    state.components = []; state.selection = new Set(); state.endsWithSemicolon = false;
    state.layer = 0; state.fileName = "";
    state.dirty = false;
    emit("change"); emit("selection");
  }
  function toText(selectionOnly = false) {
    const list = selectionOnly ? selected() : state.components;
    return F.encode(list, selectionOnly ? false : state.endsWithSemicolon);
  }
  function markSaved() { state.dirty = false; emit("change"); }

  /* ---------------- selection ---------------- */
  function select(uids, { add = false } = {}) {
    if (!add) state.selection = new Set();
    for (const u of uids) state.selection.add(u);
    emit("selection");
  }
  function toggle(uid) {
    if (state.selection.has(uid)) state.selection.delete(uid); else state.selection.add(uid);
    emit("selection");
  }
  function clearSelection() { if (state.selection.size) { state.selection = new Set(); emit("selection"); } }
  function selectAll(layerOnly) {
    const a = axes();
    select(state.components.filter((c) => placed(c) && (!layerOnly || c[a.l] === state.layer)).map((c) => c.uid));
  }

  /* ---------------- editing ---------------- */
  function addComponent(id, pos, { record = true } = {}) {
    const c = F.blank(id);
    Object.assign(c, { x: 0, y: 0, z: 0 }, pos);
    const apply = () => { state.components.push(c); state.selection = new Set([c.uid]); };
    if (record) edit(apply); else { apply(); changed(); }
    return c;
  }
  function addAtCell(id, u, v, opts) {
    const a = axes();
    const pos = { x: 0, y: 0, z: 0 };
    pos[a.u] = u; pos[a.v] = v; pos[a.l] = state.layer;
    return addComponent(id, pos, opts);
  }
  function remove(uids, { record = true } = {}) {
    const set = new Set(uids);
    if (!set.size) return 0;
    const apply = () => {
      state.components = state.components.filter((c) => !set.has(c.uid));
      for (const u of set) state.selection.delete(u);
    };
    if (record) edit(apply); else { apply(); changed(); }
    return set.size;
  }
  function removeSelected() { return remove([...state.selection]); }

  /* patch: any of id, x, y, z, rot, mat, color, custom, world, wire */
  function setFields(uids, patch) {
    const targets = uids.map(byUid).filter(Boolean);
    if (!targets.length) return;
    edit(() => {
      for (const c of targets) {
        if (patch.id !== undefined && patch.id !== "") c.id = patch.id;
        for (const k of ["x", "y", "z"]) {
          if (patch[k] !== undefined && Number.isInteger(patch[k]) && placed(c)) c[k] = Math.max(0, Math.min(GRID - 1, patch[k]));
        }
        if (patch.rot !== undefined && patch.rot !== "") c.rot = patch.rot[0];
        if (patch.mat !== undefined) c.mat = patch.mat;
        if (patch.color) c.color = { ...patch.color };
        if (["custom", "world", "wire"].some((k) => patch[k] !== undefined) && placed(c)) {
          const t = F.parseTail(c.tail);
          for (const k of ["custom", "world", "wire"]) if (patch[k] !== undefined) t[k] = patch[k];
          c.tail = F.buildTail(t);
        }
        if (c.raw !== null && placed(c)) c.raw = null;
      }
    });
  }

  /* move everything selected; returns false if it would leave the 0..255 build area */
  function moveBy(uids, d, { record = true } = {}) {
    const targets = uids.map(byUid).filter((c) => c && placed(c));
    for (const c of targets) {
      for (const k of ["x", "y", "z"]) {
        const n = c[k] + (d[k] || 0);
        if (n < 0 || n >= GRID) return false;
      }
    }
    const apply = () => targets.forEach((c) => { for (const k of ["x", "y", "z"]) c[k] += d[k] || 0; });
    if (record) edit(apply); else { apply(); changed(); }
    return true;
  }

  /* copies keep their custom data but not their world ID or wires (those would clash with the originals) */
  function cloneForCopy(c) {
    const n = F.clone(c);
    n.uid = F.nextUid();
    if (placed(n)) { const t = F.parseTail(n.tail); n.tail = F.buildTail({ custom: t.custom, world: "", wire: "" }); }
    return n;
  }
  function copy() {
    state.clipboard = selected().filter(placed).map(F.clone);
    emit("clipboard");
    return state.clipboard.length;
  }
  function cut() { const n = copy(); removeSelected(); return n; }
  /* paste with the top-left of the copied block at the given cell of the current layer (or offset by one) */
  function paste(cell) {
    if (!state.clipboard.length) return 0;
    const a = axes();
    const minU = Math.min(...state.clipboard.map((c) => c[a.u]));
    const minV = Math.min(...state.clipboard.map((c) => c[a.v]));
    const dl = state.layer - state.clipboard[0][a.l];
    const du = cell ? cell.u - minU : 1, dv = cell ? cell.v - minV : 1;
    const fresh = state.clipboard.map(cloneForCopy);
    for (const c of fresh) {
      c[a.u] = Math.max(0, Math.min(GRID - 1, c[a.u] + du));
      c[a.v] = Math.max(0, Math.min(GRID - 1, c[a.v] + dv));
      c[a.l] = Math.max(0, Math.min(GRID - 1, c[a.l] + (cell ? dl : 0)));
      c.raw = null;
    }
    edit(() => { state.components.push(...fresh); state.selection = new Set(fresh.map((c) => c.uid)); });
    return fresh.length;
  }
  function duplicate() {
    const sel = selected().filter(placed);
    if (!sel.length) return 0;
    const a = axes();
    const fresh = sel.map(cloneForCopy);
    for (const c of fresh) {
      c[a.u] = Math.min(GRID - 1, c[a.u] + 1);
      c.raw = null;
    }
    edit(() => { state.components.push(...fresh); state.selection = new Set(fresh.map((c) => c.uid)); });
    return fresh.length;
  }

  /* ---------------- view / geometry ---------------- */
  const displayV = (v) => (axes().flip ? GRID - 1 - v : v);
  const cellToScreen = (u, v) => ({ x: state.originX + u * state.zoom, y: state.originY + displayV(v) * state.zoom });
  function screenToCell(sx, sy) {
    const u = Math.floor((sx - state.originX) / state.zoom);
    const dv = Math.floor((sy - state.originY) / state.zoom);
    return { u, v: axes().flip ? GRID - 1 - dv : dv };
  }
  const inGrid = (cell) => cell.u >= 0 && cell.u < GRID && cell.v >= 0 && cell.v < GRID;

  function componentsAtCell(u, v, layer = state.layer) {
    const a = axes();
    return state.components.filter((c) => placed(c) && c[a.l] === layer && c[a.u] === u && c[a.v] === v);
  }
  const topAtCell = (u, v) => { const l = componentsAtCell(u, v); return l.length ? l[l.length - 1] : null; };
  function inRect(u0, v0, u1, v1) {
    const a = axes();
    const [lu, hu] = [Math.min(u0, u1), Math.max(u0, u1)], [lv, hv] = [Math.min(v0, v1), Math.max(v0, v1)];
    return state.components.filter((c) => placed(c) && c[a.l] === state.layer && c[a.u] >= lu && c[a.u] <= hu && c[a.v] >= lv && c[a.v] <= hv);
  }

  function setPlane(p) {
    if (!PLANES[p] || p === state.plane) return;
    state.plane = p; state.layer = 0;
    fit(); emit("view");
  }
  function setLayer(n) {
    n = Math.max(0, Math.min(GRID - 1, n | 0));
    if (n === state.layer) return;
    state.layer = n; emit("view");
  }
  function setZoom(z, anchor) {
    const old = state.zoom;
    state.zoom = Math.max(4, Math.min(80, z));
    if (anchor) { // keep the cell under the anchor point fixed
      const k = state.zoom / old;
      state.originX = anchor.x - (anchor.x - state.originX) * k;
      state.originY = anchor.y - (anchor.y - state.originY) * k;
    }
    emit("view");
  }

  let canvas = null, ctx = null, viewW = 0, viewH = 0, dpr = 1;

  /* bring all components of the current layer (or the whole selection) into view */
  function fit() {
    if (!canvas) return;
    const a = axes();
    let list = selected().filter(placed);
    if (!list.length) list = state.components.filter((c) => placed(c) && c[a.l] === state.layer);
    if (!list.length) list = state.components.filter(placed);
    if (!list.length) { state.zoom = 24; state.originX = 40; state.originY = 40; emit("view"); return; }
    const us = list.map((c) => c[a.u]), vs = list.map((c) => displayV(c[a.v]));
    const minU = Math.min(...us), maxU = Math.max(...us), minV = Math.min(...vs), maxV = Math.max(...vs);
    const w = maxU - minU + 3, h = maxV - minV + 3;
    state.zoom = Math.max(6, Math.min(48, Math.floor(Math.min(viewW / w, viewH / h))));
    state.originX = viewW / 2 - ((minU + maxU + 1) / 2) * state.zoom;
    state.originY = viewH / 2 - ((minV + maxV + 1) / 2) * state.zoom;
    emit("view");
  }

  /* ---------------- best-effort wire decoding (experimental) ---------------- */
  /* Reads the wire section the way the original editor assumed it was laid out. If a reference
     doesn't match any component's world ID the link is simply skipped. Nothing here is ever written back. */
  function decodeWires() {
    const worlds = new Map();
    for (const c of state.components) if (placed(c)) { const w = F.parseTail(c.tail).world; if (w) worlds.set(w, c); }
    const links = [];
    for (const c of state.components) {
      if (!placed(c)) continue;
      const w = F.parseTail(c.tail).wire;
      if (!w) continue;
      const parts = w.split(/(?=[.*])/);
      parts.forEach((part, i) => {
        const m = i === 0 ? /^.(?:.)_.(.+)$/.exec(part) : /^\.(.)(.+)$/.exec(part);
        const ref = m ? (i === 0 ? m[1] : m[2]) : "";
        const target = ref && (worlds.get(ref.slice(0, -1)) || worlds.get(ref));
        if (target && target !== c) links.push({ from: c.uid, to: target.uid });
      });
    }
    return links;
  }

  /* ---------------- drawing ---------------- */
  const BG = "#232b3d", GRID_LINE = "rgba(255,255,255,.07)", GRID_BOLD = "rgba(255,255,255,.16)";
  const luminance = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const rgb = (c, a = 1) => `rgba(${c.r},${c.g},${c.b},${a})`;
  const labelCache = new Map();
  function label(c) {
    const item = D.item(c.id);
    if (!item) return "?";
    if (!labelCache.has(item.name)) {
      const words = item.name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
      labelCache.set(item.name, words.length === 1 ? words[0].slice(0, 3) : words.map((w) => w[0]).join("").slice(0, 3).toUpperCase());
    }
    return labelCache.get(item.name);
  }

  function draw(overlay) {
    if (!ctx) return;
    const a = axes(), z = state.zoom;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#151a28";
    ctx.fillRect(0, 0, viewW, viewH);

    const x0 = state.originX, y0 = state.originY, size = GRID * z;
    ctx.fillStyle = BG;
    ctx.fillRect(x0, y0, size, size);

    if (state.showGrid && z >= 8) {
      ctx.lineWidth = 1;
      const uMin = Math.max(0, Math.floor(-x0 / z)), uMax = Math.min(GRID, Math.ceil((viewW - x0) / z));
      const vMin = Math.max(0, Math.floor(-y0 / z)), vMax = Math.min(GRID, Math.ceil((viewH - y0) / z));
      ctx.beginPath();
      for (let i = uMin; i <= uMax; i++) { const x = Math.round(x0 + i * z) + .5; ctx.moveTo(x, y0 + vMin * z); ctx.lineTo(x, y0 + vMax * z); }
      for (let j = vMin; j <= vMax; j++) { const y = Math.round(y0 + j * z) + .5; ctx.moveTo(x0 + uMin * z, y); ctx.lineTo(x0 + uMax * z, y); }
      ctx.strokeStyle = GRID_LINE; ctx.stroke();
      ctx.beginPath();
      for (let i = Math.ceil(uMin / 16) * 16; i <= uMax; i += 16) { const x = Math.round(x0 + i * z) + .5; ctx.moveTo(x, y0 + vMin * z); ctx.lineTo(x, y0 + vMax * z); }
      for (let j = Math.ceil(vMin / 16) * 16; j <= vMax; j += 16) { const y = Math.round(y0 + j * z) + .5; ctx.moveTo(x0 + uMin * z, y); ctx.lineTo(x0 + uMax * z, y); }
      ctx.strokeStyle = GRID_BOLD; ctx.stroke();
    }
    ctx.strokeStyle = "#5a6a8a"; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, y0 + .5, size, size);

    const visible = (sx, sy) => sx + z >= 0 && sy + z >= 0 && sx <= viewW && sy <= viewH;
    const cellRect = (c) => { const p = cellToScreen(c[a.u], c[a.v]); return p; };

    /* the layer below, faintly, for context */
    if (state.showGhost && state.layer > 0) {
      ctx.globalAlpha = 0.22;
      for (const c of state.components) {
        if (!placed(c) || c[a.l] !== state.layer - 1) continue;
        const p = cellRect(c); if (!visible(p.x, p.y)) continue;
        ctx.fillStyle = rgb(c.color); ctx.fillRect(p.x + 1, p.y + 1, z - 2, z - 2);
      }
      ctx.globalAlpha = 1;
    }

    /* components of this layer */
    const showText = z >= 16;
    ctx.font = `600 ${Math.max(8, Math.floor(z * 0.38))}px "Segoe UI", Tahoma, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const c of state.components) {
      if (!placed(c) || c[a.l] !== state.layer) continue;
      const p = cellRect(c); if (!visible(p.x, p.y)) continue;
      ctx.fillStyle = rgb(c.color); ctx.fillRect(p.x + 1, p.y + 1, z - 2, z - 2);
      ctx.strokeStyle = "rgba(0,0,0,.45)"; ctx.lineWidth = 1; ctx.strokeRect(p.x + 1.5, p.y + 1.5, z - 3, z - 3);
      if (!D.item(c.id)) { ctx.strokeStyle = "#ff5252"; ctx.setLineDash([3, 2]); ctx.strokeRect(p.x + 3, p.y + 3, z - 6, z - 6); ctx.setLineDash([]); }
      if (showText) {
        ctx.fillStyle = luminance(c.color) > 140 ? "#000" : "#fff";
        ctx.fillText(label(c), p.x + z / 2, p.y + z / 2 + 1);
      }
    }

    /* wires (experimental) */
    if (state.showWires) {
      ctx.lineWidth = 1.5; ctx.strokeStyle = "rgba(255,214,64,.85)";
      for (const l of decodeWires()) {
        const f = byUid(l.from), t = byUid(l.to);
        const pf = cellToScreen(f[a.u], f[a.v]), pt = cellToScreen(t[a.u], t[a.v]);
        ctx.beginPath(); ctx.moveTo(pf.x + z / 2, pf.y + z / 2); ctx.lineTo(pt.x + z / 2, pt.y + z / 2); ctx.stroke();
      }
    }

    /* selection */
    ctx.lineWidth = 2; ctx.strokeStyle = "#3da5ff";
    for (const c of state.components) {
      if (!state.selection.has(c.uid) || !placed(c)) continue;
      if (c[a.l] !== state.layer) { // selected but on another layer: small marker only
        continue;
      }
      const p = cellRect(c); if (!visible(p.x, p.y)) continue;
      ctx.strokeRect(p.x + 1, p.y + 1, z - 2, z - 2);
    }

    /* transient overlay: marquee / place preview / hover cell */
    if (overlay) {
      if (overlay.marquee) {
        const m = overlay.marquee;
        ctx.fillStyle = "rgba(61,165,255,.18)"; ctx.strokeStyle = "#3da5ff"; ctx.lineWidth = 1;
        ctx.fillRect(m.x, m.y, m.w, m.h); ctx.strokeRect(m.x + .5, m.y + .5, m.w, m.h);
      }
      if (overlay.hover && inGrid(overlay.hover)) {
        const p = cellToScreen(overlay.hover.u, overlay.hover.v);
        ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1; ctx.strokeRect(p.x + .5, p.y + .5, z - 1, z - 1);
      }
    }
  }

  function attachCanvas(el) {
    canvas = el; ctx = el.getContext("2d");
    resize();
  }
  function resize() {
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    viewW = Math.max(1, Math.floor(r.width)); viewH = Math.max(1, Math.floor(r.height));
    dpr = global.devicePixelRatio || 1;
    canvas.width = Math.floor(viewW * dpr); canvas.height = Math.floor(viewH * dpr);
    emit("view");
  }

  global.BLEditor = {
    state, PLANES, on, axes,
    load, reset, toText, markSaved,
    select, toggle, clearSelection, selectAll, selected,
    addAtCell, addComponent, remove, removeSelected, setFields, moveBy, edit, copy, cut, paste, duplicate,
    undo, redo, canUndo, canRedo, discardLastUndo,
    setPlane, setLayer, setZoom, fit, resize, attachCanvas, draw,
    cellToScreen, screenToCell, inGrid, topAtCell, componentsAtCell, inRect, byUid, placed,
    decodeWires, label,
    size: () => ({ w: viewW, h: viewH }),
    pushUndo, changed,
  };
})(typeof window !== "undefined" ? window : globalThis);
