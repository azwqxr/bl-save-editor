/* BL save editor - save string format.

   A save string is a list of components joined by ";".
   Each component is:

       ID  POS(4)  ROT(1)  COLOR(4)  [MATERIAL(1)]  [tail]

   ID     one or two characters (see BLData.ITEMS)
   POS    4 chars of the 64-char alphabet, little-endian 6-bit groups of x + y*256 + z*65536
   COLOR  4 chars, same alphabet, groups of r + g*256 + b*65536
   tail   everything after the fixed part: "/custom" "=worldID" "^wires"

   Lossless guarantee: the tail (and anything that cannot be decoded) is kept as an opaque
   string, so a save that is imported and exported without edits comes back unchanged, and
   editing x/y/z/colour/rotation/material never rewrites the tail. */
(function (global) {
  "use strict";

  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#$";
  const LOOKUP = {};
  for (let i = 0; i < ALPHABET.length; i++) LOOKUP[ALPHABET[i]] = i;
  const GRID = 256;
  const DELIMS = "/=^";

  const isPosChar = (c) => LOOKUP[c] !== undefined;
  const isPosString = (s) => s.length === 4 && [...s].every(isPosChar);

  function pack24(n) {
    return ALPHABET[n & 63] + ALPHABET[(n >> 6) & 63] + ALPHABET[(n >> 12) & 63] + ALPHABET[(n >> 18) & 63];
  }
  function unpack24(s) {
    return LOOKUP[s[0]] | (LOOKUP[s[1]] << 6) | (LOOKUP[s[2]] << 12) | (LOOKUP[s[3]] << 18);
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function encodePosition(x, y, z) {
    for (const v of [x, y, z]) {
      if (!Number.isInteger(v) || v < 0 || v >= GRID) throw new RangeError("Position must be whole numbers from 0 to 255.");
    }
    return pack24(x + y * GRID + z * GRID * GRID);
  }
  function decodePosition(s) {
    const n = unpack24(s);
    return { x: n % GRID, y: Math.floor(n / GRID) % GRID, z: Math.floor(n / (GRID * GRID)) };
  }
  function encodeColor(c) {
    const r = clamp(Math.round(c.r), 0, 255), g = clamp(Math.round(c.g), 0, 255), b = clamp(Math.round(c.b), 0, 255);
    return pack24(r + g * 256 + b * 65536);
  }
  function decodeColor(s) {
    const n = unpack24(s);
    return { r: n & 255, g: (n >> 8) & 255, b: (n >> 16) & 255 };
  }
  const toHex = (c) => "#" + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, "0")).join("");
  function fromHex(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h).trim());
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  /* ---- tail: "/custom", "=worldID", "^wires" ---- */
  function parseTail(tail) {
    const out = { custom: "", world: "", wire: "" };
    let i = 0;
    while (i < tail.length) {
      const d = tail[i++];
      if (d === "^") { out.wire = tail.slice(i); break; }
      let end = tail.length;
      for (let j = i; j < tail.length; j++) {
        if (tail[j] === "^" || (d === "/" && tail[j] === "=")) { end = j; break; }
      }
      if (d === "/") out.custom = tail.slice(i, end);
      else if (d === "=") out.world = tail.slice(i, end);
      i = end;
    }
    return out;
  }
  function buildTail(t) {
    return (t.custom !== "" ? "/" + t.custom : "") + (t.world !== "" ? "=" + t.world : "") + (t.wire !== "" ? "^" + t.wire : "");
  }

  /* ---- components ---- */
  let uidCounter = 0;
  function blank(id) {
    return { uid: ++uidCounter, id, x: 0, y: 0, z: 0, rot: "A", color: { r: 255, g: 255, b: 255 }, mat: "", tail: "", raw: null, problem: "" };
  }

  /* Longest-match against the known IDs; unknown IDs fall back to the "#"/"%" two-character rule. */
  function readId(text, known) {
    if (known.has(text.slice(0, 2)) && text.length >= 2) return text.slice(0, 2);
    if (known.has(text[0])) return text[0];
    if ((text[0] === "#" || text[0] === "%") && text.length > 1) return text.slice(0, 2);
    return text[0];
  }

  function parseComponent(raw, known) {
    const c = blank("");
    c.raw = raw;
    c.id = readId(raw, known);
    let i = c.id.length;
    const pos = raw.substr(i, 4);
    const rot = raw[i + 4];
    const col = raw.substr(i + 5, 4);
    if (!isPosString(pos) || rot === undefined || !isPosString(col)) {
      c.problem = "Could not read the position/rotation/colour of this component; it is kept exactly as it was.";
      return c;
    }
    i += 9;
    Object.assign(c, decodePosition(pos));
    c.rot = rot;
    c.color = decodeColor(col);
    if (i < raw.length && !DELIMS.includes(raw[i])) c.mat = raw[i++];
    c.tail = raw.slice(i);
    c.raw = null; // decoded fine: re-encode from the fields
    return c;
  }

  function encodeComponent(c) {
    if (c.raw !== null) return c.raw;
    return c.id + encodePosition(c.x, c.y, c.z) + c.rot + encodeColor(c.color) + c.mat + c.tail;
  }

  function parse(text) {
    const known = new Set(global.BLData.ids());
    const cleaned = String(text).replace(/[\r\n]+/g, "").trim();
    const endsWithSemicolon = cleaned.endsWith(";");
    const components = cleaned.split(";").filter((s) => s.length).map((s) => parseComponent(s, known));
    return { components, endsWithSemicolon };
  }

  function encode(components, endsWithSemicolon) {
    const s = components.map(encodeComponent).join(";");
    return endsWithSemicolon && s ? s + ";" : s;
  }

  function validate(components, { skipPositions = false } = {}) {
    const issues = [];
    const worlds = new Map();
    const name = (c) => (global.BLData.item(c.id) ? global.BLData.item(c.id).name : "Unknown (" + JSON.stringify(c.id) + ")");
    for (const c of components) {
      if (c.problem) issues.push({ uid: c.uid, level: "error", text: name(c) + ": " + c.problem });
      if (!global.BLData.item(c.id)) issues.push({ uid: c.uid, level: "warning", text: "Unknown component ID " + JSON.stringify(c.id) + "." });
      if (!c.problem) {
        const t = parseTail(c.tail);
        if (t.world) {
          if (worlds.has(t.world)) issues.push({ uid: c.uid, level: "warning", text: name(c) + ": World ID \"" + t.world + "\" is also used by another component." });
          worlds.set(t.world, c.uid);
        }
      }
    }
    const at = new Map();
    for (const c of components) {
      if (c.problem || skipPositions) continue;
      const k = c.x + "," + c.y + "," + c.z;
      if (at.has(k)) issues.push({ uid: c.uid, level: "warning", text: name(c) + " shares the position " + k + " with another component." });
      else at.set(k, c.uid);
    }
    return issues;
  }

  global.BLFormat = {
    GRID, encodePosition, decodePosition, encodeColor, decodeColor, toHex, fromHex,
    parseTail, buildTail, blank, parse, encode, encodeComponent, validate,
    clone: (c) => ({ ...c, color: { ...c.color } }),
    nextUid: () => ++uidCounter,
  };
})(typeof window !== "undefined" ? window : globalThis);
