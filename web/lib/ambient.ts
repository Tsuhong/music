export const ambient = {
  storageKey: 'chroma-ambient-motion',
  background: 8,
  strength: .32,
  detailStrength: .40,
  staticStrength: .08,
  scale: 2.35,
  speed: .125,
  transitionMs: 3000,
  settleMs: 320,
  resolution: 176,
  lowResolution: 112,
  fps: 30,
  lowFps: 15,
} as const;

export type Color = [number, number, number];
export type CoverPalette = [hue: number, saturation: number, lightness: number, weight: number][];
export type PaletteIndex = Record<string, CoverPalette>;
export const rampSize = 96;

const mix = (a: number, b: number, fraction: number) => a + (b - a) * fraction;
const smooth = (t: number) => t * t * (3 - 2 * t);
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

// A fixed permutation keeps the same gradient lattice throughout the app session.
const permutation = new Uint8Array(512);
const indices = Array.from({ length: 256 }, (_, i) => i);
let seed = 5239;
for (let i = indices.length - 1; i > 0; i--) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  const j = seed % (i + 1);
  [indices[i], indices[j]] = [indices[j], indices[i]];
}
permutation.set(indices);
permutation.set(indices, 256);

function gradient(hash: number, x: number, y: number, z: number) {
  const h = hash & 15;
  const u = h < 8 ? x : y;
  const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}

function perlin(x: number, y: number, z: number) {
  const floorX = Math.floor(x), floorY = Math.floor(y), floorZ = Math.floor(z);
  const ix = floorX & 255, iy = floorY & 255, iz = floorZ & 255;
  x -= floorX; y -= floorY; z -= floorZ;
  const u = fade(x), v = fade(y), w = fade(z);
  const p = permutation;
  const a = p[ix] + iy, b = p[ix + 1] + iy;
  const aa = p[a] + iz, ab = p[a + 1] + iz, ba = p[b] + iz, bb = p[b + 1] + iz;
  return mix(
    mix(mix(gradient(p[aa], x, y, z), gradient(p[ba], x - 1, y, z), u),
      mix(gradient(p[ab], x, y - 1, z), gradient(p[bb], x - 1, y - 1, z), u), v),
    mix(mix(gradient(p[aa + 1], x, y, z - 1), gradient(p[ba + 1], x - 1, y, z - 1), u),
      mix(gradient(p[ab + 1], x, y - 1, z - 1), gradient(p[bb + 1], x - 1, y - 1, z - 1), u), v),
    w
  );
}

function field(x: number, y: number, time: number) {
  return .72 * perlin(x, y, time) + .28 * perlin(x * 2.1 + 13, y * 2.1, time * 1.25 + 19);
}

function darkColor(hue: number, saturation: number, lightness: number): Color {
  const l = .27 + .19 * (lightness / 100);
  const s = Math.max(0, Math.min(1, (.24 + .30 * (saturation / 100)) * 1.15));
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return 255 * (l + chroma / 2 * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [channel(0), channel(8), channel(4)];
}

export function paletteRamp(covers: Map<string, number>, palettes: PaletteIndex, intensity: number) {
  const ramp = new Float32Array(rampSize * 3);
  const bins = new Map<number, { color: Color; weight: number }>();
  const maxArea = Math.max(1, ...covers.values());
  let totalArea = 0;
  for (const [key, area] of covers) {
    const palette = palettes[key];
    if (!palette?.length) continue;
    const exposure = (area / maxArea) ** .68;
    totalArea += exposure;
    for (const [h, s, l, fraction] of palette) {
      const weight = exposure * fraction;
      const index = Math.round(h / 22.5) % 16;
      const bin = bins.get(index) ?? { color: [0, 0, 0], weight: 0 };
      const color = darkColor(h, s, l);
      color.forEach((channel, i) => { bin.color[i] += channel * weight; });
      bin.weight += weight;
      bins.set(index, bin);
    }
  }
  const selected = [...bins.entries()].filter(([, bin]) => bin.weight / totalArea >= .012)
    .sort((a, b) => b[1].weight - a[1].weight).slice(0, 6).sort(([a], [b]) => a - b);
  if (!selected.length) return ramp;

  const weights = selected.map(([, bin]) => Math.sqrt(bin.weight));
  const totalWeight = weights.reduce((sum, weight) => sum + weight);
  const strength = intensity * Math.min(1, Math.sqrt(selected.reduce((sum, [, bin]) => sum + bin.weight, 0) / totalArea) * 1.4);
  let start = 0;
  const stops = selected.map(([, bin], i) => {
    const span = weights[i] / totalWeight;
    const position = start + span / 2;
    start += span;
    return { position, color: bin.color.map(channel => (channel / bin.weight - ambient.background) * strength) };
  });
  let index = 0;
  for (let i = 0; i < rampSize; i++) {
    const position = i / (rampSize - 1);
    while (index + 1 < stops.length && stops[index + 1].position < position) index++;
    const a = stops[index], b = stops[index + 1] ?? a;
    const amount = a === b ? 0 : smooth(Math.max(0, (position - a.position) / (b.position - a.position)));
    for (let channel = 0; channel < 3; channel++) ramp[i * 3 + channel] = mix(a.color[channel], b.color[channel], amount);
  }
  return ramp;
}

export function paintAmbient(image: ImageData, time: number, ramp: Float32Array) {
  const { width, height, data } = image;
  const scale = ambient.scale / Math.max(width, height);
  for (let y = 0, offset = 0; y < height; y++) {
    for (let x = 0; x < width; x++, offset += 4) {
      const px = x * scale, py = y * scale;
      const blend = Math.max(0, Math.min(1, .5 + .94 * field(px, py, time)));
      const density = Math.max(0, Math.min(1, .53 + .86 * field(px + 31, py + 17, time + 23)));
      const mask = smooth(density) * .85;
      const sample = Math.round(blend * (rampSize - 1)) * 3;
      for (let channel = 0; channel < 3; channel++) {
        data[offset + channel] = ambient.background + ramp[sample + channel] * mask;
      }
      data[offset + 3] = 255;
    }
  }
}

