# savestring documentation </br>
 </br>
Components are joined with `;`. Each one is: </br>

    ID  POSITION(4)  ROTATION(1)  COLOR(1)  [MATERIAL(1)]  [/custom] [=worldID] [^wires]

Position and colour are four characters of a 64-character alphabet (`A-Za-z0-9#$`, 6 bits each, lowest </br>
group first) holding `x + y*256 + z*65536` and `r + g*256 + b*65536`. </br>

For example: GPCwjA$$$$e </br>
</br>
GPCw > pos </br>
j > rot code </br>
A > color </br>
e > material </br>

Anything the editor does not change - custom data, world IDs, wire data, and components it cannot decode -
is written back exactly as it was read, so an unedited import exports byte-for-byte identically.
Wire lines drawn on the grid (View > Wires) are an experimental guess and are never written back.
