/**
 * Bridge tracks through MixInKey's cache: the shortest chain of cached tracks
 * from Track 1 to Track 2 where every hop mixes (same, relative or ±1 key and
 * a BPM within 6%, widening to 8% and 10% only as needed), with at most
 * `MAX_INTERMEDIATE_HOPS` tracks between. Among chains of that length it takes
 * the one whose tracks best share the two ends' style (`styleMatch`: artists,
 * genres), then the smoothest key moves, so an amapiano pair bridges through
 * amapiano rather than through whichever house tracks were cached first. When
 * no chain reaches Track 2, it returns the partial path to the reachable track
 * closest to it.
 */
import {
  getKeyCompatibility,
  type CamelotKey,
} from "@/lib/camelot";
import { splitArtists } from "@/lib/recs/normalize";
import { styleMatch, type StyleProfile } from "@/lib/recs/style";

export const BPM_TOLERANCES = [0.06, 0.08, 0.10] as const;
export const MAX_INTERMEDIATE_HOPS = 4;

const BRIDGE_KEY_TYPES = new Set([
  "perfect",
  "relative",
  "energy_boost",
  "energy_drop",
  "adjacent",
]);

export interface BridgeGraphNode {
  id: string;
  name: string;
  artist: string;
  image: string | null;
  bpm: number;
  camelot: CamelotKey;
  /** Genre tags (from the cache), used to keep a bridge in the ends' style. */
  genres?: string[];
}

export interface BridgePathSearchResult {
  nodes: BridgeGraphNode[];
  complete: boolean;
  bpmTolerance: number;
}

export function isAdjacentOrRelative(a: CamelotKey, b: CamelotKey): boolean {
  return BRIDGE_KEY_TYPES.has(getKeyCompatibility(a, b).type);
}

export function bpmWithinTolerance(
  candidateBpm: number,
  targetBpm: number,
  tolerance: number
): boolean {
  if (candidateBpm <= 0 || targetBpm <= 0) return false;
  return Math.abs(candidateBpm - targetBpm) / targetBpm <= tolerance;
}

function nodesConnected(
  a: BridgeGraphNode,
  b: BridgeGraphNode,
  tolerance: number
): boolean {
  if (a.id === b.id) return false;
  if (!isAdjacentOrRelative(a.camelot, b.camelot)) return false;
  return bpmWithinTolerance(a.bpm, b.bpm, tolerance);
}

function buildAdjacency(nodes: BridgeGraphNode[], tolerance: number): number[][] {
  const adj: number[][] = Array.from({ length: nodes.length }, () => []);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      if (nodesConnected(nodes[i], nodes[j], tolerance)) {
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }
  return adj;
}

function reconstructPath(
  nodes: BridgeGraphNode[],
  parent: Array<number | null>,
  startIndex: number,
  endIndex: number
): BridgeGraphNode[] {
  const indexes: number[] = [];
  let current: number | null = endIndex;
  while (current != null) {
    indexes.push(current);
    if (current === startIndex) break;
    current = parent[current];
  }
  indexes.reverse();
  if (indexes[0] !== startIndex) return [];
  return indexes.map((index) => nodes[index]);
}

/** Hops from `from` to every node within `limit` hops (−1 beyond). */
function distances(adj: number[][], from: number, limit: number): number[] {
  const depth: number[] = Array(adj.length).fill(-1);
  depth[from] = 0;
  const queue = [from];
  while (queue.length > 0) {
    const index = queue.shift()!;
    if (depth[index] >= limit) continue;
    for (const next of adj[index]) {
      if (depth[next] !== -1) continue;
      depth[next] = depth[index] + 1;
      queue.push(next);
    }
  }
  return depth;
}

/** How well a track fits the two ends' style: `styleMatch` against each end, summed (0–2). */
function styleAffinity(start: BridgeGraphNode, end: BridgeGraphNode): (node: BridgeGraphNode) => number {
  const profile = (n: BridgeGraphNode): StyleProfile => ({ title: n.name, artists: splitArtists(n.artist), genres: n.genres ?? [], similar: [] });
  const profiles = [profile(start), profile(end)];
  return (node) => profiles.reduce((sum, p) => sum + styleMatch(p, { artist: node.artist, genres: node.genres ?? [] }).score, 0);
}

/**
 * The shortest path from start to end within the hop limit. Among paths of
 * that length: the most in the ends' style, then the smoothest key moves, then
 * the first found.
 */
function shortestPathBfs(
  nodes: BridgeGraphNode[],
  startIndex: number,
  endIndex: number,
  tolerance: number
): BridgeGraphNode[] | null {
  if (startIndex === endIndex) return [nodes[startIndex]];

  const adj = buildAdjacency(nodes, tolerance);
  const limit = MAX_INTERMEDIATE_HOPS + 1;
  const fromStart = distances(adj, startIndex, limit);
  const length = fromStart[endIndex];
  if (length < 0) return null;
  const toEnd = distances(adj, endIndex, limit);
  const onPath = (i: number) => fromStart[i] >= 0 && toEnd[i] >= 0 && fromStart[i] + toEnd[i] === length;

  // Best way to reach each node on a shortest path, layer by layer: [style, smoothness], compared in order.
  const affinity = styleAffinity(nodes[startIndex], nodes[endIndex]);
  const best = new Map<number, { style: number; smooth: number; parent: number | null }>([[startIndex, { style: 0, smooth: 0, parent: null }]]);
  for (let layer = 1; layer <= length; layer++) {
    for (let v = 0; v < nodes.length; v++) {
      if (fromStart[v] !== layer || !onPath(v)) continue;
      const own = v === endIndex ? 0 : affinity(nodes[v]);
      for (const u of adj[v]) {
        const from = best.get(u);
        if (!from || fromStart[u] !== layer - 1) continue;
        const style = from.style + own;
        const smooth = from.smooth + getKeyCompatibility(nodes[u].camelot, nodes[v].camelot).score;
        const current = best.get(v);
        if (!current || style > current.style + 1e-9 || (Math.abs(style - current.style) <= 1e-9 && smooth > current.smooth)) {
          best.set(v, { style, smooth, parent: u });
        }
      }
    }
  }

  const path: BridgeGraphNode[] = [];
  for (let i: number | null = endIndex; i != null; i = best.get(i)?.parent ?? null) path.push(nodes[i]);
  return path.reverse();
}

function closenessToTarget(node: BridgeGraphNode, target: BridgeGraphNode): number {
  const keyScore = getKeyCompatibility(node.camelot, target.camelot).score;
  const bpmDelta = Math.abs(node.bpm - target.bpm) / Math.max(target.bpm, 1);
  const bpmScore = Math.max(0, 1 - bpmDelta) * 100;
  return keyScore + bpmScore;
}

function bestPartialPath(
  nodes: BridgeGraphNode[],
  startIndex: number,
  endIndex: number,
  tolerance: number
): BridgeGraphNode[] {
  const adj = buildAdjacency(nodes, tolerance);
  const maxNodes = MAX_INTERMEDIATE_HOPS + 2;
  const parent: Array<number | null> = Array(nodes.length).fill(null);
  const depth = Array(nodes.length).fill(-1);
  const queue: number[] = [startIndex];
  depth[startIndex] = 0;

  while (queue.length > 0) {
    const index = queue.shift()!;
    if (depth[index] >= maxNodes - 1) continue;

    for (const next of adj[index]) {
      if (depth[next] !== -1) continue;
      depth[next] = depth[index] + 1;
      parent[next] = index;
      queue.push(next);
    }
  }

  const target = nodes[endIndex];
  let bestIndex = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < nodes.length; i++) {
    if (i === startIndex || i === endIndex) continue;
    if (depth[i] === -1) continue;
    const score = closenessToTarget(nodes[i], target);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  if (bestIndex < 0) return [nodes[startIndex]];
  return reconstructPath(nodes, parent, startIndex, bestIndex);
}

export function findBridgePath(
  nodes: BridgeGraphNode[],
  startId: string,
  endId: string
): BridgePathSearchResult | null {
  const startIndex = nodes.findIndex((node) => node.id === startId);
  const endIndex = nodes.findIndex((node) => node.id === endId);
  if (startIndex < 0 || endIndex < 0) return null;

  for (const tolerance of BPM_TOLERANCES) {
    const path = shortestPathBfs(nodes, startIndex, endIndex, tolerance);
    if (path && path.length >= 2) {
      return { nodes: path, complete: true, bpmTolerance: tolerance };
    }
  }

  const widest = BPM_TOLERANCES[BPM_TOLERANCES.length - 1];
  const partial = bestPartialPath(nodes, startIndex, endIndex, widest);
  return { nodes: partial, complete: false, bpmTolerance: widest };
}
