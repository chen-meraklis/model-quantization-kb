import { cues, duration } from './story.mjs';

const HALF_FOV = Math.tan(Math.PI / 10);
const EPSILON = 1e-9;

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function vector3(value, fallback = [0, 0, 0]) {
  if (Array.isArray(value)) return [finite(value[0], fallback[0]), finite(value[1], fallback[1]), finite(value[2], fallback[2])];
  if (value && typeof value === 'object') {
    return [finite(value.x, fallback[0]), finite(value.y, fallback[1]), finite(value.z, fallback[2])];
  }
  return [...fallback];
}

function nodePosition(node) {
  return vector3(node?.position, [finite(node?.x), finite(node?.y), finite(node?.z)]);
}

function nodeHalfSize(node) {
  if (node?.w != null || node?.h != null || node?.d != null) {
    return [
      Math.abs(finite(node?.w, 1.8)) / 2,
      Math.abs(finite(node?.h, 1.1)) / 2,
      Math.abs(finite(node?.d, 0.9)) / 2,
    ];
  }
  if (typeof node?.size === 'number') {
    const radius = Math.abs(finite(node.size, 0.9));
    return [radius, radius, radius];
  }
  if (node?.size != null) {
    const size = vector3(node.size, [1.8, 1.1, 0.9]);
    return size.map(value => Math.abs(value) / 2);
  }
  if (node?.radius != null) {
    const radius = Math.abs(finite(node.radius, 0.9));
    return [radius, radius, radius];
  }
  return [
    Math.abs(finite(node?.width ?? node?.w, 1.8)) / 2,
    Math.abs(finite(node?.height ?? node?.h, 1.1)) / 2,
    Math.abs(finite(node?.depth ?? node?.d, 0.9)) / 2,
  ];
}

function normalizeBounds(min, max) {
  if (min == null || max == null) return null;
  const low = vector3(min);
  const high = vector3(max);
  const valid = low.every((value, axis) => Number.isFinite(value) && Number.isFinite(high[axis]) && high[axis] >= value);
  return valid ? { min: low, max: high } : null;
}

function graphBounds(graph) {
  const raw = graph?.bounds;
  if (Array.isArray(raw)) {
    if (raw.length >= 2 && raw.every(value => Array.isArray(value) || (value && typeof value === 'object'))) {
      const nested = normalizeBounds(raw[0], raw[1]);
      if (nested) return nested;
    }
    if (raw.length >= 6) {
      const flat = normalizeBounds(raw.slice(0, 3), raw.slice(3, 6));
      if (flat) return flat;
    }
    if (raw.length === 4) {
      const planar = normalizeBounds([raw[0], raw[2], 0], [raw[1], raw[3], 0]);
      if (planar) return planar;
    }
  } else if (raw && typeof raw === 'object') {
    const nested = normalizeBounds(raw.min ?? raw.lower, raw.max ?? raw.upper);
    if (nested) return nested;
    if ([raw.minX, raw.minY, raw.maxX, raw.maxY].every(value => value != null)) {
      const planar = normalizeBounds([raw.minX, raw.minY, 0], [raw.maxX, raw.maxY, 0]);
      if (planar) return planar;
    }
    if ([raw.minX, raw.minY, raw.minZ, raw.maxX, raw.maxY, raw.maxZ].every(value => value != null)) {
      const flat = normalizeBounds(
        [raw.minX, raw.minY, raw.minZ],
        [raw.maxX, raw.maxY, raw.maxZ],
      );
      if (flat) return flat;
    }
    const center = vector3(raw.center ?? raw, [finite(raw.x), finite(raw.y), finite(raw.z)]);
    const size = vector3(raw.size, [
      finite(raw.width, finite(raw.maxX) - finite(raw.minX)),
      finite(raw.height, finite(raw.maxY) - finite(raw.minY)),
      finite(raw.depth, finite(raw.maxZ) - finite(raw.minZ)),
    ]).map(value => Math.abs(value));
    if (size.some(value => value > 0)) {
      const centered = normalizeBounds(center.map((value, axis) => value - size[axis] / 2), center.map((value, axis) => value + size[axis] / 2));
      if (centered) return centered;
    }
  }

  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  if (nodes.length) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const node of nodes) {
      const position = nodePosition(node);
      const half = nodeHalfSize(node);
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], position[axis] - half[axis]);
        max[axis] = Math.max(max[axis], position[axis] + half[axis]);
      }
    }
    const derived = normalizeBounds(min, max);
    if (derived) return derived;
  }
  return { min: [-10, -6, -2], max: [10, 6, 2] };
}

function centerAndHalf(bounds) {
  const center = bounds.min.map((value, axis) => (value + bounds.max[axis]) / 2);
  const half = bounds.max.map((value, axis) => Math.max(EPSILON, (value - bounds.min[axis]) / 2));
  return { center, half };
}

function fitDistance(half, aspect, minimum, padding = 1) {
  const horizontal = half[0] / (HALF_FOV * Math.max(EPSILON, aspect));
  const vertical = half[1] / HALF_FOV;
  const depth = half[2] / HALF_FOV;
  return Math.max(minimum, horizontal, vertical, depth) * padding;
}

function tangent(points, index, key, axis) {
  if (index <= 0 || index >= points.length - 1) return 0;
  const before = points[index - 1];
  const point = points[index];
  const after = points[index + 1];
  const h0 = point.time - before.time;
  const h1 = after.time - point.time;
  if (h0 <= EPSILON || h1 <= EPSILON) return 0;
  const d0 = (finite(point[key]?.[axis]) - finite(before[key]?.[axis])) / h0;
  const d1 = (finite(after[key]?.[axis]) - finite(point[key]?.[axis])) / h1;
  if (d0 * d1 <= 0) return 0;
  const w0 = 2 * h1 + h0;
  const w1 = h1 + 2 * h0;
  const denominator = w0 / d0 + w1 / d1;
  return denominator === 0 ? 0 : (w0 + w1) / denominator;
}

export function sampleCameraPath(points, time) {
  if (!Array.isArray(points) || points.length === 0) {
    return { index: 0, progress: 0, from: null, to: null, target: [0, 0, 0], offset: [0, 0, 30] };
  }
  if (points.length === 1) {
    const point = points[0];
    const numericTime = Number(time);
    return {
      index: 0,
      progress: !Number.isNaN(numericTime) && numericTime >= finite(point.time) ? 1 : 0,
      from: point.node ?? null,
      to: point.node ?? null,
      target: vector3(point.target),
      offset: vector3(point.offset),
    };
  }

  const numericTime = Number(time);
  const requested = Number.isNaN(numericTime) ? finite(points[0].time) : numericTime;
  let index = 0;
  for (let i = 0; i < points.length; i += 1) {
    if (requested >= finite(points[i].time)) index = i;
    else break;
  }
  index = Math.max(0, Math.min(points.length - 2, index));
  const from = points[index];
  const to = points[index + 1];
  const span = finite(to.time) - finite(from.time);
  const progress = span > EPSILON ? clamp((requested - finite(from.time)) / span, 0, 1) : 0;
  const u2 = progress * progress;
  const u3 = u2 * progress;
  const result = { index, progress };

  for (const key of ['target', 'offset']) {
    const length = Math.max(3, from[key]?.length || 0, to[key]?.length || 0);
    result[key] = Array.from({ length }, (_, axis) => {
      const a = finite(from[key]?.[axis]);
      const b = finite(to[key]?.[axis]);
      const h00 = 2 * u3 - 3 * u2 + 1;
      const h10 = u3 - 2 * u2 + progress;
      const h01 = -2 * u3 + 3 * u2;
      const h11 = u3 - u2;
      return h00 * a + h10 * span * tangent(points, index, key, axis) + h01 * b + h11 * span * tangent(points, index + 1, key, axis);
    });
  }

  if (from.node && to.node && from.node !== to.node) {
    const travel = Math.hypot(...result.target.map((value, axis) => finite(to.target?.[axis]) - finite(from.target?.[axis])));
    const pullback = Math.min(9, Math.max(0, travel - 3) * 0.65) * Math.sin(Math.PI * progress) ** 2;
    result.offset[0] += pullback * 0.08;
    result.offset[1] += pullback * 0.12;
    result.offset[2] += pullback;
  }

  result.from = from.node ?? null;
  result.to = to.node ?? null;
  return result;
}

export function buildCameraPaths(graphs, width, height) {
  if (!Array.isArray(graphs) || graphs.length === 0) return [];
  const viewWidth = Math.max(1, finite(width, 1)) / graphs.length;
  const viewHeight = Math.max(1, finite(height, 1));
  const aspect = viewWidth / viewHeight;

  return graphs.map((graph, graphIndex) => {
    const { center, half } = centerAndHalf(graphBounds(graph));
    const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
    const overviewDistance = fitDistance(half, aspect, 24, 1.18);
    const pose = (cue, cueIndex, travel = 0) => {
      const targets = Array.isArray(cue.targets) ? cue.targets : [cue.targets];
      const targetId = targets[graphIndex] ?? null;
      const node = targetId ? nodes.find(value => value.id === targetId) : null;
      if (cue.overview || !node) {
        const distance = overviewDistance * (1 - travel * 0.025);
        return {
          node: null,
          target: [center[0], center[1] + travel * 0.12, center[2]],
          offset: [distance * 0.46, distance * 0.24, distance],
        };
      }
      const position = nodePosition(node);
      const closeDistance = fitDistance(nodeHalfSize(node), aspect, 8.8, cue.closer ? 1.28 : 1.4) * (1 - travel * 0.03);
      const sway = Math.sin(cueIndex * 0.9) * 0.025;
      return {
        node: node.id,
        target: [position[0], position[1] + 0.18 + travel * 0.06, position[2]],
        offset: [closeDistance * (0.11 + sway), closeDistance * 0.08, closeDistance],
      };
    };

    if (cues.length === 0) {
      return [
        { time: 0, ...pose({ overview: true, targets: [] }, 0, 0) },
        { time: 1, ...pose({ overview: true, targets: [] }, 0, 1) },
      ];
    }

    const points = [];
    cues.forEach((cue, cueIndex) => {
      const nextTime = cues[cueIndex + 1]?.time ?? duration;
      const span = Math.max(0, nextTime - cue.time);
      points.push({ time: cue.time, ...pose(cue, cueIndex, 0) });
      if (cueIndex === cues.length - 1) {
        if (duration > cue.time + EPSILON) points.push({ time: duration, ...pose(cue, cueIndex, 1) });
      } else {
        const middle = cue.time + Math.min(1.8, span * 0.46);
        if (middle > cue.time + EPSILON) points.push({ time: middle, ...pose(cue, cueIndex, 1) });
      }
    });
    return points;
  });
}
