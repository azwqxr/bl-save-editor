# BL save editor

A browser-based editor for Build Logic save strings, styled like Windows 7 (7.css + WinBox.js).

Import a save string (or open a `.txt` file), edit components on a layered grid, and export it again.
Nothing is uploaded anywhere - it all runs in your browser, and your work is autosaved in local storage.

## Running it

It is a static site with no build step.

- **GitHub Pages:** enable Pages for this repo and open the published URL.
- **Locally:** serve the folder (`python3 -m http.server`) and open `http://localhost:8000`.
  Opening `index.html` straight from disk also works in most browsers.

7.css and WinBox.js load from unpkg, so an internet connection is needed.

## Features

- Import / export save strings, open and save `.txt` files
- 2D grid with top, front and side views and a layer selector; pan, zoom, marquee select
- 3D view: orbit, pan and zoom, click to select, and a "slice at layer" mode to look inside a build
  (placing and erasing happen in the 2D view)
- Multi-cell components (beams, panels, signs ...) fill all their cells on the grid and in 3D, turn with
  the "Rotation" setting, and can't be placed on top of each other or out of the build area
- Select, place, erase, move (drag or arrow keys), copy / cut / paste, duplicate, undo / redo
- Searchable list of all 194 components; inspector for component, position, rotation, colour, material,
  custom data, world ID and wire data
- Glitched components (ones sharing a cell with another component) flash to their inverse colour every second
  in both the 2D and 3D views
- "Check save for problems": malformed components, unknown IDs, overlaps, shared world IDs, parts outside the build area
- Component sizes dialog (Tools > Component sizes) to set how many cells each component fills
- Logic gates have fixed colours (see below); **R** turns the selection to Left, **T** to Down
- Keyboard shortcuts (Help > Keyboard shortcuts)

## The save format (as understood by this editor)

Components are joined with `;`. Each one is:

    ID  POSITION(4)  ROTATION(1)  COLOUR(4)  [MATERIAL(1)]  [/custom] [=worldID] [^wires]

Position and colour are four characters of a 64-character alphabet (`A-Za-z0-9#$`, 6 bits each, lowest
group first) holding `x + y*256 + z*65536` and `r + g*256 + b*65536`.

Anything the editor does not change - custom data, world IDs, wire data, and components it cannot decode -
is written back exactly as it was read, so an unedited import exports byte-for-byte identically.
Wire lines drawn on the grid (View > Wires) are an experimental guess and are never written back.

## Component sizes

Position, rotation and colour are all the save string stores for a component; how many cells it fills comes
from the game. `js/footprints.js` holds the sizes (X x Y x Z, for a component with the +Z rotation), taken from
the dimensions list: beams, panels, EEPROMs, registers, adders / dividers / multipliers, multiplexers, displays,
doors, chairs and so on. Anything not listed is 1x1x1.

The saved position is the corner cell (lowest X, Y and Z), so a 4x1x1 beam at x = 10 fills x 10 to 13. The six
rotation codes are A = back (+Z, the unturned orientation the sizes are written for), I = front (-Z), E = right
(+X), M = left (-X), B = up (+Y) and L = down (-Y). Each turns the whole part around its corner cell. How the game
turns a given part is the editor's assumption - if one turns the wrong way, fix the `ROTATE` table in
`js/editor.js`.

Sizes you set in Tools > Component sizes are kept in your browser. "Copy as code" writes out a `DEFAULTS` table
to paste over the one in `js/footprints.js` to make them permanent.

## Fixed gate colours

Logic gates can't be recoloured: their colour belongs to the kind of gate. `js/colors.js` holds the colours and which
components use them - 8-bit gates, primitive gates and splitters, math gates and multiplexers are 0, 255, 0;
counters, latches and memory are 0, 251, 255; randomizers 179, 0, 255; time gates 0, 12, 255; transmission gates
193, 195, 56. Everything else (blocks, lights, buttons ...) can be coloured freely.

New gates start with their colour, a colour edit skips gates, and turning a part into a gate type gives it that
colour. A save you import is never rewritten behind your back: a gate whose stored colour differs is flagged in
the problem check, and Tools > Set gate colours to standard fixes them all in one undoable step.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `editor.css` | the page and its layout |
| `js/data.js` | component, material and rotation tables |
| `js/format.js` | save string parsing and encoding |
| `js/footprints.js` | how many cells each component fills (edit `DEFAULTS` here) |
| `js/colors.js` | the fixed colour of each kind of logic gate |
| `js/editor.js` | document state, undo / redo, selection, footprints, 2D canvas drawing |
| `js/view3d.js` | the 3D view: a small canvas renderer with orbit camera and picking |
| `js/app.js` | menus, panels, canvas input, dialogs |
| `assets/` | the Windows 7 window system (7.css theme + WinBox wrapper) |
