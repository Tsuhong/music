import type { Album } from '../album-lab-v2';
import { passage } from './config';

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (start: number, end: number, value: number) => {
  const t = clamp((value - start) / (end - start));
  return t * t * (3 - 2 * t);
};

export function albumHash(id: string) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  return hash >>> 0;
}

function seededRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function createScene(albums: Album[], seed: number) {
  const random = seededRandom(seed);
  const order = [...albums];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const { lanes, depth, scatter } = passage;
  const density = clamp(order.length / depth.denseCollection);
  const spacing = mix(depth.spacing.sparse, depth.spacing.dense, density);
  const mirror = random() < .5 ? -1 : 1;
  const nodes = order.map((album, i) => {
    const lane = lanes[i % lanes.length];
    const tier = Math.floor(i / lanes.length);
    const side = tier % 2 ? -mirror : mirror;
    const yOffset = (random() - .5) * scatter.y;
    const x = (lane.x + (random() - .5) * scatter.x) * side;
    const z = 1 + (tier * depth.tierLength + lane.depth + random() * scatter.depth) * spacing;
    if (order.length <= 2) {
      return { album, x: x * .63, y: i ? .18 : -.15, portraitY: i ? .33 : -.24, z: z + .37 };
    }
    return { album, x, y: lane.y + yOffset, portraitY: lane.portraitY + yOffset, z };
  });
  const end = Math.max(0, (nodes.at(-1)?.z ?? 0) - depth.endDistance);
  return { nodes, end };
}

export type PassageNode = ReturnType<typeof createScene>['nodes'][number];

export function createView(width: number, height: number, economical: boolean) {
  const { coverSize, landscapeAspect, portraitAspect, nearWidth, nearHeightLimit } = passage;
  const wide = smooth(portraitAspect, landscapeAspect, width / height);
  const focal = Math.min(width * passage.focalWidth, height * passage.focalHeight);
  const targetSize = Math.min(width * mix(nearWidth.portrait, nearWidth.landscape, wide), height * nearHeightLimit);
  return {
    width, height, focal, wide, targetSize, economical,
    near: focal * coverSize / targetSize,
    originX: width * passage.vanishingPoint[0],
    originY: height * passage.vanishingPoint[1],
    yaw: mix(passage.yaw.portrait, passage.yaw.landscape, wide),
  };
}

export function sceneWindow(nodes: PassageNode[], camera: number) {
  const lowerBound = (depth: number) => {
    let min = 0, max = nodes.length;
    while (min < max) {
      const mid = (min + max) >>> 1;
      if (nodes[mid].z < depth) min = mid + 1;
      else max = mid;
    }
    return min;
  };
  // Advance the mounted window a section at a time, retaining covers on both sides for reversal.
  const section = Math.floor(camera / passage.depth.preload) * passage.depth.preload;
  return [lowerBound(section - passage.depth.preload),
    lowerBound(section + passage.depth.farFade[1] + 2 * passage.depth.preload)] as const;
}

const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const radians = Math.PI / 180;

export function projectCover(node: PassageNode, camera: number, view: ReturnType<typeof createView>) {
  const depth = node.z - camera;
  const { nearFade, farFade } = passage.depth;
  if (depth <= nearFade[0] || depth >= farFade[1]) return null;

  const { near, focal } = view;
  const { coverSize } = passage;
  const x = node.x * view.width * near / focal;
  const y = mix(node.portraitY, node.y, view.wide) * view.height * near / focal;
  const tilt = 1 - smooth(.70, 4.5, depth);
  const yaw = -Math.sign(x) * view.yaw * tilt;
  const pitch = clamp(y / coverSize, -1, 1) * passage.pitch * tilt;
  const sinY = Math.sin(yaw * radians), cosY = Math.cos(yaw * radians);
  const sinX = Math.sin(pitch * radians), cosX = Math.cos(pitch * radians);
  const distance = depth * near;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;

  // Project the same four corners that CSS transforms, including the depth of each tilted edge.
  for (const [u, v] of corners) {
    const half = coverSize / 2;
    const z = distance + half * (sinY * u - cosY * sinX * v);
    if (z <= near * .12) return null;
    const sx = view.originX + focal * (x + half * (cosY * u + sinY * sinX * v)) / z;
    const sy = view.originY + focal * (y + half * cosX * v) / z;
    left = Math.min(left, sx);
    right = Math.max(right, sx);
    top = Math.min(top, sy);
    bottom = Math.max(bottom, sy);
  }
  if (right <= 0 || bottom <= 0 || left >= view.width || top >= view.height) return null;

  const { material } = passage;
  const distanceFade = smooth(2.3, farFade[0], depth);
  const light = mix(material.brightness.near, material.brightness.middle, smooth(.94, 2.35, depth));
  return {
    transform: `translate3d(${x}px,${y}px,${focal - distance}px) rotateY(${yaw}deg) rotateX(${pitch}deg)`,
    opacity: smooth(...nearFade, depth) * (1 - smooth(...farFade, depth)),
    light: mix(light, material.brightness.far, distanceFade),
    // Blur is applied in sleeve space, so compensate for perspective to keep it perceptible far away.
    blur: distanceFade * (view.economical ? material.economicalBlur : material.farBlur) * distance / focal,
    area: (Math.min(right, view.width) - Math.max(0, left)) * (Math.min(bottom, view.height) - Math.max(0, top)),
  };
}
