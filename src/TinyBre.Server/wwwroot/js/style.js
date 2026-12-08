// Comic palette. All colours are sRGB hex; three.js converts them to linear on use.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

export const INK = 0x2b2233;          // outline / ink colour
export const BACKGROUND = 0xf4efe4;   // paper behind the diorama
export const SOIL = 0x8a6a4f;         // diorama side walls
export const SOIL_DARK = 0x6e533e;

// Ground areas, drawn bottom to top in this order (later = on top)
export const AREA_STYLE = {
   base:         { color: 0xcfe3a0, layer: 0 },
   farmland:     { color: 0xe8df9e, layer: 1 },
   residential:  { color: 0xefe5d3, layer: 1 },
   commercial:   { color: 0xf2d8cf, layer: 1 },
   industrial:   { color: 0xdcd6e6, layer: 1 },
   construction: { color: 0xd9c8a4, layer: 1 },
   allotments:   { color: 0xbfdc8c, layer: 2 },
   cemetery:     { color: 0xa6cc8c, layer: 2 },
   grass:        { color: 0xaedb76, layer: 2 },
   scrub:        { color: 0x8cc463, layer: 2 },
   park:         { color: 0x9fd16a, layer: 2 },
   forest:       { color: 0x62b05a, layer: 3 },
   sand:         { color: 0xf1e2a8, layer: 3 },
   aerodrome:    { color: 0xb3de7c, layer: 3 },
   pitch:        { color: 0x7fc76c, layer: 4 },
   sports:       { color: 0xb5dba2, layer: 4 },
   parking:      { color: 0xcacad2, layer: 4 },
   water:        { color: 0x5cc3e8, layer: 5 },
   apron:        { color: 0xbcbfc7, layer: 6 },
   helipad:      { color: 0x9a9ea7, layer: 7 },
   taxiway:      { color: 0x969aa3, layer: 7 },
   runway:       { color: 0x5d626b, layer: 8 },
};

// Lines: casing (outline) is drawn below the fill for roads
export const LINE_STYLE = {
   river:       { color: 0x5cc3e8, layer: 5 },
   canal:       { color: 0x5cc3e8, layer: 5 },
   stream:      { color: 0x6fcbec, layer: 5 },
   ditch:       { color: 0x7fd0ee, layer: 5, minWidth: 2.5 },
   track:       { color: 0xe7d6b0, layer: 9, casing: 0xb79f78, under: true },
   path:        { color: 0xfaf5ea, layer: 9, casing: 0xc9bca5, under: true },
   pedestrian:  { color: 0xebe5d8, layer: 10, casing: 0xa99c88 },
   service:     { color: 0xb6b8be, layer: 10, casing: 0x7f7a86, under: true },
   residential: { color: 0xaaacb3, layer: 11, casing: 0x726c79 },
   tertiary:    { color: 0xa0a2aa, layer: 12, casing: 0x6b6572, markings: 'urban' },
   secondary:   { color: 0x9b9da5, layer: 12, casing: 0x6b6572, markings: 'urban' },
   primary:     { color: 0x9699a1, layer: 13, casing: 0x645e6b, markings: 'urban' },
   link:        { color: 0x91939c, layer: 13, casing: 0x645e6b, markings: 'motorway' },
   trunk:       { color: 0x8e9099, layer: 14, casing: 0x5c5663, markings: 'motorway' },
   motorway:    { color: 0x8b8d96, layer: 14, casing: 0x5c5663, markings: 'motorway' },
   rail:        { color: 0x8d8494, layer: 15, ties: 0xffffff },
   tram:        { color: 0xa0315a, layer: 15 },   // BSAG line 6 runs on these
   taxilane:    { color: 0x9ea2ab, layer: 16 },
   taxiway:     { color: 0x969aa3, layer: 16 },
   stopway:     { color: 0x6c717a, layer: 17 },
   runway:      { color: 0x5d626b, layer: 17 },
};

export const MARKING_WHITE = 0xffffff;
export const MARKING_YELLOW = 0xffcf33;

// Building colours by LoD2 category (see buildings.json "categories"): [wall, roof]
export const BUILDING_COLORS = {
   residential: [0xf6ecda, 0xd9654b],
   small:       [0xdcd2c6, 0x9b8f86],
   work:        [0xe8ebf0, 0xa3afbf],
   public:      [0xf3e8c8, 0x6f8fb8],
   transport:   [0xffffff, 0xd7e2ee],
   unknown:     [0xede5da, 0xb0a69c],
};

// Each ground layer gets its own small height offset (metres) to avoid z-fighting.
// Within a layer, overlapping areas are stacked further in SUBLAYER_HEIGHT steps (see ground.js).
export const LAYER_HEIGHT = 0.1;
export const SUBLAYER_HEIGHT = 0.02;
export const GROUND_TOP = 21 * LAYER_HEIGHT; // highest ground layer (markings); vehicles stand on this

// Road markings (German style): white, slightly wider than real (0.12-0.3 m) to stay visible
export const ROAD_MARKING = 0xf4f4f0;
export const MARKING_LINE_W = 0.35;
// dash/gap in metres: motorway lane lines 6/12, urban centre and lane lines 3/6
export const MARKING_DASH = { motorway: [6, 12], urban: [3, 6] };

/**
 * Scales the channels of a colour, e.g. to darken it for outlines.
 * @param {number} hex sRGB hex.
 * @param {number} f Factor per channel; results are capped at 255.
 * @returns {number} sRGB hex.
 */
export function shade(hex, f) {
   const r = Math.min(255, ((hex >> 16) & 255) * f);
   const g = Math.min(255, ((hex >> 8) & 255) * f);
   const b = Math.min(255, (hex & 255) * f);
   return (r << 16) | (g << 8) | b;
}
