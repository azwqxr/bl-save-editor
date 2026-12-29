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
- Top, front and side views with a layer selector; pan, zoom, marquee select
- Select, place, erase, move (drag or arrow keys), copy / cut / paste, duplicate, undo / redo
- Searchable list of all 194 components; inspector for component, position, rotation, colour, material,
  custom data, world ID and wire data
- "Check save for problems": malformed components, unknown IDs, shared positions or world IDs
- Keyboard shortcuts (Help > Keyboard shortcuts)

## The save format (as understood by this editor)

Components are joined with `;`. Each one is:

    ID  POSITION(4)  ROTATION(1)  COLOUR(4)  [MATERIAL(1)]  [/custom] [=worldID] [^wires]

Position and colour are four characters of a 64-character alphabet (`A-Za-z0-9#$`, 6 bits each, lowest
group first) holding `x + y*256 + z*65536` and `r + g*256 + b*65536`.

Anything the editor does not change - custom data, world IDs, wire data, and components it cannot decode -
is written back exactly as it was read, so an unedited import exports byte-for-byte identically.
Wire lines drawn on the grid (View > Wires) are an experimental guess and are never written back.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `editor.css` | the page and its layout |
| `js/data.js` | component, material and rotation tables |
| `js/format.js` | save string parsing and encoding |
| `js/editor.js` | document state, undo / redo, selection, canvas drawing |
| `js/app.js` | menus, panels, canvas input, dialogs |
| `assets/` | the Windows 7 window system (7.css theme + WinBox wrapper) |
