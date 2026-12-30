/* BL save editor - component footprints.

   Most components fill one grid cell. Some (beams, panels, EEPROMs, adders ...) fill several.
   A footprint is [X, Y, Z]: how many cells the component fills along each axis when it has the "+Z"
   rotation (rotation code A, the first one in the list). The save position is the component's corner
   cell, the one with the lowest X, Y and Z, so a [4, 1, 1] beam at x = 10 fills x 10 to 13.
   Other rotations turn the whole footprint around that corner cell (see BLEditor.extent).

   These sizes come from the list of dimensions you gave. Anything not listed is 1x1x1. To change
   one without editing this file use Tools > Component sizes in the editor; its "Copy as code" button
   writes out a DEFAULTS table to paste back in here.  */
(function (global) {
  "use strict";

  const DEFAULTS = {
    "-": [2, 1, 1],   // 2 Bit Multiplier
    ".": [2, 1, 1],   // 4 Bit Shifter Counter
    "\u0002": [2, 1, 1],   // Beam 1x2
    ",": [1, 2, 1],   // Chair
    "h": [2, 1, 1],   // Counter
    "#y": [1, 2, 1],   // Don't Press Button
    "+": [1, 2, 1],   // Door
    "#e": [2, 1, 1],   // Double Dabble Chip
    "=": [1, 2, 1],   // Electric Door
    "#H": [2, 1, 1],   // Inverted Double Dabble Chip
    "j": [2, 1, 1],   // Number Counter
    "#]": [2, 1, 1],   // Sign 1x2
    "#{": [2, 1, 1],   // Sign 1x2WATT  (assumed the same as Sign 1x2)
    "#}": [2, 1, 1],   // Sign 1x2WATT_Down  (assumed the same as Sign 1x2)
    "#-": [1, 2, 1],   // Solid Chair
    "S": [3, 1, 1],   // 4 Bit Register
    "\u0003": [3, 1, 1],   // Beam 1x3
    "#=": [4, 1, 1],   // 1 Bit 1:8 Demux
    "#0": [4, 1, 1],   // 8 Bit Buffer  (an 8-bit gate)
    "Z": [4, 1, 1],   // 8 Bit AND Gate
    "&": [4, 1, 1],   // 8 Bit NAND Gate
    "`": [4, 1, 1],   // 8 Bit NOR Gate
    "!": [4, 1, 1],   // 8 Bit OR Gate
    "i": [4, 1, 1],   // 8 Bit Shifter Counter
    "*": [4, 1, 1],   // 8 Bit XNOR Gate
    "@": [4, 1, 1],   // 8 Bit XOR Gate
    "#b": [4, 1, 1],   // Beam 1x4
    "#A": [4, 1, 1],   // Complex Counter
    "#7": [5, 1, 1],   // 8 Bit Register
    "%k": [5, 1, 1],   // 8 Bit Shift Register
    "%b": [5, 1, 1],   // 8 Bit Synchronous Randomizer
    "\u0004": [5, 1, 1],   // Beam 1x5
    "#+": [6, 1, 1],   // 4 Bit 4:1 Mux
    "#6": [6, 1, 1],   // 4 Bit Comparator
    "#_": [6, 1, 1],   // 8 Bit 2:1 Mux
    "\u0005": [6, 1, 1],   // Beam 1x6
    "%0": [2, 3, 1],   // Controllable Color Display
    "x": [2, 3, 1],   // HEX Color Display
    "<": [2, 3, 1],   // HEX Color Display 2
    "4": [2, 3, 1],   // HEX LCD Display
    "5": [2, 3, 1],   // HEX Pixel Color Display
    "y": [2, 3, 1],   // HEX Squared Color Display
    "#c": [7, 1, 1],   // Beam 1x7
    "#*": [8, 1, 1],   // 1 Bit 1:16 Demux
    "#[": [8, 1, 1],   // 16 Bit Shifter Counter
    "#W": [4, 1, 2],   // 8 Bit Adder
    "#N": [4, 1, 2],   // 8 Bit Divider
    "#L": [4, 1, 2],   // 8 Bit Multiplier
    "\u0006": [8, 1, 1],   // Beam 1x8
    "X": [8, 1, 1],   // EEPROM
    "%e": [8, 1, 1],   // Shared EEPROM  (same as EEPROM)
    "#!": [8, 1, 1],   // HTTP Transmitter
    "#h": [8, 1, 1],   // Transmitter
    "#<": [6, 1, 2],   // 4 Bit 16:1 Mux
    "#$": [6, 1, 2],   // 8 Bit 8:1 Mux
    "#X": [8, 1, 2],   // 16 Bit Adder
    "#O": [8, 1, 2],   // 16 Bit Divider
    "#d": [16, 1, 1],   // 16 Bit EEPROM
    "#M": [8, 1, 2],   // 16 Bit Multiplier
    "#8": [8, 8, 1],   // 16x16 RGB2 Panel
    "U": [8, 8, 1],   // 8x8 RGB2 Panel
    "6": [8, 8, 1],   // Barrier  (list says 8x8; depth of 1 assumed)
  };

  const KEY = "blse.footprints";
  const MAX = 64;
  let user = {};
  try { user = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { user = {}; }

  const valid = (d) => Array.isArray(d) && d.length === 3 && d.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX);
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(user)); } catch (e) { /* storage blocked */ } };

  const api = {
    MAX,
    dims(id) { return (valid(user[id]) && user[id]) || DEFAULTS[id] || [1, 1, 1]; },
    defaultDims(id) { return DEFAULTS[id] || [1, 1, 1]; },
    isCustom(id) { return valid(user[id]); },
    set(id, d) {
      if (!valid(d)) return false;
      const def = DEFAULTS[id] || [1, 1, 1];
      if (d.every((n, i) => n === def[i])) delete user[id]; else user[id] = d;
      persist(); return true;
    },
    reset() { user = {}; persist(); },
    /* every component whose size differs from 1x1x1 */
    multiCell() { return global.BLData.ITEMS.filter((i) => api.dims(i.id).some((n) => n > 1)).map((i) => i.id); },
    /* source text for the DEFAULTS table, built from the current sizes */
    asCode() {
      const rows = global.BLData.ITEMS.filter((i) => api.dims(i.id).some((n) => n > 1)).map((i) =>
        "    " + JSON.stringify(i.id) + ": [" + api.dims(i.id).join(", ") + "],   // " + i.name);
      return "const DEFAULTS = {\n" + rows.join("\n") + "\n};";
    },
  };
  global.BLFootprints = api;
})(typeof window !== "undefined" ? window : globalThis);
