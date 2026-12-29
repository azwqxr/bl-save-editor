/* BL save editor - user interface: menus, toolbar, palette, inspector, canvas input and dialogs. */
(function () {
  "use strict";

  const E = window.BLEditor, F = window.BLFormat, D = window.BLData;
  const h = Hideout.h;
  const st = E.state;
  const $ = (id) => document.getElementById(id);
  const AUTOSAVE_KEY = "blse.autosave";

  Hideout.page({
    title: "BL save editor",
    width: 1360,
    height: 9999,
    flush: true,
    status: "BL save editor",
    home: false,
    onready: init,
  });

  function init() {
    const statusEl = document.querySelector(".hd-status span");
    const canvas = $("bl-canvas"), wrap = $("bl-canvas-wrap");
    let hover = null, drag = null, marquee = null, spaceDown = false, drawQueued = false, lastMessage = "";

    E.attachCanvas(canvas);

    /* ---------------- drawing & status ---------------- */
    function scheduleDraw() {
      if (drawQueued) return;
      drawQueued = true;
      requestAnimationFrame(() => { drawQueued = false; E.draw({ marquee, hover }); });
    }
    function say(text, isError) { lastMessage = text; updateStatus(); if (isError) console.warn(text); }
    function updateStatus() {
      if (!statusEl) return;
      const n = st.components.length, s = st.selection.size;
      const issues = F.validate(st.components).length;
      const parts = [n + (n === 1 ? " component" : " components")];
      if (s) parts.push(s + " selected");
      if (issues) parts.push(issues + (issues === 1 ? " problem" : " problems"));
      if (st.dirty && n) parts.push("autosaved");
      statusEl.textContent = parts.join(" - ") + (lastMessage ? "   |   " + lastMessage : "");
    }
    function updateCoords() {
      const a = E.axes(), el = $("bl-coords");
      if (hover && E.inGrid(hover)) el.textContent = a.u.toUpperCase() + " " + hover.u + "   " + a.v.toUpperCase() + " " + hover.v + "   layer " + a.l.toUpperCase() + " " + st.layer;
      else el.textContent = "layer " + a.l.toUpperCase() + " " + st.layer;
    }

    /* ---------------- toolbar ---------------- */
    for (const [key, p] of Object.entries(E.PLANES)) $("bl-plane").append(h("option", { value: key }, p.label));

    function syncToolbar() {
      $("bl-plane").value = st.plane;
      $("bl-layer").value = st.layer;
      $("bl-layer-label").textContent = "Layer (" + E.axes().l.toUpperCase() + ")";
      $("bl-zoom").textContent = Math.round((st.zoom / 24) * 100) + "%";
      document.querySelectorAll("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === st.tool)));
      canvas.style.cursor = { select: "default", pan: "grab", place: "crosshair", erase: "crosshair" }[st.tool];
      document.querySelectorAll("[data-cmd]").forEach((b) => {
        const c = b.dataset.cmd;
        if (c === "edit.undo") b.disabled = !E.canUndo();
        if (c === "edit.redo") b.disabled = !E.canRedo();
        if (["edit.cut", "edit.copy", "edit.duplicate", "edit.delete"].includes(c)) b.disabled = !st.selection.size;
        if (c === "edit.paste") b.disabled = !st.clipboard.length;
        const checks = { "view.grid": st.showGrid, "view.ghost": st.showGhost, "view.wires": st.showWires, "view.palette": !$("bl-palette").hidden, "view.inspector": !$("bl-inspector").hidden };
        if (c in checks) b.classList.toggle("checked", checks[c]);
      });
      $("bl-hint").hidden = st.components.length > 0;
    }
    $("bl-plane").addEventListener("change", (e) => E.setPlane(e.target.value));
    $("bl-layer").addEventListener("change", (e) => { E.setLayer(parseInt(e.target.value, 10) || 0); });

    function setTool(t) { st.tool = t; syncToolbar(); scheduleDraw(); }

    /* ---------------- palette ---------------- */
    const idLabel = (id) => id.replace(/[\x00-\x1f]/g, (c) => "\\x" + c.charCodeAt(0).toString(16).padStart(2, "0"));
    const paletteList = $("bl-palette-list");
    function buildPalette() {
      paletteList.replaceChildren();
      for (const cat of D.CATEGORIES) {
        const box = h("details", { open: true, "data-cat": cat }, h("summary", {}, cat));
        for (const it of D.ITEMS.filter((i) => i.category === cat)) {
          box.append(h("button", {
            type: "button", class: "bl-item", "data-id": it.id, title: it.desc || it.name,
            "data-q": (it.name + " " + it.id + " " + it.desc).toLowerCase(),
            onclick: () => { st.placeId = it.id; markPalette(); setTool("place"); say("Placing: " + it.name + ". Click the grid."); },
            ondblclick: () => addAtView(it.id),
          }, h("span", {}, it.name), h("small", {}, idLabel(it.id))));
        }
        paletteList.append(box);
      }
    }
    function markPalette() {
      paletteList.querySelectorAll(".bl-item").forEach((b) => b.classList.toggle("active", b.dataset.id === st.placeId));
    }
    $("bl-search").addEventListener("input", (e) => {
      const q = e.target.value.trim().toLowerCase();
      paletteList.querySelectorAll(".bl-item").forEach((b) => { b.hidden = q && !b.dataset.q.includes(q); });
      paletteList.querySelectorAll("details").forEach((d) => {
        const any = [...d.querySelectorAll(".bl-item")].some((b) => !b.hidden);
        d.hidden = !any; if (q) d.open = true;
      });
    });
    function addAtView(id) {
      const { w, h: vh } = E.size();
      let cell = E.screenToCell(w / 2, vh / 2);
      cell.u = Math.max(0, Math.min(F.GRID - 1, cell.u)); cell.v = Math.max(0, Math.min(F.GRID - 1, cell.v));
      for (let i = 0; i < F.GRID && E.componentsAtCell(cell.u, cell.v).length; i++) cell.u = (cell.u + 1) % F.GRID;
      E.addAtCell(id, cell.u, cell.v);
      say("Added " + D.item(id).name + ".");
    }

    /* ---------------- inspector ---------------- */
    const optGroups = (select, keep) => {
      select.replaceChildren();
      if (keep) select.append(h("option", { value: "" }, keep));
      for (const cat of D.CATEGORIES) {
        const g = h("optgroup", { label: cat });
        for (const it of D.ITEMS.filter((i) => i.category === cat)) g.append(h("option", { value: it.id }, it.name + "  [" + idLabel(it.id) + "]"));
        select.append(g);
      }
    };
    const optList = (select, list, keep) => {
      select.replaceChildren();
      if (keep) select.append(h("option", { value: "" }, keep));
      for (const o of list) select.append(h("option", { value: o.code }, o.name + (o.code ? "  [" + o.code + "]" : "")));
    };
    optGroups($("f-id")); optGroups($("m-id"), "- keep -");
    optList($("f-rot"), D.ROTATIONS.map((r) => ({ code: r.code, name: r.name })));
    optList($("m-rot"), D.ROTATIONS.map((r) => ({ code: r.code, name: r.name })), "- keep -");
    optList($("f-mat"), D.MATERIALS); optList($("m-mat"), D.MATERIALS, "- keep -");

    const setVal = (el, v) => { if (document.activeElement !== el) el.value = v; };
    function ensureOption(select, value, text) {
      select.querySelectorAll("[data-dyn]").forEach((o) => o.remove());
      if (![...select.options].some((o) => o.value === value)) select.prepend(h("option", { value, "data-dyn": "1" }, text));
    }

    function refreshInspector() {
      const sel = E.selected();
      $("bl-insp-none").hidden = sel.length > 0;
      $("bl-insp-single").hidden = sel.length !== 1;
      $("bl-insp-multi").hidden = sel.length < 2;
      if (sel.length === 1) {
        const c = sel[0], ok = E.placed(c);
        $("bl-insp-problem").hidden = ok;
        $("bl-insp-problem").textContent = c.problem || "";
        $("bl-insp-fields").hidden = !ok;
        ensureOption($("f-id"), c.id, "Unknown [" + idLabel(c.id) + "]");
        setVal($("f-id"), c.id);
        if (ok) {
          setVal($("f-x"), c.x); setVal($("f-y"), c.y); setVal($("f-z"), c.z);
          ensureOption($("f-rot"), c.rot, c.rot + " (unknown)"); setVal($("f-rot"), c.rot); setVal($("f-rotcode"), c.rot);
          setVal($("f-color"), F.toHex(c.color)); setVal($("f-hex"), F.toHex(c.color));
          ensureOption($("f-mat"), c.mat, c.mat + " (unknown)"); setVal($("f-mat"), c.mat);
          const t = F.parseTail(c.tail);
          setVal($("f-custom"), t.custom); setVal($("f-world"), t.world); setVal($("f-wire"), t.wire);
        }
        let raw = ""; try { raw = F.encodeComponent(c); } catch (e) { raw = "(cannot encode: " + e.message + ")"; }
        $("f-raw").value = raw;
      } else if (sel.length > 1) {
        $("bl-multi-count").textContent = sel.length + " components selected";
      }
    }
    const one = () => { const s = E.selected(); return s.length === 1 ? s[0] : null; };
    const patchOne = (patch) => { const c = one(); if (c) E.setFields([c.uid], patch); };
    const intOr = (el, fallback) => { const n = Number(el.value); return Number.isInteger(n) ? n : fallback; };

    $("f-id").addEventListener("change", (e) => patchOne({ id: e.target.value }));
    for (const k of ["x", "y", "z"]) $("f-" + k).addEventListener("change", (e) => {
      const n = Number(e.target.value);
      if (!Number.isInteger(n) || n < 0 || n >= F.GRID) { say("Positions are whole numbers from 0 to 255.", true); refreshInspector(); return; }
      patchOne({ [k]: n });
    });
    $("f-rot").addEventListener("change", (e) => patchOne({ rot: e.target.value }));
    $("f-rotcode").addEventListener("change", (e) => { if (e.target.value) patchOne({ rot: e.target.value[0] }); else refreshInspector(); });
    $("f-color").addEventListener("change", (e) => patchOne({ color: F.fromHex(e.target.value) }));
    $("f-hex").addEventListener("change", (e) => {
      const c = F.fromHex(e.target.value);
      if (c) patchOne({ color: c }); else { say("Colour must look like #ff8800.", true); refreshInspector(); }
    });
    $("f-mat").addEventListener("change", (e) => patchOne({ mat: e.target.value }));
    const tailField = (id, key, banned) => $(id).addEventListener("change", (e) => {
      const bad = [...banned].find((ch) => e.target.value.includes(ch));
      if (bad) {
        say(key + " can't contain \"" + bad + "\" - it is used to structure the save string.", true);
        const c = one(); e.target.value = c ? F.parseTail(c.tail)[key] : ""; // put back what is stored
        return;
      }
      patchOne({ [key]: e.target.value });
    });
    tailField("f-custom", "custom", ";=^"); tailField("f-world", "world", ";^"); tailField("f-wire", "wire", ";");
    $("f-delete").addEventListener("click", () => E.removeSelected());

    $("m-apply").addEventListener("click", () => {
      const patch = {};
      if ($("m-id").value) patch.id = $("m-id").value;
      if ($("m-rot").value) patch.rot = $("m-rot").value;
      if ($("m-mat").value !== "") patch.mat = $("m-mat").value;
      if ($("m-setcolor").checked) patch.color = F.fromHex($("m-color").value);
      if (!Object.keys(patch).length) { say("Nothing to apply - choose a value first."); return; }
      E.setFields([...st.selection], patch);
    });
    $("m-move").addEventListener("click", () => {
      const d = { x: intOr($("m-dx"), 0), y: intOr($("m-dy"), 0), z: intOr($("m-dz"), 0) };
      if (!E.moveBy([...st.selection], d)) say("Can't move: that would leave the 0-255 build area.", true);
    });
    $("m-delete").addEventListener("click", () => E.removeSelected());

    /* ---------------- canvas input ---------------- */
    const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const isAdditive = (e) => e.shiftKey || e.ctrlKey || e.metaKey;

    function placeAt(cell, record) {
      if (!st.placeId) { say("Pick a component in the list first."); return false; }
      if (!E.inGrid(cell) || E.componentsAtCell(cell.u, cell.v).length) return false;
      E.addAtCell(st.placeId, cell.u, cell.v, { record });
      return true;
    }
    function eraseAt(cell, record) {
      if (!E.inGrid(cell)) return;
      const top = E.topAtCell(cell.u, cell.v);
      if (top) E.remove([top.uid], { record });
    }

    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("pointerdown", (e) => {
      canvas.focus();
      const p = pt(e), cell = E.screenToCell(p.x, p.y);
      canvas.setPointerCapture(e.pointerId);
      if (e.button === 1 || e.button === 2 || spaceDown || st.tool === "pan") {
        drag = { type: "pan", sx: p.x, sy: p.y, ox: st.originX, oy: st.originY };
        canvas.style.cursor = "grabbing"; return;
      }
      if (e.button !== 0) return;
      if (st.tool === "select") {
        const hit = E.inGrid(cell) ? E.topAtCell(cell.u, cell.v) : null;
        if (hit) {
          if (isAdditive(e)) { E.toggle(hit.uid); drag = null; return; }
          if (!st.selection.has(hit.uid)) E.select([hit.uid]);
          drag = { type: "move", start: cell, applied: { u: 0, v: 0 }, pushed: false };
        } else {
          const base = isAdditive(e) ? new Set(st.selection) : new Set();
          if (!isAdditive(e)) E.clearSelection();
          drag = { type: "marquee", sx: p.x, sy: p.y, base };
        }
      } else if (st.tool === "place") {
        E.pushUndo(); drag = { type: "paint", seen: new Set(), changed: false };
        if (placeAt(cell, false)) drag.changed = true;
        drag.seen.add(cell.u + "," + cell.v);
      } else if (st.tool === "erase") {
        E.pushUndo(); drag = { type: "erase", seen: new Set(), changed: false };
        const before = st.components.length; eraseAt(cell, false);
        drag.changed = st.components.length !== before; drag.seen.add(cell.u + "," + cell.v);
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      const p = pt(e), cell = E.screenToCell(p.x, p.y);
      hover = cell; updateCoords();
      if (drag) {
        if (drag.type === "pan") {
          st.originX = drag.ox + (p.x - drag.sx); st.originY = drag.oy + (p.y - drag.sy);
        } else if (drag.type === "move") {
          const a = E.axes();
          const want = { u: cell.u - drag.start.u, v: cell.v - drag.start.v };
          const step = { u: want.u - drag.applied.u, v: want.v - drag.applied.v };
          if (step.u || step.v) {
            if (!drag.pushed) { E.pushUndo(); drag.pushed = true; }
            const d = { x: 0, y: 0, z: 0 }; d[a.u] = step.u; d[a.v] = step.v;
            if (E.moveBy([...st.selection], d, { record: false })) drag.applied = want;
          }
        } else if (drag.type === "marquee") {
          marquee = { x: Math.min(p.x, drag.sx), y: Math.min(p.y, drag.sy), w: Math.abs(p.x - drag.sx), h: Math.abs(p.y - drag.sy) };
          const c0 = E.screenToCell(drag.sx, drag.sy);
          const hits = E.inRect(c0.u, c0.v, cell.u, cell.v).map((c) => c.uid);
          E.select([...drag.base, ...hits]);
        } else if (drag.type === "paint" || drag.type === "erase") {
          const key = cell.u + "," + cell.v;
          if (!drag.seen.has(key)) {
            drag.seen.add(key);
            if (drag.type === "paint") { if (placeAt(cell, false)) drag.changed = true; }
            else { const before = st.components.length; eraseAt(cell, false); if (st.components.length !== before) drag.changed = true; }
          }
        }
      }
      scheduleDraw();
    });

    const endDrag = () => {
      if (drag && (drag.type === "paint" || drag.type === "erase") && !drag.changed) E.discardLastUndo();
      drag = null; marquee = null; syncToolbar(); scheduleDraw();
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("pointerleave", () => { if (!drag) { hover = null; updateCoords(); scheduleDraw(); } });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = pt(e);
      E.setZoom(st.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), p);
    }, { passive: false });

    /* ---------------- dialogs ---------------- */
    const dialogs = {};
    function dialog(id, title, width, buildContent) {
      if (dialogs[id] && dialogs[id].open) { dialogs[id].rec.wb && dialogs[id].rec.wb.focus(); dialogs[id].refresh && dialogs[id].refresh(); return dialogs[id]; }
      const entry = { open: true, refresh: null, rec: null };
      const body = h("div", { class: "bl-dialog" });
      buildContent(body, entry);
      entry.rec = Hideout.popup({ id: "bl-" + id, title, width, content: body, onclose: () => { entry.open = false; } });
      dialogs[id] = entry;
      return entry;
    }
    const closeDialog = (id) => { const d = dialogs[id]; if (d && d.open && d.rec.wb) d.rec.wb.close(); };

    function ask(title, message, yesLabel, onYes) {
      const body = h("div", { class: "bl-dialog" }, h("p", {}, message),
        h("div", { class: "hd-actions" },
          h("button", { type: "button", class: "default", onclick: () => { win.rec.wb.close(); onYes(); } }, yesLabel),
          h("button", { type: "button", onclick: () => win.rec.wb.close() }, "Cancel")));
      const win = { rec: Hideout.popup({ id: "bl-ask", title, width: 380, content: body }) };
    }
    const confirmReplace = (then) => (st.components.length && st.dirty
      ? ask("Replace current save?", "The current save has changes. It is kept in your browser's autosave, but loading something else replaces what's on screen (you can still Undo).", "Replace", then)
      : then());

    function afterLoad(count, label) {
      E.fit();
      const issues = F.validate(st.components).length;
      say(label + ": " + count + " component" + (count === 1 ? "" : "s") + (issues ? ", " + issues + " problem(s) found - see Tools > Check save." : "."));
    }

    function importDialog() {
      dialog("import", "Import save string", 520, (body, entry) => {
        const ta = h("textarea", { rows: 10, spellcheck: "false", placeholder: "Paste a Build Logic save string here..." });
        const msg = h("div", { class: "bl-msg" });
        const run = (append) => {
          const text = ta.value.trim();
          if (!text) { msg.className = "bl-msg err"; msg.textContent = "Paste a save string first."; return; }
          const go = () => { const n = E.load(text, { append }); afterLoad(n, append ? "Added" : "Imported"); closeDialog("import"); };
          append ? go() : confirmReplace(go);
        };
        body.append(h("label", {}, "Paste a Build Logic save string", ta), msg,
          h("div", { class: "hd-actions" },
            h("button", { type: "button", class: "default", onclick: () => run(false) }, "Replace current save"),
            h("button", { type: "button", onclick: () => run(true) }, "Add to current save"),
            h("button", { type: "button", onclick: () => $("bl-file").click() }, "Open file...")));
        entry.refresh = () => ta.focus();
        setTimeout(() => ta.focus(), 0);
      });
    }

    function exportDialog() {
      dialog("export", "Export save string", 520, (body, entry) => {
        const ta = h("textarea", { rows: 10, readonly: true, spellcheck: "false" });
        const only = h("input", { type: "checkbox", id: "bl-exp-sel" });
        const info = h("div", { class: "bl-msg" });
        const fill = () => {
          const text = E.toText(only.checked);
          ta.value = text;
          const n = only.checked ? st.selection.size : st.components.length;
          info.className = "bl-msg"; info.textContent = n + " component(s), " + text.length + " characters.";
        };
        only.addEventListener("change", fill);
        entry.refresh = fill; fill();
        body.append(h("label", { class: "bl-check" }, only, " Selected components only"), ta, info,
          h("div", { class: "hd-actions" },
            h("button", { type: "button", class: "default", onclick: () => copyText(ta.value, info) }, "Copy"),
            h("button", { type: "button", onclick: () => downloadText(ta.value) }, "Download .txt")));
      });
    }
    async function copyText(text, msgEl) {
      try { await navigator.clipboard.writeText(text); msgEl.className = "bl-msg"; msgEl.textContent = "Copied to the clipboard."; }
      catch { const t = h("textarea", {}); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); msgEl.className = ok ? "bl-msg" : "bl-msg err"; msgEl.textContent = ok ? "Copied to the clipboard." : "Couldn't copy - select the text and press Ctrl+C."; }
    }
    function downloadText(text) {
      const name = (st.fileName || "build-logic-save").replace(/\.[^.]*$/, "") + ".txt";
      const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
      const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      E.markSaved(); say("Saved " + name + ".");
    }

    function validateDialog() {
      dialog("validate", "Check save for problems", 560, (body, entry) => {
        const holder = h("div");
        entry.refresh = () => {
          const issues = F.validate(st.components);
          holder.replaceChildren();
          if (!issues.length) { holder.append(h("p", {}, st.components.length ? "No problems found." : "There is nothing to check yet.")); return; }
          const rows = issues.map((i) => h("tr", { "data-uid": i.uid, onclick: () => jumpTo(i.uid) }, h("td", {}, i.level), h("td", {}, i.text)));
          holder.append(h("p", {}, issues.length + " problem(s). Click a row to jump to it."),
            h("div", { class: "bl-scroll sunken-panel" }, h("table", { class: "interactive" }, h("thead", {}, h("tr", {}, h("th", {}, "Level"), h("th", {}, "Problem"))), h("tbody", {}, rows))));
        };
        entry.refresh();
        body.append(holder);
      });
    }
    function jumpTo(uid) {
      const c = E.byUid(uid); if (!c) return;
      E.select([uid]);
      if (E.placed(c)) { E.setLayer(c[E.axes().l]); E.fit(); }
    }

    function shortcutsDialog() {
      const rows = [["Ctrl+O / Ctrl+S", "Open / save a file"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+C / X / V / D", "Copy / cut / paste / duplicate"], ["Delete", "Delete selection"],
        ["Ctrl+A", "Select the layer"], ["Ctrl+Shift+A", "Select everything"], ["Arrow keys", "Move selection one cell"], ["Page Up / Page Down", "Change layer"],
        ["V  H  P  E", "Select / pan / place / erase tool"], ["Space + drag, middle-drag", "Pan the view"], ["Mouse wheel", "Zoom"], ["+  -  F", "Zoom in / out / fit"], ["Shift or Ctrl + click", "Add to selection"]];
      dialog("shortcuts", "Keyboard shortcuts", 400, (body) => body.append(h("table", { class: "bl-keys" }, h("tbody", {}, rows.map(([k, v]) => h("tr", {}, h("td", {}, k), h("td", {}, v)))))));
    }
    function aboutDialog() {
      dialog("about", "About BL save editor", 460, (body) => body.append(
        h("h3", {}, "BL save editor"),
        h("p", {}, "made by azwqxr. Built with 7.css and WinBox.js."),
        h("p", {}, "Save strings are read as: component ID, 4-character position, rotation, 4-character colour, optional material, then optional custom data, world ID and wire data. Anything the editor doesn't change - custom data, world IDs, wire data, and components it can't decode - is written back exactly as it was read."),
        h("p", {}, "Wire lines on the grid are an experimental guess at the wire format and are only drawn, never written. Pasted or duplicated copies don't carry their world ID or wires, since those would clash with the originals."),
        h("p", {}, "Your work is autosaved in this browser. Use Save or Export to keep a copy.")));
    }

    /* ---------------- files ---------------- */
    function openFile(file) {
      const reader = new FileReader();
      reader.onload = () => {
        let text = String(reader.result);
        if (text.trim().startsWith("{")) { try { const j = JSON.parse(text); text = j.saveString || j.save || j.data || text; } catch { /* plain text */ } }
        confirmReplace(() => { st.fileName = file.name; const n = E.load(text); afterLoad(n, "Opened " + file.name); closeDialog("import"); });
      };
      reader.onerror = () => say("Couldn't read that file.", true);
      reader.readAsText(file);
    }
    $("bl-file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) openFile(f); e.target.value = ""; });

    /* ---------------- commands ---------------- */
    const moveSel = (du, dv) => {
      if (!st.selection.size) return;
      const a = E.axes(), d = { x: 0, y: 0, z: 0 };
      d[a.u] = du; d[a.v] = a.flip ? -dv : dv;
      if (!E.moveBy([...st.selection], d)) say("Can't move: that would leave the 0-255 build area.", true);
    };
    const commands = {
      "file.new": () => (st.components.length ? ask("Start a new save?", "This clears the editor. Use Undo to bring it back, or Export first to keep a copy.", "New", () => { E.reset(); try { localStorage.removeItem(AUTOSAVE_KEY); } catch {} say("New save."); }) : E.reset()),
      "file.open": () => $("bl-file").click(),
      "file.save": () => downloadText(E.toText(false)),
      "file.import": importDialog,
      "file.export": exportDialog,
      "edit.undo": () => E.undo(), "edit.redo": () => E.redo(),
      "edit.cut": () => { const n = E.cut(); if (n) say("Cut " + n + "."); },
      "edit.copy": () => { const n = E.copy(); if (n) say("Copied " + n + "."); },
      "edit.paste": () => { const n = E.paste(hover && E.inGrid(hover) ? hover : null); if (n) say("Pasted " + n + "."); },
      "edit.duplicate": () => E.duplicate(),
      "edit.delete": () => E.removeSelected(),
      "edit.selectLayer": () => E.selectAll(true),
      "edit.selectAll": () => E.selectAll(false),
      "view.grid": () => { st.showGrid = !st.showGrid; syncToolbar(); scheduleDraw(); },
      "view.ghost": () => { st.showGhost = !st.showGhost; syncToolbar(); scheduleDraw(); },
      "view.wires": () => { st.showWires = !st.showWires; syncToolbar(); scheduleDraw(); },
      "view.palette": () => { $("bl-palette").hidden = !$("bl-palette").hidden; syncToolbar(); setTimeout(() => { E.resize(); scheduleDraw(); }, 0); },
      "view.inspector": () => { $("bl-inspector").hidden = !$("bl-inspector").hidden; syncToolbar(); setTimeout(() => { E.resize(); scheduleDraw(); }, 0); },
      "view.fit": () => E.fit(),
      "view.zoomIn": () => { const s = E.size(); E.setZoom(st.zoom * 1.25, { x: s.w / 2, y: s.h / 2 }); },
      "view.zoomOut": () => { const s = E.size(); E.setZoom(st.zoom / 1.25, { x: s.w / 2, y: s.h / 2 }); },
      "view.layerUp": () => E.setLayer(st.layer + 1), "view.layerDown": () => E.setLayer(st.layer - 1),
      "tool.select": () => setTool("select"), "tool.pan": () => setTool("pan"), "tool.place": () => setTool("place"), "tool.erase": () => setTool("erase"),
      "tools.validate": validateDialog,
      "help.shortcuts": shortcutsDialog, "help.about": aboutDialog,
    };

    /* menus */
    const menus = [...document.querySelectorAll(".bl-menu")];
    const closeMenus = () => menus.forEach((m) => { m.classList.remove("open"); m.querySelector(".bl-menu-list").hidden = true; });
    menus.forEach((m) => {
      const btn = m.querySelector(".bl-menu-btn"), list = m.querySelector(".bl-menu-list");
      const open = () => { closeMenus(); m.classList.add("open"); list.hidden = false; syncToolbar(); };
      btn.addEventListener("click", () => (list.hidden ? open() : closeMenus()));
      btn.addEventListener("pointerenter", () => { if (menus.some((x) => x.classList.contains("open")) && list.hidden) open(); });
    });
    document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".bl-menu")) closeMenus(); });
    document.querySelector(".bl-app").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cmd]");
      if (!b || b.disabled) return;
      closeMenus();
      const fn = commands[b.dataset.cmd];
      if (fn) fn();
    });

    /* keyboard */
    const typing = (t) => t && (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && !["checkbox", "button", "color"].includes(t.type)));
    document.addEventListener("keydown", (e) => {
      if (e.key === " " && !typing(e.target)) { if (!spaceDown) { spaceDown = true; canvas.style.cursor = "grab"; } if (e.target === canvas) e.preventDefault(); return; }
      if (typing(e.target) || e.target.closest && e.target.closest(".bl-dialog")) return;
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      let handled = true;
      if (mod && k === "z") (e.shiftKey ? E.redo() : E.undo());
      else if (mod && k === "y") E.redo();
      else if (mod && k === "c") commands["edit.copy"]();
      else if (mod && k === "x") commands["edit.cut"]();
      else if (mod && k === "v") commands["edit.paste"]();
      else if (mod && k === "d") commands["edit.duplicate"]();
      else if (mod && k === "a") (e.shiftKey ? commands["edit.selectAll"]() : commands["edit.selectLayer"]());
      else if (mod && k === "o") commands["file.open"]();
      else if (mod && k === "s") commands["file.save"]();
      else if (e.key === "Delete" || e.key === "Backspace") E.removeSelected();
      else if (e.key === "Escape") { E.clearSelection(); closeMenus(); }
      else if (e.key === "ArrowLeft") moveSel(-1, 0);
      else if (e.key === "ArrowRight") moveSel(1, 0);
      else if (e.key === "ArrowUp") moveSel(0, -1);
      else if (e.key === "ArrowDown") moveSel(0, 1);
      else if (e.key === "PageUp") E.setLayer(st.layer + 1);
      else if (e.key === "PageDown") E.setLayer(st.layer - 1);
      else if (!mod && (k === "+" || k === "=")) commands["view.zoomIn"]();
      else if (!mod && k === "-") commands["view.zoomOut"]();
      else if (!mod && k === "f") E.fit();
      else if (!mod && k === "v") setTool("select");
      else if (!mod && k === "h") setTool("pan");
      else if (!mod && k === "p") setTool("place");
      else if (!mod && k === "e") setTool("erase");
      else handled = false;
      if (handled) e.preventDefault();
    });
    document.addEventListener("keyup", (e) => { if (e.key === " ") { spaceDown = false; syncToolbar(); } });

    /* ---------------- wiring it together ---------------- */
    let saveTimer = null;
    E.on("change", () => {
      scheduleDraw(); syncToolbar(); updateStatus();
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { try { localStorage.setItem(AUTOSAVE_KEY, E.toText(false)); } catch { /* storage full or blocked */ } refreshOpenDialogs(); }, 600);
    });
    E.on("selection", () => { refreshInspector(); scheduleDraw(); updateStatus(); });
    E.on("view", () => { syncToolbar(); updateCoords(); scheduleDraw(); });
    E.on("clipboard", syncToolbar);
    const refreshOpenDialogs = () => Object.values(dialogs).forEach((d) => d.open && d.refresh && d.refresh());

    new ResizeObserver(() => { E.resize(); scheduleDraw(); }).observe(wrap);

    buildPalette(); markPalette();
    if (window.innerWidth < 900) { $("bl-palette").hidden = true; $("bl-inspector").hidden = true; }

    /* restore the last autosave */
    try {
      const saved = localStorage.getItem(AUTOSAVE_KEY);
      if (saved) { const n = E.load(saved, { history: false }); E.markSaved(); if (n) say("Restored your autosaved work (" + n + " components)."); }
    } catch { /* storage blocked */ }

    refreshInspector(); syncToolbar(); updateStatus(); updateCoords();
    setTimeout(() => { E.resize(); E.fit(); scheduleDraw(); }, 50);

    window.BLApp = { commands, say }; // handy for debugging from the console
  }
})();
