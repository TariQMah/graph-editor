# Spatial editing

Graph Editor keeps spatial editing deterministic and document-oriented. The public helpers in `@moritzbrantner/graph-editor` operate on a `GraphEditorDocument` and return the next normalized document together with the node ids that actually changed.

## Operations

- `nudgeGraphEditorNodes` moves a selected set by a caller-defined delta. Keyboard bindings remain host-owned.
- `snapGraphEditorNodesToGrid` snaps selected node origins to a configurable grid and origin.
- `alignGraphEditorNodes` aligns measured node bounds on left, center, right, top, middle, or bottom axes.
- `distributeGraphEditorNodes` evenly distributes three or more measured nodes while preserving the outer span.

These functions do not own UI, selection gestures, or rendering. Hosts can compose them with Graph Editor operations/history so the same deterministic mechanics work in React, headless tools, or other renderers.

## Spatial index

`createGraphEditorSpatialIndex(document, { getNodeBounds, cellSize?, hiddenNodeIds? })` (also on `/core`) builds a React-independent, retained grid index over node bounds supplied by the caller. `query(bounds, { overscan })` returns intersecting node ids in document order; touching edges count as intersecting.

The index owns a snapshot and never observes documents. Callers invalidate it explicitly: `updateNodes(document, nodeIds)` re-reads geometry for moved or resized nodes, and falls back to `rebuild(document)` when nodes were added, removed, or reordered. Hidden nodes and the cell size are fixed per index; create a new index to change them. `getIndexedBounds()` returns the extent of all indexed nodes (maintained incrementally). `getStats()` exposes deterministic `candidateVisits`, `queries`, `rebuilds`, and `updates` counters for regression ratchets.

## Viewport culling in GraphCanvas

`GraphCanvas` uses the retained index to render only nodes near the visible surface. The `virtualization` prop is automatic by default: culling activates only when the node count exceeds `threshold` (default 500), so smaller documents render exactly as before. `virtualization={false}` always renders every node; `virtualization={{ threshold, overscan }}` tunes the threshold and the screen-pixel overscan (default 400, converted to graph units by the current zoom).

While culling:

- culled nodes leave the DOM and appear when they enter the overscan (plain pop-in, no placeholders);
- the focused node, dragged node(s), the connection source and hovered target, and the keyboard navigation target always render; off-screen selected nodes do not, because delete, nudge, and inspectors operate by id;
- group frames render when their bounds intersect the culling bounds;
- a polite status (`data-slot="workflow-builder-render-status"`) reads "Showing N of M nodes", and the surface exposes `data-virtualized`, `data-nodes-rendered`, and `data-nodes-considered`;
- edges are culled with the nodes (see below); rendered edges to culled nodes use computed port geometry, because `measurePorts="dom"` can only measure rendered nodes.

`planGraphCanvasNodeRender` is the pure planner behind this. Its `stats` (`totalNodes`, `nodesConsidered`, `nodesRendered`, `pinnedOutsideViewport`) are deterministic work counters for regression ratchets. Fit view, the minimap, marquee selection, and keyboard navigation read document geometry, not the DOM, so they cover culled nodes too.

## Edge culling

While node culling is active, `GraphCanvas` also skips path generation and SVG elements for edges irrelevant to the viewport. `planGraphCanvasEdgeRender` is the pure planner behind it:

- Relevance comes from authoritative node geometry, never the DOM: each edge's bounds are the convex hull of its cubic curve between the computed port points, expanded by the 8px hit-stroke margin (`getGraphCanvasEdgeCurveBounds`). A retained edge index answers the culling query; moving nodes updates only their incident edges.
- An edge renders when its curve bounds intersect the node plan's culling bounds (viewport plus overscan). Cross-viewport edges, including ones whose endpoints are both culled, render as their full path; the surface clips it, and the same path is the hit target, so selecting and rewiring them works as usual.
- Selected edges, the hovered edge, and the edge being rewired always render, so their rewire handles stay available.
- Culled edges leave the DOM and the tab order, like culled nodes. Marquee selection still tests every visible edge's endpoints, so it selects culled edges too.
- The minimap does not draw edges and is unaffected.
- The surface exposes `data-edges-rendered` and `data-edges-considered`; the plan's `stats` (`totalEdges`, `edgesConsidered`, `edgesRendered`, `pinnedOutsideViewport`) are deterministic counters for ratchets.

## Index-backed interactions

The same retained index answers the hot interaction queries, so their cost follows the neighbourhood rather than the document size. All helpers are headless (`/core`) and return the same result as the whole-document scan they replace; differential tests keep the reference scans alongside them.

- `queryGraphEditorNodesNearBounds(index, bounds, { distance, excludeNodeIds })` returns node ids within `distance` of `bounds` on both axes. `GraphCanvas` drag snapping queries the dragged node's bounds at the pointer position expanded by the 28px snap distance, then applies its port-matching rules to those candidates only. Port centers lie inside node bounds, so no reachable snap target is missed. Hidden nodes stay snap targets, as before.
- `getGraphEditorSelectionFromSpatialIndex(document, bounds, index, { mode, selection, excludeNodeIds, items })` is marquee selection with nodes queried from the index; `items` (edge and group bounds) are still tested directly. The result equals `getGraphEditorSelectionFromBounds` over every node followed by `items`. Both now apply hits in one normalization pass, and `normalizeGraphEditorSelection` is linear in document size for selections of any size.
- `findGraphEditorNodeInDirection(index, fromNodeId, direction, { excludeNodeIds })` is directional keyboard navigation over node centers: nodes strictly ahead win by smallest perpendicular offset, then smallest distance ahead, then `localeCompare` id order. It sweeps a band around the origin's axis in doubling chunks, starting with exact alignment, widening only while nothing is found and narrowing to the best offset once something is.

`GraphCanvas` keeps one index over every node (hidden ones included) for culling, snapping, marquee, and navigation; each consumer filters hidden nodes. `src/index-tests/spatial-interactions.test.ts` ratchets the index's `candidateVisits` for each query on 500, 2,000, and 10,000-node grids, and `src/graph-editor.bench.ts` benchmarks each query against its reference scan. `GraphWorkbench`'s own navigation hotkeys still use the reference scan, since the workbench has no retained index.

## Work counters and performance ratchets

`GraphCanvas` can report the work it does through deterministic counters. Pass a counter object from `createGraphCanvasWorkCounters()` as the `workCounters` prop; the canvas increments it in place while it renders and handles interactions, and never changes behavior because of it. `resetGraphCanvasWorkCounters` zeroes it in place, `diffGraphCanvasWorkCounters(after, before)` gives the work between two snapshots, and `graphCanvasWorkCounterNames` lists the counters in a stable order. They are exported from the root and `/react`.

| Counters                                                                                                         | Work counted                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `nodePlans`, `nodeCandidates`, `nodesRendered`                                                                   | Node render plans, node bounds they tested (every visible node when not culling), and nodes they render.                                                                                                                                                                                                            |
| `edgePlans`, `edgeCandidates`, `edgeGeometry`                                                                    | Edge render plans, edge curve bounds they tested, and edge paths generated.                                                                                                                                                                                                                                         |
| `nodeIndexBuilds`, `nodeIndexUpdates`, `nodeIndexReuses`, and the same for `edgeIndex`                           | Retained spatial-index syncs: built or fully rebuilt, updated for moved nodes only, or kept unchanged.                                                                                                                                                                                                              |
| `snapQueries`/`snapCandidates`, `navigationQueries`/`navigationCandidates`, `marqueeQueries`/`marqueeCandidates` | Index-backed interaction queries and the index candidates each visited.                                                                                                                                                                                                                                             |
| `portMeasurementPasses`, `portMeasurements`                                                                      | `measurePorts="dom"` passes and the port elements they measured.                                                                                                                                                                                                                                                    |
| `nodeScans`, `edgeScans`                                                                                         | Passes over every node or edge in render and interaction paths, such as id maps, node bounds, rendered-node order, and the moved-node array of a drag frame. Spatial-index maintenance is counted by the index counters instead, and the minimap, which deliberately draws whole-document geometry, is not counted. |

Counts follow React's computations, so StrictMode's double rendering doubles them. `planGraphCanvasNodeRender` and `planGraphCanvasEdgeRender` take optional `nodeIds`/`edgeIds` lookups (a `Set` or a `Map` by id). With them, pinned ids are resolved without a pass over the document; `GraphCanvas` passes them.

### Representative scenarios

The shared fixtures in `examples/workbench/src/large-graph-fixtures.ts` are grids in three sizes: `small` (500 nodes / 1,000 edges, below the culling threshold), `medium` (2,000 / 5,000), and `large` (5,000 / 15,000). Each size runs the same named scenarios in order on one mounted canvas:

- `mount`: the first render, including both index builds;
- `idle`: three host re-renders with equal data (quiescent);
- `pan`: an 8-step pointer pan; `zoom`: four ctrl+wheel steps;
- `navigate`: selecting a node and four arrow keys; `drag`: a 6-frame node drag; `marquee`: one shift-marquee;
- `stress`: minimum zoom (0.1) and two pans there (bounded stress).

### Blocking checks

- `src/index-tests/canvas-work-counters.test.ts` (jsdom, part of `bun run test`) compares the work of every scenario with the versioned baselines in `src/index-tests/__baselines__/graph-canvas-work.<size>.json`. The regression threshold is zero: any change to a count fails. After a deliberate change, regenerate them with `bunx vitest run -u src/index-tests/canvas-work-counters.test.ts` and review the diff in the PR. Explain higher counts as accepted costs; lower counts lock in the improvement. The same test also enforces structural ceilings that hold whatever the baseline says. For example, an idle re-render does no work, no interaction rebuilds an index, culled pans render and test a viewport-bounded number of nodes, and snap, navigation, and marquee queries visit a neighbourhood.
- `src/canvas-work-counters.e2e.spec.ts` (Playwright) runs the browser scenarios on `/?fixture=large-graph&edges=15000`. The fixture takes `nodes`, `edges`, `zoom`, `x`, `y`, `measurePorts=dom`, and `virtualization=off` parameters and exposes its counters as `window.graphCanvasWorkCounters`. Because the examples run in StrictMode, its ceilings are zero checks or per-operation ratios: a settled canvas stays idle with computed or DOM-measured ports, pans never rebuild or update an index, drag snapping and navigation visit a neighbourhood, DOM port measurement is bounded by the rendered nodes, and minimum zoom stays well below the document size.

### Informational timing

Wall-clock numbers never block. `bun run bench` (`src/graph-editor.bench.ts`) times render planning on the same three fixtures next to the existing index and query benchmarks. The Playwright scenarios attach their durations as test annotations. Compare timings only on controlled infrastructure.

The current baselines show the remaining costs. At minimum zoom, `large` still renders about 1,300 nodes and generates about 3,900 edge paths per plan, because there is no level of detail. A drag frame still runs about seven whole-node passes (maps, bounds, layer order, and index change detection) besides the incremental index updates.
