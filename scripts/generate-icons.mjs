// Kütüphanem PWA ikonlarını harici bağımlılık olmadan üretir.
// Sıcak bir kitap ve fener amblemini SDF tabanlı çizimle rasterize eder.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = join(ROOT, 'public');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) === 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function hex(value) {
  const clean = value.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const mix3 = (a, b, c, t) => (t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2));

const C = {
  night: hex('#1b2029'),
  nightTop: hex('#2b3443'),
  nightBottom: hex('#141922'),
  amber: hex('#ffb45e'),
  amberHot: hex('#ffe2a3'),
  cream: hex('#f7efdf'),
  creamLight: hex('#fff9ea'),
  pageShade: hex('#d9c5a2'),
  leatherTop: hex('#a95a3e'),
  leatherBottom: hex('#753a2b'),
  leatherDark: hex('#55281e'),
  brassLight: hex('#f4d08a'),
  brass: hex('#dfa658'),
  brassDark: hex('#a56b32'),
  brassDeep: hex('#7b4e26'),
  flameOuter: hex('#ff9a3c'),
  flameMid: hex('#ffd27d'),
  flameCore: hex('#fffbe9'),
  ribbon: hex('#e9a44a'),
  ribbonShade: hex('#c57f2d'),
};

function createCanvas(size) {
  return { size, data: new Float32Array(size * size * 4) };
}

function paint(canvas, sdf, color, bounds = [0.12, 0.1, 0.88, 0.92]) {
  const { size, data } = canvas;
  const px = 1 / size;
  const x0 = Math.max(0, Math.floor(bounds[0] * size) - 1);
  const y0 = Math.max(0, Math.floor(bounds[1] * size) - 1);
  const x1 = Math.min(size - 1, Math.ceil(bounds[2] * size) + 1);
  const y1 = Math.min(size - 1, Math.ceil(bounds[3] * size) + 1);
  const dynamic = typeof color === 'function';

  for (let y = y0; y <= y1; y += 1) {
    const ny = (y + 0.5) / size;
    for (let x = x0; x <= x1; x += 1) {
      const nx = (x + 0.5) / size;
      const dist = sdf(nx, ny);
      const coverage = clamp(0.5 - dist / px);
      if (coverage <= 0) continue;

      const rgb = dynamic ? color(nx, ny) : color;
      const sa = (rgb[3] ?? 1) * coverage;
      if (sa <= 0) continue;

      const index = (y * size + x) * 4;
      const da = data[index + 3];
      const outA = sa + da * (1 - sa);
      if (outA <= 0) continue;
      data[index] = (rgb[0] * sa + data[index] * da * (1 - sa)) / outA;
      data[index + 1] = (rgb[1] * sa + data[index + 1] * da * (1 - sa)) / outA;
      data[index + 2] = (rgb[2] * sa + data[index + 2] * da * (1 - sa)) / outA;
      data[index + 3] = outA;
    }
  }
}

function glow(canvas, cx, cy, radius, color, strength, power = 2) {
  const { size, data } = canvas;
  const x0 = Math.max(0, Math.floor((cx - radius) * size));
  const y0 = Math.max(0, Math.floor((cy - radius) * size));
  const x1 = Math.min(size - 1, Math.ceil((cx + radius) * size));
  const y1 = Math.min(size - 1, Math.ceil((cy + radius) * size));
  for (let y = y0; y <= y1; y += 1) {
    const ny = (y + 0.5) / size;
    for (let x = x0; x <= x1; x += 1) {
      const nx = (x + 0.5) / size;
      const t = clamp(1 - Math.hypot(nx - cx, ny - cy) / radius);
      const a = strength * Math.pow(t, power);
      if (a <= 0.001) continue;
      const index = (y * size + x) * 4;
      const da = data[index + 3];
      const outA = a + da * (1 - a);
      data[index] = (color[0] * a + data[index] * da * (1 - a)) / outA;
      data[index + 1] = (color[1] * a + data[index + 1] * da * (1 - a)) / outA;
      data[index + 2] = (color[2] * a + data[index + 2] * da * (1 - a)) / outA;
      data[index + 3] = outA;
    }
  }
}

function sdCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) - r;
}

function sdEllipse(x, y, cx, cy, rx, ry) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return (Math.hypot(dx, dy) - 1) * Math.min(rx, ry);
}

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

function sdSegment(x, y, ax, ay, bx, by, thickness) {
  const ex = bx - ax;
  const ey = by - ay;
  const wx = x - ax;
  const wy = y - ay;
  const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
  return Math.hypot(wx - ex * t, wy - ey * t) - thickness / 2;
}

function sdPolygon(x, y, points) {
  let d = Infinity;
  let sign = 1;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const ex = xj - xi;
    const ey = yj - yi;
    const wx = x - xi;
    const wy = y - yi;
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey));
    const bx = wx - ex * t;
    const by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = y >= yi;
    const c2 = y < yj;
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) sign = -sign;
  }
  return sign * Math.sqrt(d);
}

function starPoints(cx, cy, outer, inner, points = 4) {
  const result = [];
  const offset = -Math.PI / 2;
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const angle = offset + (i * Math.PI) / points;
    result.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
  }
  return result;
}

function drawIcon(size) {
  const canvas = createCanvas(size);
  const W = 1;

  // Gece mavisi zemin ve köşe vinyeti.
  paint(
    canvas,
    () => -1,
    (x, y) => {
      const t = clamp(Math.hypot(x - 0.5, y - 0.42) / 0.72);
      return [...mix(C.nightTop, C.nightBottom, t), 1];
    },
    [0, 0, W, W],
  );

  // Fenerin sıcak ışık halesi.
  glow(canvas, 0.5, 0.44, 0.4, C.amber, 0.34, 2.1);
  glow(canvas, 0.5, 0.46, 0.2, C.amberHot, 0.28, 2.4);
  glow(canvas, 0.5, 0.79, 0.31, C.amber, 0.1, 2.2);

  // İnce pirinç madalyon çemberi.
  paint(
    canvas,
    (x, y) => Math.abs(sdCircle(x, y, 0.5, 0.5, 0.405)) - 0.0055,
    [...C.amber, 0.24],
    [0.08, 0.08, 0.92, 0.92],
  );

  // Yıldız parıltıları.
  const stars = [
    [0.275, 0.255, 0.032, 0.009],
    [0.735, 0.225, 0.025, 0.007],
    [0.775, 0.49, 0.02, 0.006],
    [0.225, 0.475, 0.018, 0.0055],
  ];
  for (const [cx, cy, outer, inner] of stars) {
    glow(canvas, cx, cy, outer * 2.1, C.amber, 0.2, 2);
    paint(
      canvas,
      (x, y) => sdPolygon(x, y, starPoints(cx, cy, outer, inner)),
      (x, y) => {
        const t = clamp(Math.hypot(x - cx, y - cy) / outer);
        return [...mix(C.creamLight, C.brassLight, t), 0.96];
      },
      [cx - outer, cy - outer, cx + outer, cy + outer],
    );
  }
  const dots = [
    [0.19, 0.35, 0.007],
    [0.82, 0.335, 0.006],
    [0.335, 0.16, 0.0055],
    [0.665, 0.13, 0.0045],
  ];
  for (const [cx, cy, r] of dots) {
    paint(canvas, (x, y) => sdCircle(x, y, cx, cy, r), [...C.amberHot, 0.8], [cx - r, cy - r, cx + r, cy + r]);
  }

  // Kitabın raf üstündeki yumuşak gölgesi.
  glow(canvas, 0.5, 0.87, 0.3, [0.02, 0.025, 0.04], 0.7, 1.4);
  paint(
    canvas,
    (x, y) => sdEllipse(x, y, 0.5, 0.852, 0.255, 0.022),
    [0.03, 0.035, 0.055, 0.55],
    [0.2, 0.82, 0.8, 0.89],
  );

  const leatherColor = (_x, y) => {
    const t = clamp((y - 0.64) / 0.21);
    return [...mix3(C.leatherTop, C.leatherBottom, C.leatherDark, t), 1];
  };
  const coverLeft = [
    [0.16, 0.652],
    [0.487, 0.686],
    [0.487, 0.842],
    [0.16, 0.803],
  ];
  const coverRight = [
    [0.84, 0.652],
    [0.513, 0.686],
    [0.513, 0.842],
    [0.84, 0.803],
  ];
  paint(canvas, (x, y) => sdPolygon(x, y, coverLeft), leatherColor, [0.14, 0.63, 0.52, 0.86]);
  paint(canvas, (x, y) => sdPolygon(x, y, coverRight), leatherColor, [0.48, 0.63, 0.86, 0.86]);

  // Kapak kenarındaki ince pirinç çizgi.
  paint(
    canvas,
    (x, y) => Math.abs(sdPolygon(x, y, coverLeft)) - 0.0035,
    [...C.brassLight, 0.42],
    [0.14, 0.63, 0.52, 0.86],
  );
  paint(
    canvas,
    (x, y) => Math.abs(sdPolygon(x, y, coverRight)) - 0.0035,
    [...C.brassLight, 0.42],
    [0.48, 0.63, 0.86, 0.86],
  );

  // Açık kitap sayfaları.
  const pageColor = (x, y) => {
    const sideShade = clamp(Math.abs(x - 0.5) / 0.31) * 0.32;
    const vertical = clamp((y - 0.635) / 0.2);
    const base = mix(C.creamLight, C.pageShade, clamp(sideShade * 0.55 + vertical * 0.55));
    return [...base, 1];
  };
  const pageLeft = [
    [0.188, 0.634],
    [0.487, 0.667],
    [0.487, 0.823],
    [0.188, 0.783],
  ];
  const pageRight = [
    [0.812, 0.634],
    [0.513, 0.667],
    [0.513, 0.823],
    [0.812, 0.783],
  ];
  paint(canvas, (x, y) => sdPolygon(x, y, pageLeft), pageColor, [0.17, 0.62, 0.51, 0.84]);
  paint(canvas, (x, y) => sdPolygon(x, y, pageRight), pageColor, [0.49, 0.62, 0.83, 0.84]);

  // Sayfa üstü çizgileri.
  for (let i = 0; i < 4; i += 1) {
    const oy = 0.665 + i * 0.034;
    paint(
      canvas,
      (x, y) => sdSegment(x, y, 0.222, oy + 0.006, 0.468, oy + 0.029, 0.0055),
      [...C.leatherBottom, 0.3],
      [0.2, oy, 0.49, oy + 0.05],
    );
    paint(
      canvas,
      (x, y) => sdSegment(x, y, 0.778, oy + 0.006, 0.532, oy + 0.029, 0.0055),
      [...C.leatherBottom, 0.3],
      [0.51, oy, 0.8, oy + 0.05],
    );
  }

  // Cilt sırtı gölgesi ve sayfa bloğu çizgisi.
  paint(
    canvas,
    (x, y) => sdSegment(x, y, 0.5, 0.667, 0.5, 0.823, 0.024),
    [C.leatherDark[0], C.leatherDark[1], C.leatherDark[2], 0.36],
    [0.47, 0.64, 0.53, 0.85],
  );
  paint(
    canvas,
    (x, y) => sdSegment(x, y, 0.5, 0.672, 0.5, 0.829, 0.006),
    [...C.leatherBottom, 0.55],
    [0.48, 0.65, 0.52, 0.85],
  );

  // Turuncu-altın kitap ayracı.
  const ribbon = [
    [0.492, 0.674],
    [0.53, 0.679],
    [0.536, 0.864],
    [0.519, 0.848],
    [0.503, 0.868],
  ];
  paint(
    canvas,
    (x, y) => sdPolygon(x, y, ribbon),
    (x, y) => {
      const t = clamp((y - 0.675) / 0.19);
      return [...mix(C.ribbon, C.ribbonShade, t), 1];
    },
    [0.48, 0.66, 0.55, 0.88],
  );

  // Fener askı halkası.
  const brassGradient = (x, y) => {
    const t = clamp((x - 0.41) / 0.2);
    return [...mix3(C.brassLight, C.brass, C.brassDark, t), 1];
  };
  paint(
    canvas,
    (x, y) => Math.abs(sdCircle(x, y, 0.5, 0.207, 0.04)) - 0.008,
    brassGradient,
    [0.44, 0.15, 0.56, 0.27],
  );

  // Fener gövde çerçevesi ve cam bölmesi.
  paint(
    canvas,
    (x, y) => sdRoundRect(x, y, 0.5, 0.458, 0.104, 0.108, 0.038),
    (x, y) => {
      const t = clamp((x - 0.39) / 0.22);
      return [...mix3(C.brassLight, C.brass, C.brassDark, t), 1];
    },
    [0.38, 0.34, 0.62, 0.58],
  );
  paint(
    canvas,
    (x, y) => sdRoundRect(x, y, 0.5, 0.458, 0.089, 0.093, 0.028),
    (_x, y) => {
      const t = clamp((y - 0.36) / 0.2);
      return [...mix3(C.amberHot, C.flameMid, C.flameOuter, t), 1];
    },
    [0.4, 0.35, 0.6, 0.57],
  );

  // Fener camındaki ince koruma telleri.
  for (const bx of [0.452, 0.548]) {
    paint(
      canvas,
      (x, y) => sdSegment(x, y, bx, 0.378, bx, 0.54, 0.0065),
      [...C.brassDeep, 0.55],
      [bx - 0.01, 0.37, bx + 0.01, 0.55],
    );
  }

  // Alev: dış turuncu damla, iç altın çekirdek.
  glow(canvas, 0.5, 0.468, 0.085, C.flameCore, 0.5, 2);
  const flameOuter = [
    [0.5, 0.408],
    [0.518, 0.444],
    [0.531, 0.472],
    [0.522, 0.494],
    [0.5, 0.505],
    [0.478, 0.494],
    [0.469, 0.472],
    [0.482, 0.444],
  ];
  paint(
    canvas,
    (x, y) => Math.min(sdPolygon(x, y, flameOuter), sdCircle(x, y, 0.5, 0.474, 0.03)),
    (x, y) => {
      const t = clamp((y - 0.408) / 0.097);
      return [...mix3(C.flameMid, C.flameOuter, C.flameMid, t), 1];
    },
    [0.46, 0.4, 0.54, 0.51],
  );
  const flameInner = [
    [0.5, 0.438],
    [0.513, 0.47],
    [0.508, 0.487],
    [0.5, 0.492],
    [0.492, 0.487],
    [0.487, 0.47],
  ];
  paint(
    canvas,
    (x, y) => Math.min(sdPolygon(x, y, flameInner), sdEllipse(x, y, 0.5, 0.472, 0.011, 0.017)),
    [...C.flameCore, 0.98],
    [0.48, 0.43, 0.52, 0.5],
  );

  // Fener külahı ve tepe tepeliği.
  paint(canvas, (x, y) => sdCircle(x, y, 0.5, 0.246, 0.021), [...C.brass, 1], [0.47, 0.22, 0.53, 0.27]);
  const roof = [
    [0.5, 0.24],
    [0.568, 0.281],
    [0.644, 0.346],
    [0.356, 0.346],
    [0.432, 0.281],
  ];
  paint(
    canvas,
    (x, y) => sdPolygon(x, y, roof),
    (x, y) => {
      const t = clamp((y - 0.24) / 0.106);
      const side = clamp(Math.abs(x - 0.5) / 0.145) * 0.35;
      return [...mix(C.brassLight, C.brassDark, clamp(t * 0.7 + side)), 1];
    },
    [0.34, 0.23, 0.66, 0.36],
  );
  paint(
    canvas,
    (x, y) => sdRoundRect(x, y, 0.5, 0.351, 0.148, 0.013, 0.012),
    (x, y) => {
      const t = clamp((x - 0.35) / 0.3);
      return [...mix3(C.brassLight, C.brass, C.brassDark, t), 1];
    },
    [0.34, 0.33, 0.66, 0.37],
  );
  paint(
    canvas,
    (x, y) => sdSegment(x, y, 0.374, 0.343, 0.626, 0.343, 0.005),
    [...C.creamLight, 0.5],
    [0.36, 0.335, 0.64, 0.35],
  );

  // Fener tabanı ve ayağı.
  paint(
    canvas,
    (x, y) => sdRoundRect(x, y, 0.5, 0.575, 0.13, 0.025, 0.014),
    (x, y) => {
      const t = clamp((x - 0.37) / 0.26);
      const v = clamp((y - 0.55) / 0.05);
      return [...mix3(C.brassLight, C.brass, C.brassDark, clamp(t * 0.65 + v * 0.35)), 1];
    },
    [0.36, 0.54, 0.64, 0.61],
  );
  paint(
    canvas,
    (x, y) => sdRoundRect(x, y, 0.5, 0.605, 0.087, 0.013, 0.009),
    [...C.brassDeep, 1],
    [0.4, 0.59, 0.6, 0.625],
  );
  paint(
    canvas,
    (x, y) => sdSegment(x, y, 0.395, 0.566, 0.605, 0.566, 0.005),
    [...C.creamLight, 0.42],
    [0.38, 0.558, 0.62, 0.574],
  );

  return canvas;
}

function toRgbaBuffer(canvas) {
  const { size, data } = canvas;
  const output = Buffer.alloc(size * size * 4);
  for (let i = 0; i < output.length; i += 4) {
    output[i] = Math.round(clamp(data[i]) * 255);
    output[i + 1] = Math.round(clamp(data[i + 1]) * 255);
    output[i + 2] = Math.round(clamp(data[i + 2]) * 255);
    output[i + 3] = Math.round(clamp(data[i + 3]) * 255);
  }
  return output;
}

mkdirSync(PUBLIC_DIR, { recursive: true });

const targets = [
  ['pwa-192x192.png', 192],
  ['pwa-512x512.png', 512],
  ['apple-touch-icon.png', 180],
];

for (const [filename, size] of targets) {
  const canvas = drawIcon(size);
  const png = encodePng(size, size, toRgbaBuffer(canvas));
  const target = join(PUBLIC_DIR, filename);
  writeFileSync(target, png);
  console.log(`${filename}: ${size}x${size}, ${png.length} bayt`);
}
