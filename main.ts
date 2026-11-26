// The World in One Day — Thursday 26 November 2026.
//
// A Node 22 program (standard library only, no network) that draws one
// 1024x1024 PNG summing up the world's news of 26 November 2026: a newspaper
// front page with a dated header, a world map with numbered markers, a list of
// 32 stories from every region, and a markets strip. Everything is drawn by
// code — no photographs, no system fonts, no external files. The picture is
// built pixel by pixel into an RGB buffer, then written out as a PNG.
//
// Run it with: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// It writes out/entry.png. Running it twice writes identical bytes.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// PNG writing: signature, IHDR, IDAT (zlib), IEND, each chunk CRC-checked.
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE.push(c >>> 0);
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}

function encodePNG(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0; // filter: none
    Buffer.from(rgb.buffer, y * width * 3, width * 3).copy(raw, y * (1 + width * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Canvas: a 1024x1024 RGB buffer with drawing helpers.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const img = new Uint8Array(W * H * 3);

type RGB = [number, number, number];
const PAPER: RGB = [247, 243, 232];
const INK: RGB = [26, 42, 74];
const RED: RGB = [178, 34, 34];
const OCEAN: RGB = [205, 226, 238];
const LAND: RGB = [168, 191, 143];
const LAND_EDGE: RGB = [120, 145, 100];
const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [20, 20, 20];

function paint(x: number, y: number, c: RGB): void {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 3;
  img[i] = c[0];
  img[i + 1] = c[1];
  img[i + 2] = c[2];
}

function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) paint(i, j, c);
}

function hline(x0: number, x1: number, y: number, c: RGB): void {
  for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) paint(x, y, c);
}

function vline(x: number, y0: number, y1: number, c: RGB): void {
  for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) paint(x, y, c);
}

// Bresenham line, 1px wide.
function line(x0: number, y0: number, x1: number, y1: number, c: RGB): void {
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let x = x0;
  let y = y0;
  for (;;) {
    paint(x, y, c);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

// Scanline polygon fill.
function fillPolygon(pts: [number, number][], c: RGB): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.ceil(minY); y <= Math.floor(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % pts.length];
      if ((y0 <= y && y1 > y) || (y1 <= y && y0 > y)) {
        xs.push(x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) paint(x, y, c);
    }
  }
}

function polyline(pts: [number, number][], c: RGB): void {
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    line(x0, y0, x1, y1, c);
  }
}

function disc(cx: number, cy: number, r: number, c: RGB): void {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) paint(x, y, c);
    }
  }
}

function ring(cx: number, cy: number, r: number, c: RGB): void {
  for (let a = 0; a < 360; a++) {
    const t = (a * Math.PI) / 180;
    paint(Math.round(cx + r * Math.cos(t)), Math.round(cy + r * Math.sin(t)), c);
  }
}

// ---------------------------------------------------------------------------
// Type: a 5x7 bitmap font. Each glyph is seven rows of five bits, separated
// by '/', written out by hand. drawText scales it by whole pixels.
// ---------------------------------------------------------------------------

const FONT: Record<string, string> = {
  A: '01110/10001/10001/11111/10001/10001/10001',
  B: '11110/10001/10001/11110/10001/10001/11110',
  C: '01110/10001/10000/10000/10000/10001/01110',
  D: '11110/10001/10001/10001/10001/10001/11110',
  E: '11111/10000/10000/11110/10000/10000/11111',
  F: '11111/10000/10000/11110/10000/10000/10000',
  G: '01110/10001/10000/10111/10001/10001/01111',
  H: '10001/10001/10001/11111/10001/10001/10001',
  I: '01110/00100/00100/00100/00100/00100/01110',
  J: '00111/00010/00010/00010/00010/10010/01100',
  K: '10001/10010/10100/11000/10100/10010/10001',
  L: '10000/10000/10000/10000/10000/10000/11111',
  M: '10001/11011/10101/10101/10001/10001/10001',
  N: '10001/11001/10101/10011/10001/10001/10001',
  O: '01110/10001/10001/10001/10001/10001/01110',
  P: '11110/10001/10001/11110/10000/10000/10000',
  Q: '01110/10001/10001/10001/10101/10010/01101',
  R: '11110/10001/10001/11110/10100/10010/10001',
  S: '01111/10000/10000/01110/00001/00001/11110',
  T: '11111/00100/00100/00100/00100/00100/00100',
  U: '10001/10001/10001/10001/10001/10001/01110',
  V: '10001/10001/10001/10001/10001/01010/00100',
  W: '10001/10001/10001/10101/10101/11011/10001',
  X: '10001/10001/01010/00100/01010/10001/10001',
  Y: '10001/10001/01010/00100/00100/00100/00100',
  Z: '11111/00001/00010/00100/01000/10000/11111',
  '0': '01110/10001/10011/10101/11001/10001/01110',
  '1': '00100/01100/00100/00100/00100/00100/01110',
  '2': '01110/10001/00001/00110/01000/10000/11111',
  '3': '11111/00010/00100/00010/00001/10001/01110',
  '4': '00010/00110/01010/10010/11111/00010/00010',
  '5': '11111/10000/11110/00001/00001/10001/01110',
  '6': '00110/01000/10000/11110/10001/10001/01110',
  '7': '11111/00001/00010/00100/01000/01000/01000',
  '8': '01110/10001/10001/01110/10001/10001/01110',
  '9': '01110/10001/10001/01111/00001/00010/01100',
  ' ': '00000/00000/00000/00000/00000/00000/00000',
  '.': '00000/00000/00000/00000/00000/01100/01100',
  ',': '00000/00000/00000/00000/01100/00100/01000',
  ':': '00000/01100/01100/00000/01100/01100/00000',
  ';': '00000/01100/01100/00000/01100/00100/01000',
  '-': '00000/00000/00000/01110/00000/00000/00000',
  "'": '00100/00100/01000/00000/00000/00000/00000',
  '(': '00010/00100/01000/01000/01000/00100/00010',
  ')': '01000/00100/00010/00010/00010/00100/01000',
  '/': '00001/00010/00010/00100/01000/01000/10000',
  '%': '11001/11010/00010/00100/01000/01011/10011',
  '+': '00000/00100/00100/11111/00100/00100/00000',
  '!': '00100/00100/00100/00100/00100/00000/00100',
  '?': '01110/10001/00001/00110/00100/00000/00100',
  '&': '01100/10010/10100/01000/10101/10010/01101',
  $: '00100/01111/10100/01110/00101/11110/00100',
  '"': '01010/01010/00000/00000/00000/00000/00000',
  '=': '00000/00000/11111/00000/11111/00000/00000',
};

const GLYPH_W = 5;
const GLYPH_H = 7;

function drawText(x: number, y: number, text: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT['?'];
    const rows = glyph.split('/');
    for (let r = 0; r < GLYPH_H; r++) {
      for (let col = 0; col < GLYPH_W; col++) {
        if (rows[r][col] === '1') {
          fillRect(cx + col * scale, y + r * scale, scale, scale, c);
        }
      }
    }
    cx += (GLYPH_W + 1) * scale;
  }
}

function textWidth(text: string, scale: number): number {
  return text.length * (GLYPH_W + 1) * scale - scale;
}

function drawCentred(y: number, text: string, scale: number, c: RGB): void {
  drawText(Math.round((W - textWidth(text, scale)) / 2), y, text, scale, c);
}

// ---------------------------------------------------------------------------
// World map: continents as coarse longitude/latitude polygons, drawn in an
// equirectangular projection over the map band. Rough but recognisable.
// ---------------------------------------------------------------------------

const MAP_X0 = 8;
const MAP_X1 = 1016;
const MAP_Y0 = 122;
const MAP_Y1 = 400;

function project(lon: number, lat: number): [number, number] {
  const x = MAP_X0 + ((lon + 170) / 360) * (MAP_X1 - MAP_X0);
  const y = MAP_Y0 + ((75 - lat) / 135) * (MAP_Y1 - MAP_Y0);
  return [Math.round(x), Math.round(y)];
}

type LonLat = [number, number];
const CONTINENTS: LonLat[][] = [
  // North America
  [
    [-168, 66], [-156, 58], [-140, 60], [-130, 55], [-125, 49], [-124, 40],
    [-117, 33], [-110, 24], [-100, 18], [-90, 14], [-83, 9], [-79, 8],
    [-84, 12], [-90, 15], [-95, 18], [-97, 24], [-94, 29], [-88, 30],
    [-82, 27], [-80, 32], [-75, 37], [-71, 42], [-66, 45], [-59, 47],
    [-56, 49], [-62, 53], [-60, 57], [-66, 60], [-74, 62], [-82, 64],
    [-90, 66], [-100, 68], [-115, 69], [-130, 70], [-145, 70], [-160, 71],
    [-168, 66],
  ],
  // Greenland
  [
    [-55, 60], [-45, 60], [-38, 64], [-30, 68], [-22, 70], [-20, 74],
    [-28, 76], [-40, 78], [-52, 77], [-58, 73], [-62, 68], [-55, 60],
  ],
  // South America
  [
    [-79, 8], [-77, 3], [-80, -4], [-77, -12], [-71, -18], [-70, -24],
    [-71, -31], [-73, -38], [-74, -45], [-73, -51], [-68, -54], [-66, -50],
    [-64, -44], [-60, -38], [-55, -33], [-50, -29], [-44, -24], [-40, -18],
    [-36, -10], [-35, -6], [-39, -3], [-44, -2], [-50, 0], [-55, 5],
    [-60, 8], [-66, 10], [-72, 11], [-77, 9], [-79, 8],
  ],
  // Africa
  [
    [-6, 35], [-10, 31], [-15, 27], [-17, 20], [-17, 15], [-14, 10],
    [-11, 7], [-7, 5], [-2, 5], [3, 6], [6, 4], [9, 4], [9, -1],
    [12, -5], [13, -11], [12, -17], [14, -22], [15, -28], [18, -33],
    [25, -34], [31, -29], [35, -24], [39, -18], [40, -12], [41, -6],
    [43, -2], [47, 0], [51, 2], [51, 10], [46, 11], [42, 13], [38, 17],
    [35, 21], [33, 26], [31, 30], [26, 32], [20, 32], [14, 33], [9, 34],
    [3, 35], [-2, 35], [-6, 35],
  ],
  // Europe
  [
    [-10, 36], [-9, 38], [-9, 43], [-2, 44], [-4, 48], [-1, 50],
    [3, 52], [7, 54], [8, 57], [11, 59], [6, 61], [10, 64],
    [14, 67], [19, 70], [25, 71], [30, 70], [30, 66], [25, 63],
    [21, 59], [19, 56], [24, 57], [28, 59], [30, 61], [26, 63],
    [22, 64], [18, 66], [14, 67], [10, 64], [8, 60], [8, 57],
    [4, 53], [0, 50], [-4, 48], [-2, 44], [-9, 43], [-10, 36],
  ],
  // United Kingdom
  [
    [-5, 50], [-3, 53], [-5, 56], [-3, 58], [-1, 57], [0, 53],
    [1, 51], [-2, 50], [-5, 50],
  ],
  // Asia
  [
    [30, 36], [36, 36], [36, 32], [40, 30], [44, 29], [48, 30],
    [52, 28], [56, 26], [60, 25], [64, 25], [68, 23], [72, 20],
    [76, 17], [80, 13], [80, 9], [77, 8], [80, 7], [84, 12],
    [88, 18], [91, 22], [94, 18], [97, 14], [100, 8], [103, 2],
    [105, 2], [106, 8], [108, 12], [106, 16], [104, 20], [102, 24],
    [105, 28], [108, 32], [112, 34], [116, 36], [120, 38], [122, 40],
    [124, 42], [128, 44], [130, 46], [132, 48], [135, 50], [138, 52],
    [140, 55], [142, 58], [145, 60], [150, 60], [155, 60], [158, 62],
    [160, 65], [162, 68], [165, 69], [170, 66], [175, 65], [178, 65],
    [180, 66], [175, 68], [170, 70], [165, 70], [160, 71], [155, 72],
    [150, 72], [145, 73], [140, 73], [135, 74], [130, 73], [125, 74],
    [120, 74], [115, 74], [110, 75], [105, 75], [100, 76], [95, 76],
    [90, 75], [85, 75], [80, 74], [75, 73], [70, 72], [65, 70],
    [60, 69], [60, 65], [58, 60], [55, 55], [52, 50], [50, 46],
    [48, 42], [45, 40], [42, 38], [40, 36], [36, 36], [33, 36],
    [30, 36],
  ],
  // Japan
  [
    [130, 31], [132, 33], [134, 34], [136, 35], [138, 35], [140, 36],
    [141, 38], [141, 40], [140, 42], [142, 44], [144, 44], [143, 42],
    [141, 40], [139, 38], [137, 36], [135, 34], [133, 33], [130, 31],
  ],
  // Australia
  [
    [113, -22], [114, -30], [115, -35], [118, -35], [124, -33], [129, -32],
    [132, -32], [135, -35], [138, -35], [140, -38], [145, -38], [150, -37],
    [153, -32], [153, -27], [150, -23], [146, -19], [142, -15], [142, -11],
    [141, -13], [136, -12], [135, -15], [132, -11], [130, -13], [126, -14],
    [122, -17], [118, -20], [114, -22], [113, -22],
  ],
  // New Zealand
  [
    [167, -45], [170, -44], [173, -42], [174, -41], [176, -38], [178, -38],
    [175, -40], [174, -41], [171, -42], [168, -44], [167, -45],
  ],
  // Sumatra
  [
    [95, 5], [100, 0], [104, -3], [106, -6], [104, -6], [100, -2],
    [96, 3], [95, 5],
  ],
  // Java
  [
    [105, -6], [110, -7], [114, -8], [114, -9], [108, -8], [105, -6],
  ],
  // Borneo
  [
    [109, 1], [112, 3], [116, 4], [118, 2], [117, -2], [114, -4],
    [110, -3], [109, 1],
  ],
  // New Guinea
  [
    [131, -1], [136, -2], [141, -3], [146, -6], [147, -9], [142, -8],
    [138, -7], [134, -4], [131, -1],
  ],
];

function drawMap(): void {
  fillRect(MAP_X0, MAP_Y0, MAP_X1 - MAP_X0, MAP_Y1 - MAP_Y0, OCEAN);
  // faint graticule
  for (let lon = -150; lon <= 180; lon += 30) {
    const [x] = project(lon, 75);
    for (let y = MAP_Y0; y < MAP_Y1; y += 4) paint(x, y, [190, 214, 226]);
  }
  for (let lat = 60; lat >= -45; lat -= 30) {
    const [, y] = project(0, lat);
    for (let x = MAP_X0; x < MAP_X1; x += 4) paint(x, y, [190, 214, 226]);
  }
  for (const poly of CONTINENTS) {
    const pts = poly.map(([lon, lat]) => project(lon, lat));
    fillPolygon(pts, LAND);
    polyline(pts, LAND_EDGE);
  }
}

// ---------------------------------------------------------------------------
// Stories: 32 items, each with a region, a map position, and two headline
// lines. Every story happened, or was first reported, on 26 November 2026.
// ---------------------------------------------------------------------------

type Region = 'americas' | 'europe' | 'africa' | 'asia' | 'pacific';
const REGION_COLOR: Record<Region, RGB> = {
  americas: [37, 99, 235],
  europe: [22, 163, 74],
  africa: [234, 134, 0],
  asia: [220, 38, 38],
  pacific: [124, 58, 237],
};

interface Story {
  n: number;
  region: Region;
  lon: number;
  lat: number;
  dx?: number;
  dy?: number;
  a: string;
  b: string;
}

const STORIES: Story[] = [
  { n: 1, region: 'americas', lon: -122, lat: 37, a: 'CALIFORNIA BRACES FOR', b: 'THANKSGIVING FLOODING' },
  { n: 2, region: 'americas', lon: -77, lat: 39, dx: -16, dy: 10, a: "TRUMP'S ACCOUNTS TRADED", b: 'NVIDIA SHARES 44 TIMES' },
  { n: 3, region: 'americas', lon: -74, lat: 41, dx: 16, dy: -10, a: "MACY'S POSTPONES PARADE", b: 'OVER STORM WEATHER' },
  { n: 4, region: 'americas', lon: -99, lat: 31, a: 'US APPROVES SPACEX PLAN', b: 'FOR A MILLION SATELLITES' },
  { n: 5, region: 'americas', lon: -84, lat: 34, a: 'US ECONOMY GREW 4.3% IN Q3', b: 'INFLATION AT 3.3%' },
  { n: 6, region: 'americas', lon: -73.6, lat: 4.1, a: "CAR BOMB HITS GOVERNOR'S", b: 'OFFICE IN COLOMBIA' },
  { n: 7, region: 'europe', lon: -3.7, lat: 40.4, dx: -18, dy: 8, a: 'ABREGO GARCIA ARRIVES', b: 'IN SPAIN, BATTLE ENDS' },
  { n: 8, region: 'europe', lon: -3.7, lat: 40.4, dx: 18, dy: -14, a: 'SPAIN HEADS TO SNAP', b: 'ELECTION ON SUNDAY' },
  { n: 9, region: 'europe', lon: 2.3, lat: 48.9, dx: -18, dy: -12, a: "FRANCE'S MAINSTREAM RISKS", b: 'PRESIDENTIAL VOTE DEBACLE' },
  { n: 10, region: 'europe', lon: 1.9, lat: 47.9, dx: 22, dy: 14, a: 'FRENCH PREFECT SACKED OVER', b: "LEAKS TO LE PEN'S PARTY" },
  { n: 11, region: 'europe', lon: 43.3, lat: 55.5, a: 'UKRAINE HITS RUSSIAN AIRBASE', b: 'FIVE JETS STRUCK' },
  { n: 12, region: 'europe', lon: 30.5, lat: 50.4, a: 'US APPROVES $622M F-16', b: 'EQUIPMENT SALE TO UKRAINE' },
  { n: 13, region: 'europe', lon: -0.1, lat: 51.5, dx: -16, dy: -14, a: 'GUITAR WARS: THE BATTLE', b: 'OVER THE STRATOCASTER' },
  { n: 14, region: 'africa', lon: 31.2, lat: 30, a: 'CAIRO FUEL TANKER FIRE', b: 'KILLS 31 ON HIGHWAY' },
  { n: 15, region: 'africa', lon: 28.3, lat: -15.4, dx: -14, dy: -10, a: 'ZAMBIA BANS PROTEST AGAINST', b: 'REMOVING TERM LIMITS' },
  { n: 16, region: 'africa', lon: 31, lat: -17.8, dx: 16, dy: 10, a: 'ZIMBABWE WARRANT FOR', b: "MUGABE'S SON" },
  { n: 17, region: 'africa', lon: 18.4, lat: -33.9, a: 'SOUTH AFRICA TO BOOST', b: 'VACCINE OUTPUT WITH EU LOAN' },
  { n: 18, region: 'africa', lon: 45.3, lat: 2, a: 'AS TROOPS LEAVE SOMALIA,', b: 'COULD AL-SHABAB TAKE OVER?' },
  { n: 19, region: 'asia', lon: 35.2, lat: 31.8, a: 'ISRAELI JUDGES URGE DROPPING', b: 'GRAVEST CHARGES ON NETANYAHU' },
  { n: 20, region: 'asia', lon: 34.5, lat: 31.5, dx: 20, dy: 14, a: 'ISRAELI STRIKE KILLS SENIOR', b: 'HAMAS OFFICIAL IN GAZA CITY' },
  { n: 21, region: 'asia', lon: 42.5, lat: 16.9, a: 'HOUTHIS STRIKE SAUDI', b: 'RED SEA PORT OF JIZAN' },
  { n: 22, region: 'asia', lon: 56.3, lat: 26.6, a: 'OIL CLIMBS AS HOUTHIS HIT', b: 'SAUDI REFINERY; BRENT $94.71' },
  { n: 23, region: 'asia', lon: 107.6, lat: -6.9, dx: -16, dy: 10, a: 'INDONESIA MINE: 13 DEAD,', b: '13 TRAPPED AS SEARCH RESUMES' },
  { n: 24, region: 'asia', lon: 114.2, lat: 22.3, a: 'HONG KONG MARKS ONE YEAR', b: 'SINCE FIRE THAT KILLED 168' },
  { n: 25, region: 'asia', lon: 125.8, lat: 39, a: 'NORTH KOREA EXPELS', b: 'SWISS DIPLOMAT' },
  { n: 26, region: 'asia', lon: 77.2, lat: 28.6, a: 'UBER NAMES RAKESH RANJAN', b: 'TO LEAD INDIA, SOUTH ASIA' },
  { n: 27, region: 'asia', lon: 139.7, lat: 35.7, a: 'CHINESE FIRMS NOW BIGGEST', b: 'THREAT TO JAPANESE RIVALS' },
  { n: 28, region: 'asia', lon: 106.8, lat: -6.2, dx: 22, dy: -14, a: 'CHINESE CONSORTIUM TO INVEST', b: '$50B IN INDONESIAN SMART CITIES' },
  { n: 29, region: 'asia', lon: 103.8, lat: 1.35, dx: -18, dy: -12, a: 'SINGAPORE SLAMS NEW US', b: 'TARIFFS ON 14 ECONOMIES' },
  { n: 30, region: 'pacific', lon: 170.5, lat: -45.9, a: 'HEAVY RAIN FLOODS HOMES', b: 'IN OTAGO, NEW ZEALAND' },
  { n: 31, region: 'pacific', lon: 151.2, lat: -33.9, a: 'KURTLEY BEALE RETURNS TO', b: 'WALLABIES AFTER FIVE YEARS' },
  { n: 32, region: 'americas', lon: -93.1, lat: 41.9, dx: -14, dy: -12, a: "US ARMY'S CONTROLLED BLAST", b: "IN IOWA A 'HUGE SUCCESS'" },
];

// ---------------------------------------------------------------------------
// Layout and drawing.
// ---------------------------------------------------------------------------

function drawMarker(s: Story): void {
  const [x, y] = project(s.lon, s.lat);
  const cx = x + (s.dx ?? 0);
  const cy = y + (s.dy ?? 0);
  const c = REGION_COLOR[s.region];
  // white halo so the chip reads on land and sea
  fillRect(cx - 14, cy - 10, 28, 20, WHITE);
  fillRect(cx - 13, cy - 9, 26, 18, c);
  const label = String(s.n);
  drawText(cx - Math.round(textWidth(label, 2) / 2), cy - 7, label, 2, WHITE);
}

function drawStoryRow(s: Story, x: number, y: number): void {
  const c = REGION_COLOR[s.region];
  fillRect(x, y, 26, 28, c);
  const label = String(s.n);
  drawText(x + Math.round((26 - textWidth(label, 2)) / 2), y + 7, label, 2, WHITE);
  drawText(x + 34, y, s.a, 2, INK);
  drawText(x + 34, y + 16, s.b, 2, INK);
}

function main(): void {
  fillRect(0, 0, W, H, PAPER);
  // top red rule
  fillRect(0, 6, W, 4, RED);

  // masthead
  drawCentred(16, 'THE WORLD IN ONE DAY', 6, INK);
  drawCentred(66, 'THURSDAY 26 NOVEMBER 2026', 3, RED);
  drawCentred(98, '32 STORIES FROM EVERY REGION - ONE DAY OF NEWS, DRAWN AS A MAP', 2, INK);
  hline(8, W - 8, 116, INK);
  hline(8, W - 8, 119, INK);

  // map
  drawMap();
  // map frame
  hline(MAP_X0, MAP_X1, MAP_Y0, INK);
  hline(MAP_X0, MAP_X1, MAP_Y1, INK);
  vline(MAP_X0, MAP_Y0, MAP_Y1, INK);
  vline(MAP_X1, MAP_Y0, MAP_Y1, INK);
  for (const s of STORIES) drawMarker(s);

  // legend
  drawCentred(406, 'EACH NUMBER MARKS WHERE THE STORY HAPPENED - FIND IT IN THE LIST BELOW', 1, INK);
  const keys: [Region, string][] = [
    ['americas', 'AMERICAS'],
    ['europe', 'EUROPE'],
    ['africa', 'AFRICA'],
    ['asia', 'ASIA'],
    ['pacific', 'PACIFIC'],
  ];
  let kx = Math.round((W - 430) / 2);
  for (const [region, label] of keys) {
    fillRect(kx, 421, 12, 8, REGION_COLOR[region]);
    drawText(kx + 16, 419, label, 1, INK);
    kx += 16 + textWidth(label, 1) + 28;
  }

  // story list: two columns of sixteen
  const rowH = 32;
  const listY = 436;
  for (let i = 0; i < 16; i++) {
    drawStoryRow(STORIES[i], 8, listY + i * rowH);
    drawStoryRow(STORIES[i + 16], 516, listY + i * rowH);
  }

  // markets strip
  const stripY = 960;
  hline(8, W - 8, stripY - 4, INK);
  drawCentred(stripY, 'MARKETS 26 NOV: NIKKEI +1.6% - KOSPI +1.9% - BRENT $94.71 - GOLD $3,566', 2, INK);
  hline(8, W - 8, stripY + 24, INK);

  // footer
  drawCentred(990, 'ALL STORIES HAPPENED OR WERE FIRST REPORTED ON 26 NOVEMBER 2026 - SOURCES: REUTERS, BBC, AL JAZEERA, RNZ, ABC', 1, INK);
  drawCentred(1002, 'DRAWN BY CODE - NO PHOTOGRAPHS - MAKE.FUN NEWS-IMAGE-20261126', 1, INK);

  const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(out, { recursive: true });
  const png = encodePNG(W, H, img);
  writeFileSync(join(out, 'entry.png'), png);
  process.stdout.write(`wrote ${join(out, 'entry.png')} (${png.length} bytes)\n`);
}

main();
