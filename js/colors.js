/* BL save editor - fixed colours of logic gates.

   Logic gates can't be recoloured: the colour belongs to the kind of gate, not to the individual part.
   The groups and RGB values below come straight from the colour list you gave; the ids are the save-string
   component ids. A component that isn't listed here (blocks, lights, buttons ...) can be coloured freely.
   To change a colour or move a component to another group, edit this table.  */
(function (global) {
  "use strict";

  const GROUPS = [
    {
      name: "8-bit and primitive gates, splitters",
      color: { r: 0, g: 255, b: 0 },
      // 8 Bit AND Gate, 8 Bit NAND Gate, 8 Bit NOR Gate, 8 Bit OR Gate, 8 Bit XNOR Gate, 8 Bit XOR Gate, 8 Bit Buffer, 8 Bit Splitter, AND Gate, NAND Gate, NOR Gate, NOT Gate, OR Gate, XNOR Gate, XOR Gate, Loaded Gate, Quick NOT, Splitter
      ids: ["Z", "&", "`", "!", "*", "@", "#0", "W", "1", "b", "c", "d", "e", "g", "2", "%1", "#S", "f"],
    },
    {
      name: "math gates",
      color: { r: 0, g: 255, b: 0 },
      // 8 Bit Adder, 8 Bit Divider, 8 Bit Multiplier, 16 Bit Adder, 16 Bit Divider, 16 Bit Multiplier, 2 Bit Multiplier, Full Adder, Full Subtractor, 4 Bit Comparator, Double Dabble Chip, Inverted Double Dabble Chip
      ids: ["#W", "#N", "#L", "#X", "#O", "#M", "-", "m", "P", "#6", "#e", "#H"],
    },
    {
      name: "multiplexers / demultiplexers",
      color: { r: 0, g: 255, b: 0 },
      // 1 Bit 1:16 Demux, 1 Bit 1:8 Demux, 4 Bit 16:1 Mux, 4 Bit 4:1 Mux, 8 Bit 2:1 Mux, 8 Bit 8:1 Mux
      ids: ["#*", "#=", "#<", "#+", "#_", "#$"],
    },
    {
      name: "counters",
      color: { r: 0, g: 251, b: 255 },
      // Counter, Number Counter, Complex Counter, Complex Number Counter, 4 Bit Shifter Counter, 8 Bit Shifter Counter, 16 Bit Shifter Counter
      ids: ["h", "j", "#A", "%d", ".", "i", "#["],
    },
    {
      name: "latches and flip-flops",
      color: { r: 0, g: 251, b: 255 },
      // SR Latch, Gated SR Latch, D Latch, D Flip, D Flip Flop, T Flip Flop
      ids: ["n", "l", "#i", "#Y", "#a", "#j"],
    },
    {
      name: "memory gates",
      color: { r: 0, g: 251, b: 255 },
      // 4 Bit Register, 8 Bit Register, 8 Bit Shift Register, EEPROM, Shared EEPROM, 16 Bit EEPROM
      ids: ["S", "#7", "%k", "X", "%e", "#d"],
    },
    {
      name: "randomizers",
      color: { r: 179, g: 0, b: 255 },
      // Randomizer, Synchronous Randomizer, Precise Randomizer, Precise Synchronous Randomizer, 8 Bit Synchronous Randomizer
      ids: ["3", "%l", "%m", "%c", "%b"],
    },
    {
      name: "time gates",
      color: { r: 0, g: 12, b: 255 },
      // Delay, Timer
      ids: ["p", "q"],
    },
    {
      name: "transmission gates",
      color: { r: 193, g: 195, b: 56 },
      // Transmitter, HTTP Transmitter, Wifi, 4 Bit Wifi
      ids: ["#h", "#!", "r", "#,"],
    },
  ];

  const byId = new Map();
  for (const g of GROUPS) for (const id of g.ids) byId.set(id, g);

  global.BLColors = {
    GROUPS,
    /* the fixed colour for a component id, or null if it can be coloured freely */
    colorFor: (id) => (byId.has(id) ? { ...byId.get(id).color } : null),
    groupFor: (id) => (byId.has(id) ? byId.get(id).name : null),
    isLocked: (id) => byId.has(id),
    same: (a, b) => a.r === b.r && a.g === b.g && a.b === b.b,
  };
})(typeof window !== "undefined" ? window : globalThis);
