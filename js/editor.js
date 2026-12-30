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
    flashOverride: null,
    mode: "2d",
    slice: false,
    placeRot: "A",
    placeId: null,
    version: 0,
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


  /* ---------------- footprints ---------------- */
  /* Each rotation code turns the whole footprint around the component's corner cell. "A" (+Z) is the
     unturned orientation the sizes in footprints.js are written for; the others are the quarter and half
     turns that point +Z at the named direction. Codes: A = back (+Z), I = front (-Z), E = right (+X),
     M = left (-X), B = up (+Y), L = down (-Y).
     NOTE: the game's own rotation rules aren't known to this editor - if parts turn the wrong way,
     fix the table below. */
  const ROTATE = {
    A: (x, y, z) => [x, y, z],
    I: (x, y, z) => [-x, y, -z],
    E: (x, y, z) => [z, y, -x],
    M: (x, y, z) => [-z, y, x],
    B: (x, y, z) => [x, z, -y],
    L: (x, y, z) => [x, -z, y],
  };
  const FP = () => global.BLFootprints;

  /* the box of cells a component fills: {x0,x1,y0,y1,z0,z1} (inclusive), not clipped to the grid */
  function extent(c) {
    const [w, hgt, d] = FP() ? FP().dims(c.id) : [1, 1, 1];
    const turn = ROTATE[c.rot] || ROTATE.A;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const ox of [0, w - 1]) for (const oy of [0, hgt - 1]) for (const oz of [0, d - 1]) {
      const p = turn(ox, oy, oz);
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
    }
    return { x0: c.x + lo[0], x1: c.x + hi[0], y0: c.y + lo[1], y1: c.y + hi[1], z0: c.z + lo[2], z1: c.z + hi[2] };
  }
  const insideGrid = (e) => e.x0 >= 0 && e.y0 >= 0 && e.z0 >= 0 && e.x1 < GRID && e.y1 < GRID && e.z1 < GRID;
  const overlaps = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0 && a.z0 <= b.z1 && a.z1 >= b.z0;
  const isMulti = (c) => { const e = extent(c); return e.x1 > e.x0 || e.y1 > e.y0 || e.z1 > e.z0; };
  /* the extent as plane coordinates for the current view: u/v cell ranges and the layer range */
  function planeBox(c) {
    const a = axes(), e = extent(c);
    return { u0: e[a.u + "0"], u1: e[a.u + "1"], v0: e[a.v + "0"], v1: e[a.v + "1"], l0: e[a.l + "0"], l1: e[a.l + "1"] };
  }
  const onLayer = (c, layer = state.layer) => { const b = planeBox(c); return b.l0 <= layer && layer <= b.l1; };

  /* could a new component go here? inside the build area and not overlapping anything */
  function canPlace(id, rot, pos, ignoreUid) {
    const probe = { id, rot, x: pos.x, y: pos.y, z: pos.z };
    const e = extent(probe);
    if (!insideGrid(e)) return false;
    return !state.components.some((c) => placed(c) && c.uid !== ignoreUid && overlaps(e, extent(c)));
  }
  /* shift a component back inside the build area if its footprint sticks out */
  function clampInside(c) {
    const e = extent(c);
    for (const k of ["x", "y", "z"]) {
      if (e[k + "1"] > GRID - 1) c[k] -= e[k + "1"] - (GRID - 1);
      if (e[k + "0"] < 0) c[k] += -e[k + "0"];
      c[k] = Math.max(0, Math.min(GRID - 1, c[k]));
    }
  }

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
    state.version++;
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
    state.dirty = false; state.version++;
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
    select(state.components.filter((c) => placed(c) && (!layerOnly || onLayer(c))).map((c) => c.uid));
  }

  /* ---------------- editing ---------------- */
  function addComponent(id, pos, { record = true, rot = "A" } = {}) {
    const c = F.blank(id);
    Object.assign(c, { x: 0, y: 0, z: 0, rot }, pos);
    const fixed = global.BLColors && global.BLColors.colorFor(id);
    if (fixed) c.color = fixed;
    const apply = () => { state.components.push(c); state.selection = new Set([c.uid]); };
    if (record) edit(apply); else { apply(); changed(); }
    return c;
  }

  function addAtCell(id, u, v, opts = {}) {
    const a = axes();
    const pos = { x: 0, y: 0, z: 0 };
    pos[a.u] = u; pos[a.v] = v; pos[a.l] = state.layer;
    if (!canPlace(id, state.placeRot, pos)) return null;
    return addComponent(id, pos, { ...opts, rot: state.placeRot });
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

  /* patch: any of id, x, y, z, rot, mat, color, custom, world, wire.
     Logic gates have a fixed colour: a colour patch skips them (and the count of skipped parts is returned),
     and changing a part to a gate type gives it that gate's colour. */
  function setFields(uids, patch) {
    const targets = uids.map(byUid).filter(Boolean);
    const out = { skippedColor: 0 };
    if (!targets.length) return out;
    const CL = global.BLColors;
    edit(() => {
      for (const c of targets) {
        if (patch.id !== undefined && patch.id !== "") {
          c.id = patch.id;
          const fixed = CL && CL.colorFor(c.id);
          if (fixed) c.color = fixed;
        }
        for (const k of ["x", "y", "z"]) {
          if (patch[k] !== undefined && Number.isInteger(patch[k]) && placed(c)) c[k] = Math.max(0, Math.min(GRID - 1, patch[k]));
        }
        if (patch.rot !== undefined && patch.rot !== "") c.rot = patch.rot[0];
        if (patch.mat !== undefined) c.mat = patch.mat;
        if (patch.color) { if (CL && CL.isLocked(c.id)) out.skippedColor++; else c.color = { ...patch.color }; }
        if (["custom", "world", "wire"].some((k) => patch[k] !== undefined) && placed(c)) {
          const t = F.parseTail(c.tail);
          for (const k of ["custom", "world", "wire"]) if (patch[k] !== undefined) t[k] = patch[k];
          c.tail = F.buildTail(t);
        }
      }
    });
    return out;
  }

  /* logic gates whose colour isn't the standard one (e.g. in an imported save) */
  function offColor() {
    const CL = global.BLColors;
    return CL ? state.components.filter((c) => placed(c) && CL.isLocked(c.id) && !CL.same(c.color, CL.colorFor(c.id))) : [];
  }
  /* set those gates to the standard colour (one undo step); returns how many changed */
  function applyStandardColors() {
    const list = offColor();
    if (!list.length) return 0;
    edit(() => list.forEach((c) => { c.color = global.BLColors.colorFor(c.id); }));
    return list.length;
  }

  /* move everything selected; returns false if it would leave the 0..255 build area */
  function moveBy(uids, d, { record = true } = {}) {
    const targets = uids.map(byUid).filter((c) => c && placed(c));
    for (const c of targets) {
      const e = extent(c);
      for (const k of ["x", "y", "z"]) {
        if (e[k + "0"] + (d[k] || 0) < 0 || e[k + "1"] + (d[k] || 0) >= GRID) return false;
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
    const minU = Math.min(...state.clipboard.map((c) => planeBox(c).u0));
    const minV = Math.min(...state.clipboard.map((c) => planeBox(c).v0));
    const dl = state.layer - state.clipboard[0][a.l];
    const du = cell ? cell.u - minU : 1, dv = cell ? cell.v - minV : 1;
    const fresh = state.clipboard.map(cloneForCopy);
    for (const c of fresh) {
      c[a.u] += du; c[a.v] += dv; c[a.l] += (cell ? dl : 0);
      clampInside(c);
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
      c[a.u] += 1;
      clampInside(c);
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
    return state.components.filter((c) => {
      if (!placed(c)) return false;
      const b = planeBox(c);
      return b.l0 <= layer && layer <= b.l1 && u >= b.u0 && u <= b.u1 && v >= b.v0 && v <= b.v1;
    });
  }

  const topAtCell = (u, v) => { const l = componentsAtCell(u, v); return l.length ? l[l.length - 1] : null; };
  function inRect(u0, v0, u1, v1) {
    const [lu, hu] = [Math.min(u0, u1), Math.max(u0, u1)], [lv, hv] = [Math.min(v0, v1), Math.max(v0, v1)];
    return state.components.filter((c) => {
      if (!placed(c)) return false;
      const b = planeBox(c);
      return b.l0 <= state.layer && state.layer <= b.l1 && b.u1 >= lu && b.u0 <= hu && b.v1 >= lv && b.v0 <= hv;
    });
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
    if (!list.length) list = state.components.filter((c) => placed(c) && onLayer(c));
    if (!list.length) list = state.components.filter(placed);
    if (!list.length) { state.zoom = 24; state.originX = 40; state.originY = 40; emit("view"); return; }
    const boxes = list.map(planeBox);
    const minU = Math.min(...boxes.map((b) => b.u0)), maxU = Math.max(...boxes.map((b) => b.u1));
    const dvs = boxes.flatMap((b) => [displayV(b.v0), displayV(b.v1)]);
    const minV = Math.min(...dvs), maxV = Math.max(...dvs);
    const w = maxU - minU + 3, h = maxV - minV + 3;
    state.zoom = Math.max(6, Math.min(48, Math.floor(Math.min(viewW / w, viewH / h))));
    state.originX = viewW / 2 - ((minU + maxU + 1) / 2) * state.zoom;
    state.originY = viewH / 2 - ((minV + maxV + 1) / 2) * state.zoom;
    emit("view");
  }



  /* which components share a cell with another one - they are "glitched" and flash in the views */
  let overlapCache = { version: -1, glitched: new Set(), where: new Map() };
  function overlapScan() {
    if (overlapCache.version === state.version) return overlapCache;
    const glitched = new Set(), where = new Map(), cells = new Map();
    let budget = 3000000;
    outer: for (const c of state.components) {
      if (!placed(c)) continue;
      const e = extent(c);
      for (let x = Math.max(0, e.x0); x <= Math.min(GRID - 1, e.x1); x++)
        for (let y = Math.max(0, e.y0); y <= Math.min(GRID - 1, e.y1); y++)
          for (let z = Math.max(0, e.z0); z <= Math.min(GRID - 1, e.z1); z++) {
            if (--budget < 0) break outer;
            const key = x + GRID * (y + GRID * z), other = cells.get(key);
            if (other === undefined) cells.set(key, c.uid);
            else if (other !== c.uid) { glitched.add(c.uid); glitched.add(other); if (!where.has(c.uid)) where.set(c.uid, [x, y, z]); }
          }
    }
    overlapCache = { version: state.version, glitched, where };
    return overlapCache;
  }
  const glitched = () => overlapScan().glitched;
  /* 0 or 1, flipping every second (tests can pin it with state.flashOverride) */
  const flashPhase = () => (state.flashOverride === null ? Math.floor(Date.now() / 1000) & 1 : state.flashOverride);
  const inverted = (c) => ({ r: 255 - c.r, g: 255 - c.g, b: 255 - c.b });
  /* the colour a component is drawn in right now: glitched ones flash to the inverse colour */
  const shownColor = (c) => (flashPhase() && glitched().has(c.uid) ? inverted(c.color) : c.color);

  /* format checks, plus footprint checks (overlaps, parts that stick out of the build area) */
  function validate() {
    const issues = F.validate(state.components, { skipPositions: true });
    const nameOf = (c) => (D.item(c.id) ? D.item(c.id).name : "Unknown (" + JSON.stringify(c.id) + ")");
    const placedList = state.components.filter(placed);
    const boxes = placedList.map((c) => ({ c, e: extent(c) }));
    for (const c of offColor()) {
      const std = global.BLColors.colorFor(c.id);
      issues.push({ uid: c.uid, level: "warning", text: nameOf(c) + " is not its standard colour (" + [std.r, std.g, std.b].join(",") + ") - " + global.BLColors.groupFor(c.id) + " have a fixed colour. Tools > Set gate colours to standard fixes it." });
    }
    for (const { c, e } of boxes) if (!insideGrid(e)) issues.push({ uid: c.uid, level: "warning", text: nameOf(c) + " extends outside the 0-255 build area." });
    for (const [uid, at] of overlapScan().where) {
      const c = byUid(uid);
      if (c) issues.push({ uid, level: "warning", text: nameOf(c) + " overlaps another component at " + at.join(",") + " (it flashes in the views)." });
    }
    return issues;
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

    /* a footprint as a screen rectangle in the current view */
    const screenBox = (c) => {
      const b = planeBox(c);
      const p0 = cellToScreen(b.u0, a.flip ? b.v1 : b.v0);   // top-left corner on screen
      const w = (b.u1 - b.u0 + 1) * z, hgt = (b.v1 - b.v0 + 1) * z;
      return { x: p0.x, y: p0.y, w, h: hgt, b };
    };
    const seen = (r) => r.x + r.w >= 0 && r.y + r.h >= 0 && r.x <= viewW && r.y <= viewH;

    /* the layer below, faintly, for context */
    if (state.showGhost && state.layer > 0) {
      ctx.globalAlpha = 0.22;
      for (const c of state.components) {
        if (!placed(c) || !onLayer(c, state.layer - 1) || onLayer(c)) continue;
        const r = screenBox(c); if (!seen(r)) continue;
        ctx.fillStyle = rgb(shownColor(c)); ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
      }
      ctx.globalAlpha = 1;
    }

    /* components that fill this layer (the corner cell is marked on multi-cell parts) */
    const showText = z >= 16;
    ctx.font = `600 ${Math.max(8, Math.floor(z * 0.38))}px "Segoe UI", Tahoma, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const c of state.components) {
      if (!placed(c) || !onLayer(c)) continue;
      const r = screenBox(c); if (!seen(r)) continue;
      const here = c[a.l] === state.layer;            // false = the part continues from another layer
      const multi = r.w > z + 1 || r.h > z + 1 || !here;
      ctx.globalAlpha = here ? 1 : 0.6;
      ctx.fillStyle = rgb(shownColor(c)); ctx.fillRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = multi ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.45)"; ctx.lineWidth = 1;
      ctx.strokeRect(r.x + 1.5, r.y + 1.5, r.w - 3, r.h - 3);
      if (multi && z >= 8) {                           // inner cell lines so the footprint reads as N cells
        ctx.strokeStyle = "rgba(0,0,0,.22)"; ctx.beginPath();
        for (let i = 1; i < r.w / z - 0.01; i++) { const x = Math.round(r.x + i * z) + .5; ctx.moveTo(x, r.y + 1); ctx.lineTo(x, r.y + r.h - 1); }
        for (let j = 1; j < r.h / z - 0.01; j++) { const y = Math.round(r.y + j * z) + .5; ctx.moveTo(r.x + 1, y); ctx.lineTo(r.x + r.w - 1, y); }
        ctx.stroke();
      }
      if (!D.item(c.id)) { ctx.strokeStyle = "#ff5252"; ctx.setLineDash([3, 2]); ctx.strokeRect(r.x + 3, r.y + 3, r.w - 6, r.h - 6); ctx.setLineDash([]); }
      if (here && multi) {                             // marker on the corner cell the save position refers to
        const p = cellToScreen(c[a.u], c[a.v]);
        ctx.fillStyle = "rgba(0,0,0,.65)"; ctx.fillRect(p.x + 1, p.y + 1, Math.min(7, z / 3), Math.min(7, z / 3));
      }
      if (showText) {
        ctx.fillStyle = luminance(shownColor(c)) > 140 ? "#000" : "#fff";
        const p = cellToScreen(c[a.u], c[a.v]);
        ctx.fillText(label(c), multi && r.w > z ? r.x + r.w / 2 : p.x + z / 2, multi && r.h > z ? r.y + r.h / 2 + 1 : p.y + z / 2 + 1);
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
      if (!state.selection.has(c.uid) || !placed(c) || !onLayer(c)) continue;
      const r = screenBox(c); if (!seen(r)) continue;
      ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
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
    decodeWires, label, extent, planeBox, canPlace, insideGrid, isMulti, onLayer, validate, clampInside, ROTATE, offColor, applyStandardColors, glitched, flashPhase, shownColor,
    size: () => ({ w: viewW, h: viewH }),
    pushUndo, changed,
  };
})(typeof window !== "undefined" ? window : globalThis);
