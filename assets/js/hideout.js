/* ==========================================================================
   azwqxr's hideout - shared Windows 7 desktop
   7.css draws the windows, WinBox.js moves / stacks / resizes them.

   Hideout.page({...})    the page's main window (Close button disabled)
   Hideout.popup({...})   a closable popup window
   ========================================================================== */
(() => {
  "use strict";

  const VERSION = "hideout.js v5";
  window.__hdVersion = VERSION;

  const TASKBAR = 0; // no taskbar: windows may use the whole viewport
  const ROOT = new URL("../../", document.currentScript.src).href; // site root at any depth
  const url = (path) => ROOT + path;

  /* ---------------- helpers ---------------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return el;
  }
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));

  function go(a) {
    if (a.download) {
      const l = h("a", { href: a.href, download: "" });
      document.body.append(l); l.click(); l.remove();
    } else if (a.external) {
      window.open(a.href, "_blank", "noopener");
    } else {
      location.href = a.href;
    }
  }

  /* ---------------- windows ---------------- */
  const wins = []; // open windows, most recently used last

  function mark(rec) {
    const i = wins.indexOf(rec);
    if (i >= 0) wins.splice(i, 1);
    wins.push(rec);
    wins.forEach((r) => r.el.classList.toggle("active", r === rec));
  }
  function activate(rec) {
    mark(rec);
    rec.wb && rec.wb.focus();
  }
  function toggleMax(rec) {
    const wb = rec.wb;
    if (!wb) return;
    if (wb.max) wb.restore(); else wb.maximize();
    rec.bMax.setAttribute("aria-label", wb.max ? "Restore" : "Maximize");
  }
  function dispose(rec) {
    const i = wins.indexOf(rec);
    if (i >= 0) wins.splice(i, 1);
    const next = wins[wins.length - 1];
    if (next) mark(next);
  }

  function buildFrame(o, closable) {
    const bMin = h("button", { type: "button", "aria-label": "Minimize", disabled: true });
    const bMax = h("button", { type: "button", "aria-label": "Maximize" });
    const bClose = h("button", { type: "button", "aria-label": "Close", disabled: !closable });
    const bar = h("div", { class: "title-bar" },
      h("div", { class: "title-bar-text" }, o.title),
      h("div", { class: "title-bar-controls" }, bMin, bMax, bClose));

    const content = h("div", { class: "hd-content" + (o.flush ? " flush" : "") });
    const c = o.content;
    if (typeof c === "string") content.innerHTML = c;
    else if (c) content.append(...[].concat(c));

    const body = h("div", { class: "window-body" }, content,
      o.status != null && h("div", { class: "hd-status" },
        h("span", {}, o.status),
        o.home && h("a", { href: url("") }, "Home")));
    const el = h("div", { class: "window glass active hd-win" }, bar, body);
    return { el, bar, content, bMin, bMax, bClose };
  }

  function measure(el, width) {
    const box = h("div", { class: "hd-measure", style: `width:${width}px` }, el);
    document.body.append(box);
    const height = el.offsetHeight;
    el.remove(); box.remove();
    return height + 2;
  }

  /* WinBox with the full set of options; if this build of WinBox rejects them, retry with the bare minimum */
  function openWinBox(base, frame, closable) {
    const before = new Set(document.querySelectorAll(".winbox"));
    try {
      return new WinBox({
        ...base,
        class: ["hd", "no-header"].concat(closable ? [] : ["no-close"]),
        minwidth: 240, minheight: 120,
        top: 0, left: 0, right: 0, bottom: TASKBAR,
        border: 0,
        background: "transparent",
        mount: frame,
      });
    } catch (err) {
      console.warn("WinBox rejected the full options, retrying with minimal ones:", err);
      document.querySelectorAll(".winbox").forEach((n) => { if (!before.has(n)) n.remove(); });
      const wb = new WinBox(base);
      const root = wb.dom || wb.window;
      if (root && root.classList) root.classList.add("hd", "no-header");
      const body = wb.body || (root && root.querySelector(".wb-body"));
      if (body) { body.textContent = ""; body.append(frame); }
      return wb;
    }
  }

  let popupCount = 0;

  function createWindow(o) {
    const closable = o.closable !== false;
    const f = buildFrame(o, closable);

    const w = Math.min(o.width || 420, innerWidth - 12);
    let hgt = o.height == null || o.height === "auto" ? measure(f.el, w) : o.height;
    hgt = Math.min(hgt, innerHeight - TASKBAR - 12);

    const step = o.cascade ? (popupCount++ % 6) * 28 - 56 : 0;
    const x = o.x ?? clamp((innerWidth - w) / 2 + step, 6, Math.max(6, innerWidth - w - 6));
    const y = o.y ?? clamp((innerHeight - TASKBAR - hgt) / 2 + step, 6, Math.max(6, innerHeight - TASKBAR - hgt - 6));

    const rec = { el: f.el, bMax: f.bMax, wb: null };

    if (typeof window.WinBox !== "function") return fallback(rec, o, f, closable, x, y);

    const wb = openWinBox({
      title: o.title,
      x, y, width: w, height: hgt,
      onfocus: () => mark(rec),
      onclose: () => {
        if (!closable) return true;          // truthy = cancel the close
        dispose(rec);
        o.onclose && o.onclose(rec);
        return false;
      },
    }, f.el, closable);
    rec.wb = wb;
    // the window's root element, found from our own frame so it doesn't depend on WinBox internals
    const dom = f.el.closest(".winbox") || wb.dom || wb.window;
    rec.dom = dom;

    /* title bar: drag, double-click to maximize, 7.css buttons */
    f.bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button") || wb.max) return;
      const sx = e.clientX, sy = e.clientY, ox = wb.x, oy = wb.y;
      f.bar.setPointerCapture(e.pointerId);
      document.body.classList.add("hd-dragging");
      const move = (ev) => {
        const wpx = rec.dom.offsetWidth;
        wb.move(
          clamp(ox + ev.clientX - sx, 120 - wpx, innerWidth - 120),
          clamp(oy + ev.clientY - sy, 0, innerHeight - TASKBAR - 30));
      };
      const up = () => {
        f.bar.removeEventListener("pointermove", move);
        f.bar.removeEventListener("pointerup", up);
        f.bar.removeEventListener("pointercancel", up);
        document.body.classList.remove("hd-dragging");
      };
      f.bar.addEventListener("pointermove", move);
      f.bar.addEventListener("pointerup", up);
      f.bar.addEventListener("pointercancel", up);
    });
    f.bar.addEventListener("dblclick", (e) => { if (!e.target.closest("button")) toggleMax(rec); });
    f.bMax.addEventListener("click", () => toggleMax(rec));
    f.bClose.addEventListener("click", () => wb.close());
    if (rec.dom) rec.dom.addEventListener("pointerdown", () => mark(rec), true);

    wins.push(rec);
    mark(rec);
    wb.focus();
    o.onready && o.onready(rec, f.content);
    return rec;
  }

  /* no WinBox (CDN blocked)? show the same window, just not draggable */
  function fallback(rec, o, f, closable, x, y) {
    const box = h("div", { class: "hd-fallback", style: `left:${x}px;top:${y}px;width:${Math.min(o.width || 420, innerWidth - 12)}px` }, f.el);
    document.body.append(box);
    rec.wb = null;
    f.bMax.disabled = true;
    f.bClose.addEventListener("click", () => {
      if (!closable) return;
      box.remove(); dispose(rec); o.onclose && o.onclose(rec);
    });
    wins.push(rec);
    mark(rec);
    o.onready && o.onready(rec, f.content);
    return rec;
  }

  /* ---------------- popups (the old "cards") ---------------- */
  const popups = new Map();

  function popup(o) {
    const key = o.id || o.title;
    const existing = popups.get(key);
    if (existing) { activate(existing); return existing; }
    const rec = createWindow({
      ...o,
      cascade: true,
      closable: true,
      onclose: (r) => { popups.delete(key); o.onclose && o.onclose(r); },
    });
    popups.set(key, rec);
    return rec;
  }

  function popupBody(item) {
    return h("div", { class: "hd-popup" },
      h("div", { html: item.html || "" }),
      item.actions && item.actions.length > 0 && h("div", { class: "hd-actions" },
        item.actions.map((a) => h("button", { type: "button", class: a.primary ? "default" : "", disabled: !!a.disabled, onclick: () => go(a) }, a.label))));
  }

  function openItem(item) {
    let cleanup = null;
    const media = item.iframe || item.mount;
    let content;
    if (item.iframe) {
      content = h("iframe", {
        class: "hd-frame", src: item.iframe, title: item.title, allowfullscreen: true,
        allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
      });
    } else if (item.mount) {
      content = h("div", { class: "hd-player" });
    } else {
      content = popupBody(item);
    }
    return popup({
      id: item.id || item.title,
      title: item.title,
      width: item.width || 400,
      height: item.height || "auto",
      flush: !!media,
      content,
      onready: item.mount ? (rec, el) => { cleanup = item.mount(el.firstChild, rec); } : null,
      onclose: () => { if (typeof cleanup === "function") cleanup(); },
    });
  }

  /* ---------------- launcher ---------------- */
  function launcher(root, items) {
    root.classList.add("hd-launcher");
    return items.map((item) => {
      const tile = h("button", { class: "hd-tile", type: "button" },
        item.thumb && h("img", { src: item.thumb, alt: "", loading: "lazy" }),
        h("strong", {}, item.title),
        item.summary && h("span", {}, item.summary));
      tile.addEventListener("click", () => (item.open ? item.open() : item.href ? go(item) : openItem(item)));
      root.append(tile);
      return { item, tile };
    });
  }

  /* ---------------- main page window ---------------- */
  function page(o = {}) {
    const src = document.getElementById("page");
    const nodes = src ? [...src.childNodes] : [];
    try {
      let tiles = [];
      const holder = h("div", {}, nodes);
      const slot = holder.querySelector("#launcher");
      if (o.items && slot) tiles = launcher(slot, o.items);

      const rec = createWindow({
        title: o.title || document.title,
        width: o.width || 640,
        height: o.height,
        flush: o.flush,
        content: [...holder.childNodes],
        status: o.status ?? "azwqxr's hideout",
        home: o.home !== false,
        closable: false,
      });
      document.querySelectorAll(".hd-failmsg").forEach((e) => e.remove());
      if (src) src.remove();
      o.onready && o.onready(rec, tiles);
      return { rec, tiles };
    } catch (err) {
      console.error("Hideout failed to start:", err);
      const where = ((err && err.stack) || "").split("\n").slice(1, 3).map((l) => l.trim().replace(/^at /, "")).join(" <- ");
      window.__hdError = String((err && err.message) || err) + (where ? " @ " + where : "") + " [" + VERSION + "]";
      if (src && !src.childNodes.length) src.append(...nodes); // put the content back
      window.__hdReveal && window.__hdReveal();
      return null;
    }
  }

  /* ---------------- keep windows on screen ---------------- */
  addEventListener("resize", () => wins.forEach((r) => {
    const wb = r.wb;
    if (!wb || wb.max) return;
    if (!r.dom) return;
    const wpx = Math.min(r.dom.offsetWidth, innerWidth - 12);
    const hpx = Math.min(r.dom.offsetHeight, innerHeight - TASKBAR - 12);
    if (wpx !== r.dom.offsetWidth || hpx !== r.dom.offsetHeight) wb.resize(wpx, hpx);
    wb.move(clamp(wb.x, 6, Math.max(6, innerWidth - wpx - 6)), clamp(wb.y, 0, Math.max(0, innerHeight - TASKBAR - hpx)));
  }));

  window.Hideout = { page, popup, openItem, launcher, h, go, url, ROOT };
})();
