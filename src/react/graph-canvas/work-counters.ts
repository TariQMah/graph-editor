/**
 * Deterministic work counters that `GraphCanvas` accumulates when it receives a `workCounters`
 * object. Every value counts units of work (bounds tests, generated paths, index maintenance,
 * DOM measurements, whole-document passes), never time, so equal inputs and interactions yield
 * equal counts. They exist for regression ratchets and diagnostics; they do not change behavior.
 *
 * Counts follow React's computations: StrictMode's double invocation doubles them.
 */
export type GraphCanvasWorkCounters = {
  /** Node render plans computed. */
  nodePlans: number;
  /** Node bounds tested by node render plans (every visible node when not culling). */
  nodeCandidates: number;
  /** Nodes rendered, summed over node render plans. */
  nodesRendered: number;
  /** Edge render plans computed. */
  edgePlans: number;
  /** Edge curve bounds tested by edge render plans (every visible edge when not culling). */
  edgeCandidates: number;
  /** Edges whose path geometry was generated, summed over geometry passes. */
  edgeGeometry: number;
  /** Node spatial index created or fully rebuilt. */
  nodeIndexBuilds: number;
  /** Node spatial index updated for moved nodes only. */
  nodeIndexUpdates: number;
  /** Node index syncs that kept the index unchanged. */
  nodeIndexReuses: number;
  /** Edge spatial index created or fully rebuilt. */
  edgeIndexBuilds: number;
  /** Edge spatial index updated for edges incident to moved nodes only. */
  edgeIndexUpdates: number;
  /** Edge index syncs that kept the index unchanged. */
  edgeIndexReuses: number;
  /** Drag-snapping candidate queries. */
  snapQueries: number;
  /** Spatial-index candidates visited by drag-snapping queries. */
  snapCandidates: number;
  /** Directional keyboard-navigation queries. */
  navigationQueries: number;
  /** Spatial-index candidates visited by keyboard-navigation queries. */
  navigationCandidates: number;
  /** Marquee selection commits. */
  marqueeQueries: number;
  /** Spatial-index candidates visited by marquee selection. */
  marqueeCandidates: number;
  /** `measurePorts="dom"` measurement passes. */
  portMeasurementPasses: number;
  /** Port elements measured in the DOM, summed over passes. */
  portMeasurements: number;
  /** Passes over every node in render and interaction paths (spatial-index maintenance excluded). */
  nodeScans: number;
  /** Passes over every edge in render and interaction paths (spatial-index maintenance excluded). */
  edgeScans: number;
};

export type GraphCanvasWorkCounter = keyof GraphCanvasWorkCounters;

/** Counter names in a stable order. */
export const graphCanvasWorkCounterNames: readonly GraphCanvasWorkCounter[] = [
  "nodePlans",
  "nodeCandidates",
  "nodesRendered",
  "edgePlans",
  "edgeCandidates",
  "edgeGeometry",
  "nodeIndexBuilds",
  "nodeIndexUpdates",
  "nodeIndexReuses",
  "edgeIndexBuilds",
  "edgeIndexUpdates",
  "edgeIndexReuses",
  "snapQueries",
  "snapCandidates",
  "navigationQueries",
  "navigationCandidates",
  "marqueeQueries",
  "marqueeCandidates",
  "portMeasurementPasses",
  "portMeasurements",
  "nodeScans",
  "edgeScans",
];

/** A zeroed counter object to pass as `GraphCanvas` `workCounters`. */
export function createGraphCanvasWorkCounters(): GraphCanvasWorkCounters {
  const counters = {} as GraphCanvasWorkCounters;
  resetGraphCanvasWorkCounters(counters);
  return counters;
}

/** Zeroes every counter in place, so a mounted canvas keeps counting into the same object. */
export function resetGraphCanvasWorkCounters(counters: GraphCanvasWorkCounters) {
  for (const name of graphCanvasWorkCounterNames) {
    counters[name] = 0;
  }
}

/** Work done between two snapshots: `after - before` for every counter. */
export function diffGraphCanvasWorkCounters(
  after: Readonly<GraphCanvasWorkCounters>,
  before: Readonly<GraphCanvasWorkCounters>,
): GraphCanvasWorkCounters {
  const diff = {} as GraphCanvasWorkCounters;
  for (const name of graphCanvasWorkCounterNames) {
    diff[name] = after[name] - before[name];
  }
  return diff;
}
