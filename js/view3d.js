/* BL save editor - 3D view.

   A small software renderer on a 2D canvas: perspective camera, flat-shaded cubes, painter's
   algorithm. No libraries. Y is up, X is right, Z points toward you when yaw = 0, which matches the
   Top / Front / Side views of the 2D editor.

   Multi-cell components are drawn from their real footprint. Small ones are split into unit cubes so
   they sort correctly against their neighbours; big flat ones (panels) are drawn as one slab. Faces that
   touch another cube are never drawn, which keeps dense builds fast. */
(function (global) {
  "use strict";

  const E = global.BLEditor, D = global.BLData;
  const st = E.state;
  const GRID = global.BLFormat.GRID;
  const NEAR = 0.15, TAN_HALF = Math.tan((50 * Math.PI) / 360);
  const SPLIT_LIMIT = 32;          // footprints up to this many cells become unit cubes
  const OCCUPY_LIMIT = 4096;       // big footprints only hide neighbour faces up to this many cells

  const cam = { yaw: 0.65, pitch: 0.55, dist: 40, tx: 8, ty: 2, tz: 8 };
  let canvas = null, ctx = null, W = 1, H = 1, dpr = 1;
  let cache = { key: "", items: [], bounds: null };

  /* face table: corner indices (bit0 = x1, bit1 = y1, bit2 = z1), visibility bit, shade */
  const FACES = [
    { bit: 1,  c: [1, 3, 7, 5], shade: 0.72 },   // +X
    { bit: 2,  c: [0, 4, 6, 2], shade: 0.60 },   // -X
    { bit: 4,  c: [2, 6, 7, 3], shade: 1.00 },   // +Y
    { bit: 8,  c: [0, 1, 5, 4], shade: 0.42 },   // -Y
    { bit: 16, c: [4, 5, 7, 6], shade: 0.86 },   // +Z
    { bit: 32, c: [0, 2, 3, 1], shade: 0.66 },   // -Z
  ];

  /* ---------------- scene ---------------- */
  function build() {
    const key = st.version + "|" + st.slice + "|" + st.layer;
    if (cache.key === key) return cache;
    const occ = new Set(), items = [], glitch = E.glitched();
    const k = (x, y, z) => x + GRID * (y + GRID * z);
    const bounds = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity };

    for (const c of st.components) {
      if (!E.placed(c)) continue;
      const e = E.extent(c);
      const x0 = Math.max(0, e.x0), x1 = Math.min(GRID - 1, e.x1);
      const y0 = Math.max(0, e.y0), y1 = Math.min(GRID - 1, st.slice ? Math.min(e.y1, st.layer) : e.y1);
      const z0 = Math.max(0, e.z0), z1 = Math.min(GRID - 1, e.z1);
      if (x1 < x0 || y1 < y0 || z1 < z0) continue;
      const cells = (x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1);
      const col = c.color;
      if (cells <= SPLIT_LIMIT) {
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
          occ.add(k(x, y, z));
          items.push({ x0: x, y0: y, z0: z, x1: x + 1, y1: y + 1, z1: z + 1, r: col.r, g: col.g, b: col.b, uid: c.uid, glitch: glitch.has(c.uid), mask: 63, unit: true });
        }
      } else {
        if (cells <= OCCUPY_LIMIT) for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) occ.add(k(x, y, z));
        items.push({ x0, y0, z0, x1: x1 + 1, y1: y1 + 1, z1: z1 + 1, r: col.r, g: col.g, b: col.b, uid: c.uid, glitch: glitch.has(c.uid), mask: 63, unit: false });
      }
      bounds.x0 = Math.min(bounds.x0, x0); bounds.x1 = Math.max(bounds.x1, x1 + 1);
      bounds.y0 = Math.min(bounds.y0, y0); bounds.y1 = Math.max(bounds.y1, y1 + 1);
      bounds.z0 = Math.min(bounds.z0, z0); bounds.z1 = Math.max(bounds.z1, z1 + 1);
    }
    const has = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < GRID && y < GRID && z < GRID && occ.has(k(x, y, z));
    for (const it of items) {
      if (!it.unit) continue;
      let m = 63;
      if (has(it.x0 + 1, it.y0, it.z0)) m &= ~1;
      if (has(it.x0 - 1, it.y0, it.z0)) m &= ~2;
      if (has(it.x0, it.y0 + 1, it.z0)) m &= ~4;
      if (has(it.x0, it.y0 - 1, it.z0)) m &= ~8;
      if (has(it.x0, it.y0, it.z0 + 1)) m &= ~16;
      if (has(it.x0, it.y0, it.z0 - 1)) m &= ~32;
      it.mask = m;
    }
    cache = { key, items, bounds: items.length ? bounds : null };
    return cache;
  }

  /* ---------------- camera ---------------- */
  function basis() {
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const eye = { x: cam.tx + cam.dist * cp * sy, y: cam.ty + cam.dist * sp, z: cam.tz + cam.dist * cp * cy };
    let f = { x: cam.tx - eye.x, y: cam.ty - eye.y, z: cam.tz - eye.z };
    const fl = Math.hypot(f.x, f.y, f.z); f = { x: f.x / fl, y: f.y / fl, z: f.z / fl };
    // right = f x up(0,1,0) = (-f.z, 0, f.x)
    let r = { x: -f.z, y: 0, z: f.x };
    const rl = Math.hypot(r.x, r.z) || 1; r = { x: r.x / rl, y: 0, z: r.z / rl };
    const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
    return { eye, f, r, u, focal: (H / 2) / TAN_HALF };
  }
  /* world -> screen; returns depth in the 3rd slot (<= NEAR means behind the camera) */
  function project(B, x, y, z, out, o) {
    const dx = x - B.eye.x, dy = y - B.eye.y, dz = z - B.eye.z;
    const cx = dx * B.r.x + dy * B.r.y + dz * B.r.z;
    const cy = dx * B.u.x + dy * B.u.y + dz * B.u.z;
    const cz = dx * B.f.x + dy * B.f.y + dz * B.f.z;
    out[o + 2] = cz;
    if (cz > NEAR) { out[o] = W / 2 + (cx / cz) * B.focal; out[o + 1] = H / 2 - (cy / cz) * B.focal; }
    else { out[o] = 0; out[o + 1] = 0; }
  }

  /* ---------------- frame: project, cull, sort ---------------- */
  let pool = new Float64Array(0);
  function frame(B) {
    const { items } = build();
    if (pool.length < items.length * 24) pool = new Float64Array(items.length * 24);
    const vis = [];
    const ex = B.eye.x, ey = B.eye.y, ez = B.eye.z;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      let side = 0;
      if (ex > it.x1) side |= 1; else if (ex < it.x0) side |= 2;
      if (ey > it.y1) side |= 4; else if (ey < it.y0) side |= 8;
      if (ez > it.z1) side |= 16; else if (ez < it.z0) side |= 32;
      const m = it.mask & side;
      if (!m) continue;
      const o = i * 24;
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, front = true;
      for (let c = 0; c < 8; c++) {
        project(B, c & 1 ? it.x1 : it.x0, c & 2 ? it.y1 : it.y0, c & 4 ? it.z1 : it.z0, pool, o + c * 3);
        if (pool[o + c * 3 + 2] <= NEAR) { front = false; break; }
        const sx = pool[o + c * 3], sy = pool[o + c * 3 + 1];
        if (sx < minX) minX = sx; if (sx > maxX) maxX = sx; if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
      }
      if (!front || maxX < 0 || minX > W || maxY < 0 || minY > H) continue;
      const cxm = (it.x0 + it.x1) / 2 - ex, cym = (it.y0 + it.y1) / 2 - ey, czm = (it.z0 + it.z1) / 2 - ez;
      vis.push({ i, it, m, d: cxm * cxm + cym * cym + czm * czm, size: Math.max(maxX - minX, maxY - minY) });
    }
    vis.sort((a, b) => b.d - a.d);   // far to near
    return vis;
  }

  const shadeCss = (it, s, flip) => {
    const r = flip ? 255 - it.r : it.r, g = flip ? 255 - it.g : it.g, b = flip ? 255 - it.b : it.b;
    return "rgb(" + ((r * s) | 0) + "," + ((g * s) | 0) + "," + ((b * s) | 0) + ")";
  };
  function facePath(o, face) {
    ctx.beginPath();
    for (let k = 0; k < 4; k++) { const p = o + face.c[k] * 3; if (k) ctx.lineTo(pool[p], pool[p + 1]); else ctx.moveTo(pool[p], pool[p + 1]); }
    ctx.closePath();
  }

  /* a world-space line, clipped against the near plane */
  function line(B, a, b) {
    const pa = [0, 0, 0], pb = [0, 0, 0];
    project(B, a[0], a[1], a[2], pa, 0); project(B, b[0], b[1], b[2], pb, 0);
    if (pa[2] <= NEAR && pb[2] <= NEAR) return;
    if (pa[2] <= NEAR || pb[2] <= NEAR) {
      const [near, far] = pa[2] <= NEAR ? [a, b] : [b, a];
      const dn = (pa[2] <= NEAR ? pa : pb)[2], df = (pa[2] <= NEAR ? pb : pa)[2];
      const t = (NEAR + 0.01 - dn) / (df - dn);
      const c = [near[0] + (far[0] - near[0]) * t, near[1] + (far[1] - near[1]) * t, near[2] + (far[2] - near[2]) * t];
      const pc = [0, 0, 0]; project(B, c[0], c[1], c[2], pc, 0);
      if (pa[2] <= NEAR) { ctx.moveTo(pc[0], pc[1]); ctx.lineTo(pb[0], pb[1]); } else { ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pc[0], pc[1]); }
      return;
    }
    ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]);
  }

  function draw() {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#1c2740"); g.addColorStop(1, "#0e1422");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    const B = basis(), scene = build(), bounds = scene.bounds;

    /* floor grid on y = 0 around the content */
    const gx0 = bounds ? Math.max(0, bounds.x0 - 6) : 0, gx1 = bounds ? Math.min(GRID, bounds.x1 + 6) : 16;
    const gz0 = bounds ? Math.max(0, bounds.z0 - 6) : 0, gz1 = bounds ? Math.min(GRID, bounds.z1 + 6) : 16;
    const stepG = Math.max(1, Math.ceil(Math.max(gx1 - gx0, gz1 - gz0) / 80));
    ctx.lineWidth = 1; ctx.strokeStyle = "rgba(160,185,235,.20)"; ctx.beginPath();
    for (let x = gx0 - (gx0 % stepG); x <= gx1; x += stepG) line(B, [x, 0, gz0], [x, 0, gz1]);
    for (let z = gz0 - (gz0 % stepG); z <= gz1; z += stepG) line(B, [gx0, 0, z], [gx1, 0, z]);
    ctx.stroke();

    /* cubes, far to near */
    const vis = frame(B), flash = E.flashPhase() === 1;
    for (const v of vis) {
      const o = v.i * 24;
      const flip = flash && v.it.glitch;
      ctx.strokeStyle = "rgba(0,0,0,.38)"; ctx.lineWidth = 1;
      for (const face of FACES) {
        if (!(v.m & face.bit)) continue;
        facePath(o, face);
        ctx.fillStyle = shadeCss(v.it, face.shade, flip); ctx.fill();
        if (v.size > 7) ctx.stroke();
      }
    }

    /* selection */
    if (st.selection.size) {
      ctx.lineWidth = 2; ctx.strokeStyle = "#5ab4ff"; ctx.fillStyle = "rgba(61,165,255,.38)";
      for (const v of vis) {
        if (!st.selection.has(v.it.uid)) continue;
        const o = v.i * 24;
        for (const face of FACES) { if (!(v.m & face.bit)) continue; facePath(o, face); ctx.fill(); ctx.stroke(); }
      }
    }

    /* axes at the corner of the content */
    const ax = bounds ? bounds.x0 : 0, az = bounds ? bounds.z0 : 0;
    const len = Math.max(2, cam.dist / 12);
    const axisLine = (to, color, label) => {
      ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); line(B, [ax, 0, az], to); ctx.stroke();
      const p = [0, 0, 0]; project(B, to[0], to[1], to[2], p, 0);
      if (p[2] > NEAR) { ctx.fillStyle = color; ctx.font = "bold 12px Segoe UI, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, p[0], p[1] - 8); }
    };
    axisLine([ax + len, 0, az], "#ff6b6b", "X"); axisLine([ax, len, az], "#6bff8a", "Y"); axisLine([ax, 0, az + len], "#6b9bff", "Z");

    if (!scene.items.length) {
      ctx.fillStyle = "#8f9db8"; ctx.font = "13px Segoe UI, sans-serif"; ctx.textAlign = "center";
      ctx.fillText("Nothing to show yet.", W / 2, H / 2);
    }
  }

  /* front-most component under a screen point, or null */
  function pick(sx, sy) {
    if (!ctx) return null;
    const B = basis(), vis = frame(B);
    for (let n = vis.length - 1; n >= 0; n--) {          // nearest first
      const v = vis[n], o = v.i * 24;
      for (const face of FACES) {
        if (!(v.m & face.bit)) continue;
        if (inQuad(sx, sy, o, face.c)) return v.it.uid;
      }
    }
    return null;
  }
  function inQuad(px, py, o, c) {
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) {
      const xi = pool[o + c[i] * 3], yi = pool[o + c[i] * 3 + 1], xj = pool[o + c[j] * 3], yj = pool[o + c[j] * 3 + 1];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /* ---------------- camera controls ---------------- */
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function orbit(dx, dy) { cam.yaw -= dx * 0.008; cam.pitch = clamp(cam.pitch + dy * 0.008, -1.5, 1.5); }
  function pan(dx, dy) {
    const B = basis(), k = (cam.dist * TAN_HALF * 2) / H;
    cam.tx += (-dx * B.r.x + dy * B.u.x) * k; cam.ty += (-dx * B.r.y + dy * B.u.y) * k; cam.tz += (-dx * B.r.z + dy * B.u.z) * k;
  }
  function zoom(factor) { cam.dist = clamp(cam.dist * factor, 3, 900); }
  function fit() {
    const { bounds } = build();
    let b = bounds;
    const sel = E.selected().filter(E.placed);
    if (sel.length) {
      const es = sel.map(E.extent);
      b = { x0: Math.min(...es.map((e) => e.x0)), x1: Math.max(...es.map((e) => e.x1)) + 1, y0: Math.min(...es.map((e) => e.y0)), y1: Math.max(...es.map((e) => e.y1)) + 1, z0: Math.min(...es.map((e) => e.z0)), z1: Math.max(...es.map((e) => e.z1)) + 1 };
    }
    if (!b) { Object.assign(cam, { tx: 8, ty: 2, tz: 8, dist: 40 }); return; }
    cam.tx = (b.x0 + b.x1) / 2; cam.ty = (b.y0 + b.y1) / 2; cam.tz = (b.z0 + b.z1) / 2;
    const radius = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0) / 2;
    cam.dist = clamp((radius / Math.sin((50 * Math.PI) / 360)) * 1.15, 8, 900);
  }

  function attach(el) { canvas = el; ctx = el.getContext("2d"); resize(); }
  function resize() {
    if (!canvas) return;
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, Math.floor(r.width)); H = Math.max(1, Math.floor(r.height));
    dpr = global.devicePixelRatio || 1;
    canvas.width = Math.floor(W * dpr); canvas.height = Math.floor(H * dpr);
  }

  global.BLView3D = { cam, attach, resize, draw, pick, orbit, pan, zoom, fit, project: (x, y, z) => { const o = [0, 0, 0]; project(basis(), x, y, z, o, 0); return o; }, stats: () => { const sc = build(); return { items: sc.items.length, bounds: sc.bounds }; } };
})(typeof window !== "undefined" ? window : globalThis);
