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
  the "Facing" setting, and can't be placed on top of each other or out of the build area
- Select, place, erase, move (drag or arrow keys), copy / cut / paste, duplicate, undo / redo
- Searchable list of all 194 components; inspector for component, position, rotation, colour, material,
  custom data, world ID and wire data
- "Check save for problems": malformed components, unknown IDs, shared positions or world IDs
- Component sizes dialog (Tools > Component sizes) to set how many cells each component fills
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
from the game. The editor ships with the sizes the component names state outright (Beam 1x2 to 1x8, the 8x8
and 16x16 RGB2 panels, the 1x2 signs). Everything else is 1x1x1 until you set it.

A size is width x height x depth for a component facing +Z (the "+Z" rotation). The saved position is the
corner cell; width and height grow toward +X and +Y, and depth grows in the facing direction. Turning the
component turns its footprint. If the game anchors parts differently, tell the editor with the sizes dialog
or adjust `extent()` in `js/editor.js`.

Sizes you set are kept in your browser. Choose "Copy as code" in the dialog and paste the result over
`DEFAULTS` in `js/footprints.js` to make them part of the repo.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `editor.css` | the page and its layout |
| `js/data.js` | component, material and rotation tables |
| `js/format.js` | save string parsing and encoding |
| `js/footprints.js` | how many cells each component fills (edit `DEFAULTS` here) |
| `js/editor.js` | document state, undo / redo, selection, footprints, 2D canvas drawing |
| `js/view3d.js` | the 3D view: a small canvas renderer with orbit camera and picking |
| `js/app.js` | menus, panels, canvas input, dialogs |
| `assets/` | the Windows 7 window system (7.css theme + WinBox wrapper) |
