# @moritzbrantner/graph-editor 0.2.0

## Unreleased

- `@moenarch/editor-core` is now a commit-pinned git dependency on editor-core `main` (`51463ab`, listed in `trustedDependencies`) instead of the npm `^0.4.1` release. The `src/runtime/core-compat.ts` fallback is gone; the runtime uses editor-core's `replaceEditorOperationRuntimeCoreState` and `recordHistory: false` directly. `verify:registry` is renamed `verify:pinned`.
- `@moritzbrantner/ui` is now the git pin `git+https://github.com/moritzbrantner/ui.git#2f8da60` (listed in `trustedDependencies` and `overrides`) instead of the npm `^1.1.0` release, because npm publishing of `ui` is retired. Apps that render the workbench must also import `@moritzbrantner/ui/component-sources.css` next to their theme stylesheet so Tailwind generates the classes of ui's components; the examples and e2e app now do.
- `GraphWorkbench` chrome uses ui's shared editor primitives instead of a fixed CSS grid. Public props and import paths are unchanged; the visible and DOM-level differences are:
  - The palette and inspector are `EditorPane`s in an `EditorPaneLayout` (labelled regions "Palette" and "Inspector"). They resize in pixels by pointer or keyboard splitter, and collapse to a rail with a "Show …" button. `view.showPalette`/`view.showInspector` map to the docked collapsed state, and hidden panes stay mounted instead of unmounting.
  - When the workbench container is narrower than 768px, the panes become overlay drawers that start closed, replacing the old stacked single-column layout. While drawers are active, the `view.showPalette`/`view.showInspector` values that `renderToolbar`, `renderPalette`, and `renderInspector` receive show and hide the drawers. Adding a node from the palette drawer closes it.
  - The toolbar is an `EditorToolbar` with one Tab stop and arrow-key navigation, with tooltips and shortcut hints on its commands. In narrow containers it keeps one horizontally scrolling row.
  - `renderPalette`/`renderInspector` output now renders inside the pane body instead of as a grid column. The built-in `GraphWorkbenchPalette` root is a `div` instead of an `aside`, and its search field has an accessible name.
  - The canvas fills the remaining height of the workbench. Give the `GraphWorkbench` a height through `className`; it defaults to `min-h-[36rem]`. Grid-column classes passed through `className` no longer have any effect.
- `InspectorPanel` renders its header, scrolling body, and footer with `EditorInspector`, `EditorInspectorHeader`, `EditorInspectorContent`, and `EditorInspectorFooter`. Its root is a labelled `section` instead of an `aside`, and it keeps `data-slot="inspector-panel"`.
- `GraphWorkbench` arrow-key navigation (`navigate.*` hotkeys, including rebound keys) is now handled by `GraphCanvas` through its retained spatial index (`findGraphEditorNodeInDirection`). It no longer scans every node, and it skips hidden nodes the same way canvas navigation does.
- `GraphCanvas` interaction update domains (#39, part of #32): viewport/pan/zoom, selection, node drag, connection drag, surface gestures (marquee and pan), and focus/hover pins now live in one internal headless interaction controller with separately notified domains. Public props, import paths, and controlled/uncontrolled behavior are unchanged; controlled and uncontrolled viewport and selection commits share one transition path. Fast pointer updates now rerender only the layer that draws them:
  - panning an uncontrolled canvas rerenders the transformed viewport element only (the whole canvas still rerenders while culling, which depends on the viewport position);
  - marquee moves rerender the marquee overlay, and connection or rewire drag moves rerender the preview path, instead of the canvas and every node;
  - `GraphWorkbench`'s built-in palette and inspector skip viewport and drag frames whose displayed inputs are unchanged. `renderPalette`/`renderInspector` still receive the full controller on every update.
  - Render planning keeps its owner (`render-plan.ts`); it reads the viewport and the interaction pins from the controller.

## Added

- Compact and minimized node contracts on one deterministic geometry model (#48, part of #44).
  - New `/layout` and root exports: `getGraphEditorNodePresentation(node)` returns `"default"`, `"compact"` or `"minimized"`. `getGraphEditorNodeGeometry(node, options)` returns the node's size, header and body heights, and an anchor (`portId`, `direction`, `index`, `x`, `y`) for every port. Also new: the `graphEditorNodeCompactWidth`/`Height` (240/48) and `graphEditorNodeMinimizedWidth`/`Height` (230/36) constants, and the `GraphEditorNodeGeometry`, `GraphEditorNodePortAnchor` and `GraphEditorNodePresentation` types. The geometry returns the same numbers as `getGraphEditorNodeSize` and `getGraphEditorNodePortCenterOffset`. Rendered shells, port dots, edges, snapping, bounds and the minimap all derive from it.
  - Compact (`variant: "compact"`) is an intrinsically small node: one 240×48 line with the label and a one-line port summary. It has no description, body, category chip, menu or minimize control. **Behavior change:** every port of a compact node now renders as its own edge anchor, and each side spreads its anchors evenly over the line, instead of only the first input and first output rendering while all edges met at the vertical center. A compact node ignores `minimized`. Before, it drew compact markup while edges and bounds used minimized geometry.
  - Minimized (`minimized: true`) is a temporary collapsed form of a normal node: one stable 230×36 line (`nodeWidth` still applies) with the label, minimized content and controls. Its ports are edge anchors laid out like a compact node's, so every connection keeps its endpoint. **Behavior change:** this one-line layout (formerly `minimizedLayout: "inline"`) is now the only minimized layout. The former default `stacked` layout, a header above a port-dot row, is gone. `GraphEditorNodeLayoutOptions.minimizedLayout`, `GraphNode` `minimizedLayout`, and `GraphCanvas`/`GraphCanvasNode`/`GraphCanvasMiniMap` `minimizedNodeLayout` are deprecated and ignored. `data-minimized-layout="inline"` stays on minimized nodes.
  - One-line port dots are placed in pixels from the model rather than by percentages, and the compact content line fills the modelled shell instead of a CSS `h-12` that overflowed the border by 2px. The default header has a fixed modelled height instead of a minimum height, so tall title content can't push the port rows off their anchors. No CSS size override is needed to keep rendering and geometry aligned.
  - `GraphCanvas` renders each node's `minimized` exactly as it computes geometry. **Behavior change:** on a canvas without `onNodesChange`, nodes no longer show a minimize button. Before, that button collapsed the node locally while edges, snapping and bounds kept the expanded geometry. A standalone `GraphNode` with a controlled `node.minimized` likewise shows the button only when `onMinimizedChange` is given.
  - New `GraphCanvasMiniMap` `layoutOptions` prop. `GraphCanvas` passes its full layout options, so the minimap bounds now include composed body heights.
  - Nodes expose `data-presentation` (`default`/`compact`/`minimized`). The compact anchor layer is `data-slot="workflow-node-compact-ports"`.
  - Work-counter baselines are unchanged.

- Compact deterministic port rows (#47, part of #44). **Behavior change:** expanded nodes draw each port as one 30px row instead of a 64px card, with 2px instead of 8px between rows, so multi-port nodes are roughly 30–40% shorter. For example, a node with four input rows goes from 397px to 243px.
  - Each row has its connection dot on the node's outer edge, the port label as primary text, and one line of muted metadata toward the node's center: the type and badge (`string · opt`) and a `*` for required ports. The colored row background, inset accent bar and stacked uppercase type/badge/"required" chips are gone. Long labels and types truncate inside the row, and the dot, row height and column width don't change.
  - The whole row stays the port button's hit target, and the target now also extends 12px past the node edge around the dot. Port buttons keep their accessible names (visible label included), and they gain an `aria-describedby` description, such as "string, required", plus a `title` with the full label and metadata.
  - The new `/layout` and root exports `graphEditorNodePortRowHeight` (30) and `graphEditorNodePortRowGap` (2) are the values `getGraphEditorNodeSize`, `getGraphEditorNodePortCenterOffset` and the rendered rows share. The rendered header and rows now match the modelled port centers exactly; before, the node border shifted them by 1px.
  - New DOM hooks: `data-slot="workflow-node-port-label"`, `workflow-node-port-meta`, `workflow-node-port-type`, `workflow-node-port-required` and `graph-node-port-rows`. `workflow-node-port-frame` gains `data-port-direction` and `data-required`. `workflow-node-port-chips` is removed.
  - `renderPortContent` content is now vertically centered over the row's label and metadata, with a white background, and it leaves the anchor gutter at the outer edge uncovered. It must fit in one 30px line.
  - The work-counter baselines changed slightly because nodes are shorter (for example, medium-fixture edge candidates went from 714 to 705).

- Explicit node drag ownership (#46, part of #44). A press starts a node drag only on a declared drag surface, so composed node content needs no event-propagation workarounds.
  - The contract is the `data-graph-node-drag` attribute: the nearest `"handle"` or `"none"` marker wins. Interactive elements count as `"none"` even inside a surface, unless they carry `"handle"` themselves. These include native form controls, buttons, links, labels, editable content and ARIA widget roles. The node shell, header, default title button and port area are surfaces. The body, title, port and minimized content slots are not.
  - New `GraphNodeDragHandle` component. It declares an extra surface inside consumer content, such as a grip in a body.
  - New exports from `/react` and the root: `GraphNodeDragHandle`, `getGraphNodeDragOwnership`, `isGraphNodeDragTarget`, `isGraphNodeContentTarget`, `graphNodeDragAttribute` and `graphNodeInteractiveSelector`, plus the `GraphNodeDragHandleProps` and `GraphNodeDragOwnership` types.
  - On editable canvases, drag surfaces set `touch-action: none` and `user-select: none`. Touch drags therefore reach the canvas, and dragging a node by its header no longer selects text across the page. A `pointercancel` ends the gesture like a release.
  - **Behavior change:** graph shortcuts (Delete, arrow navigation, Shift+Arrow nudging, Escape) now ignore keys pressed on consumer content inside a node, not only on editable fields. For example, Delete on a focused body button no longer deletes the node. Keys pressed on node chrome, such as the title button or a port, still work.

- Connection rejection diagnostics (#41, part of #32). When `isConnectionValid` refuses a connection, `GraphCanvas` now tells the user why. It doesn't add a second validator: the canvas shows exactly what the checker returned.
  - A polite, atomic status region (`data-slot="workflow-builder-connection-status"`, `role="status"`) shows and announces a sentence such as "Cannot connect B Out to A In: it would create a cycle." The region is always mounted and sticks to the canvas's top-left corner. A repeated rejection is reinserted, so assistive technology announces it again. The next connection attempt, Escape, or a successful connection clears it. The message element has `data-reason`, `data-operation` (`create`/`rewire`) and `data-input` (`pointer`/`keyboard`).
  - While a drag hovers a refusing port, the same sentence appears next to the pointer (`data-slot="workflow-builder-connection-hint"`, `aria-hidden`). Off a port, the preview goes back to neutral and no longer keeps the last port's verdict.
  - Pointer drops and keyboard (Enter/click) attempts produce the same rejection. **Behavior change:** a refused keyboard attempt now keeps the source port pending, so the inputs stay enabled, focus stays on the refusing input, and the user can choose another target or press Escape. Before, the pending connection was dropped and focus was lost.
  - New `GraphCanvas` props: `onConnectionReject(rejection)`, `getConnectionRejectionMessage(rejection)` for localized or domain wording, and `showConnectionRejectionStatus` (default `true`; pass `false` when the host announces rejections in its own live region). `GraphWorkbench` forwards `onConnectionReject` and `getConnectionRejectionMessage`.
  - `GraphEditorConnectionValidity` takes an optional `message`. A host `arePortsCompatible` or `isConnectionValid` can return domain details, such as "Expected an image, received a number". The editor shows them verbatim and doesn't interpret them.
  - New exports: from `/core` and the root, `describeGraphEditorConnectionRejection`, `graphEditorConnectionRejectionReasonText` and `graphEditorConnectionRejectionFallbackText`. From `/react` and the root, `describeGraphCanvasConnectionRejection` and the `GraphCanvasConnectionRejection` and `GraphCanvasConnectionAttemptInput` types.
  - Browser coverage checks that port buttons' accessible names contain their visible text (axe `label-content-name-mismatch`, #59).

- Pinned, group-aware, partial layout (#40, part of #32). `layoutGraphEditorDocument` still uses Dagre, and Dagre types stay internal. Without pins, groups or a selection, positions are unchanged; differential tests compare them with the previous implementation.
  - `pinnedNodeIds` keeps nodes at their exact position. Pinned nodes still take part in ranking, and the first pinned node in document order anchors the arrangement.
  - `nodeIds` arranges only a selection. Nodes outside it never move. By default (`avoidOverlaps: true`), arranged nodes move along the cross axis to keep `nodeSeparation` clearance from pinned nodes, nodes outside the selection, and groups whose members all stay fixed.
  - `groups: "cluster"` (the default) keeps each group's members together as a Dagre cluster. Groups stay flat entities. `groups: "ignore"` lays nodes out as if there were no groups. **Behavior change:** documents with groups now lay out with clustered members.
  - Output is deterministic, and ties are broken by document order. The result adds `diagnostics: GraphEditorLayoutDiagnostic[]` with these codes: `cycle`, `unknown-node`, `overlap-resolved`, `fixed-overlap`, `group-partially-arranged`, and `group-overlap`. New types: `GraphEditorLayoutGroupMode`, `GraphEditorLayoutDiagnostic`, and `GraphEditorLayoutDiagnosticCode`. Serialized `graph.layout` operations accept and validate `pinnedNodeIds`, `groups`, and `avoidOverlaps`.
  - `GraphWorkbench`: when two or more nodes, or a group, are selected, the layout command reads "Arrange selection". It arranges only those nodes as one undoable step and keeps the selection. A custom `layoutDocument` receives the selection as `options.nodeIds`. The new `layoutOptions` prop passes options such as `pinnedNodeIds` to the built-in layout.
  - `detectGraphEditorCycles` now walks the graph iteratively. It no longer overflows the call stack on long chains, such as 10k nodes, and its results are unchanged.
  - New benchmarks cover pinned and grouped layouts, a 1k-node grouped layout, and 50 nodes arranged among 10k fixed nodes. The workbench adds a "Pinned group layout" example.

- Work counters and performance ratchets (#38, part of #1). The new `GraphCanvas` `workCounters` prop takes an object from `createGraphCanvasWorkCounters()`. The canvas increments it with deterministic counts: render plans and candidates, generated edge geometry, spatial-index builds, updates, and reuses, snap, navigation, and marquee candidate visits, DOM port measurements, and whole-document passes. New exports from the root and `/react`: `createGraphCanvasWorkCounters`, `resetGraphCanvasWorkCounters`, `diffGraphCanvasWorkCounters`, `graphCanvasWorkCounterNames`, and the `GraphCanvasWorkCounters` and `GraphCanvasWorkCounter` types. `planGraphCanvasNodeRender` and `planGraphCanvasEdgeRender` take optional `nodeIds`/`edgeIds` lookups, so they resolve pinned ids without a pass over the document. `GraphCanvas` passes them, and it no longer computes group bounds when there are no groups. Versioned work baselines for 500/1,000, 2,000/5,000, and 5,000/15,000 node/edge fixtures and browser ceilings are blocking checks; wall-clock timing stays informational. See `docs/spatial-editing.md`.

- Edge culling (#36, part of #1): while node culling is active, `GraphCanvas` renders only edges whose curve bounds intersect the culling bounds, plus selected, hovered, and rewired edges. Cross-viewport edges render their full path, so selection and rewire keep working. New exports from the root and `/react`: `planGraphCanvasEdgeRender`, `getGraphCanvasEdgeCurveBounds`, `graphCanvasEdgeCurveMargin`, and the `GraphCanvasEdgeRenderPlan`, `GraphCanvasEdgeRenderPlanInput`, and `GraphCanvasEdgeRenderPlanStats` types. The surface adds `data-edges-rendered` and `data-edges-considered`.

- Index-backed interactions (#37, part of #1): `GraphCanvas` drag snapping, marquee selection, and arrow-key navigation query the retained spatial index instead of scanning every node. Results are unchanged. New headless `/core` helpers: `queryGraphEditorNodesNearBounds`, `getGraphEditorSelectionFromSpatialIndex`, `findGraphEditorNodeInDirection` (with the `GraphEditorSpatialDirection` type), and `GraphEditorSpatialIndex.getIndexedBounds()`. `getGraphEditorSelectionFromBounds` and `normalizeGraphEditorSelection` no longer renormalize once per selected item, so large marquee selections stay linear.

- Category chip control (part of #49): `GraphCanvas` `showNodeCategory={false}` (`GraphNode` `showCategory`) keeps the category/kind chip off node headers. An explicit `eyebrow` still shows. The chip now has `data-slot="graph-node-category"`.
- Node width and inline minimized layout (part of #44). Layout options `nodeWidth(node)` and `minimizedLayout: "inline"` feed every geometry consumer: size, port offsets, edges, bounds and the minimap. `GraphCanvas` takes them as `getNodeWidth` and `minimizedNodeLayout`, `GraphNode` as `nodeWidth` and `minimizedLayout`. An inline minimized node is one 36px header line with its port dots on the left and right edges (`data-minimized-layout="inline"`). Consumers no longer need CSS overrides for this.
- Quieter idle nodes (part of #49): `GraphNode` draws its status dot (`data-slot="graph-node-status-dot"`, `data-tone`) only for a non-neutral tone or a running/success/warning/error status. Idle or missing status shows no indicator.
- Node action menu and title slot (part of #49): `GraphCanvas` `getNodeMenuItems` / `nodeMenuLabel` fill each node's built-in action menu, and `renderNodeTitle` (`GraphNode` `titleContent`) replaces the header title with consumer content such as an inline rename field (`data-slot="graph-node-title"`), which never starts a drag.
- Port content slot (#47): `GraphCanvas` `renderPortContent` and `GraphNode` `renderPortContent` render compact content on a port card (`data-slot="graph-node-port-content"`) without changing port geometry or nesting controls inside the port button.
- Minimized node content (#48): `GraphCanvas` `renderMinimizedNodeContent` and `GraphNode` `minimizedContent` render compact domain controls inline in a minimized node's header (`data-slot="graph-node-minimized-content"`). They never start a node drag, and the minimized geometry is unchanged.
- Node composition seam (#45): `GraphCanvas` `renderNodeBody` / `getNodeBodyHeight`, `GraphNode`
  `body` / `nodeBodyHeight`, and the exported `GraphNodeBody` slot. They let consumers put
  interactive domain content inside nodes without portals or DOM patching.
  - Body heights enter the deterministic geometry model through
    `GraphNodeLayoutOptions.nodeBodyHeight`, also exposed as `getGraphEditorNodeBodyHeight` on
    `/layout`.
  - `alignGraphEditorNodes` and `distributeGraphEditorNodes` take an optional `layoutOptions`
    argument.
- Headless graph document modules for `/serialization`, `/persistence`, `/patches`, `/plugins`,
  `/interaction`, and `/operation-log`.
- Adapter-level graph persistence helpers, including local storage and in-memory storage adapters.
- Deterministic graph operation-log serialization/replay helpers and replace-document operations.
- Public graph-editor APIs now build on the published `@moenarch/editor-core@0.3.0`
  foundation for serialization, runtime, operations, selection, indexes, patches, plugins,
  persistence, interaction, hotkeys, entities, JSON helpers, browser utilities, and viewport state.

## Fixed

- Pressing an edge's hit path or rewire handle no longer also starts a surface pan or marquee. SVG targets were not recognized as interactive, so dragging a rewire handle with a mouse panned the canvas and detached the edge.

## Hardened

- Published `editor-core` subpath consumption is checked locally and in CI before release.
- Package smoke coverage now verifies every public graph-editor export subpath.
- Workbench tests now lock document IO commands to graph-editor's public import/export ids while
  using editor-core helpers internally.
- Edge-case tests cover malformed serialized input, persistence failures, patch strictness,
  plugin diagnostics, interaction commits, and operation-log replay/rejection behavior.

## Compatibility

- The package continues to avoid persistence backends/UI, sharing UI, collaboration transport,
  sync, presence, and a document-library shell. Persistence support is adapter-level and headless.
- `@moenarch/editor-core` remains a normal dependency at `^0.3.0`; React and React DOM remain
  peer dependencies.
