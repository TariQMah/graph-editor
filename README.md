# @moritzbrantner/graph-editor

Generic graph document utilities and React primitives for node graph editors.

## Hosted playground

The [Graph Editor playground](https://moritzbrantner.github.io/graph-editor/)
offers an interactive workflow-graph workbench and diagram builders. Its existing
test fixtures can also be explored directly: `?fixture=large-graph` exercises a
5,000-node graph (add `&virtualization=off` for comparison),
`?fixture=canvas-connection-validation` exercises connection validation, and
`?fixture=composed-node-body` exercises custom controls in graph nodes.
`?fixture=react-flow-comparison` renders one small graph in `GraphCanvas` and in a pinned,
development-only React Flow reference side by side; see
[docs/react-flow-comparison.md](docs/react-flow-comparison.md) for the gesture journey, the
classified divergences and timings.

Validation builds and checks the playground artifact (`bun run verify:pages`) on
every pull request and `main` push. After `main` validation succeeds, the shared
GitHub Pages workflow deploys that same artifact without rebuilding it. The generic graph
canvas retains authority over selection, dragging, panning and connections.
For related hosted editors, see [Workflow Editor](https://moritzbrantner.github.io/workflow-editor/)
and [Timeline Editor](https://moritzbrantner.github.io/timeline-editor/).

Locally, run `bun run dev:examples`. The deployment build is `bun run build:pages`, and
`bun run verify:pages` also checks that the built page loads only assets in the artifact.

Built on `@moenarch/editor-core` for shared document serialization, history, hotkeys,
viewport math, indexing, and entity selection primitives. Graph adapters and graph semantics
remain owned by this package.

## Graph vocabulary

**Graph Document**:
A Graph Editor specialization of an Editor Core Document: portable persisted graph content containing nodes, edges, optional groups, and optional persisted viewport state.
_Avoid_: Runtime state, canvas state, core document schema

**Node**:
An addressable graph entity with a stable identity, label, position, and optional ports.
_Avoid_: Vertex, block

**Port**:
A named input or output endpoint on a node that an edge may attach to. Ports may carry kind or type constraints.
_Avoid_: Socket, handle

**Edge**:
A persistent directed graph entity from a source node port to a target node port.
_Avoid_: Link, wire, connection

**Connection**:
A proposed or transient endpoint pair used while validating, creating, or rewiring an edge.
_Avoid_: Edge, link

**Group**:
A lightweight visual and organizational graph entity that contains nodes in a graph document. A group is flat and does not contain its own graph document.
_Avoid_: Folder, nested graph

**Graph Selection**:
A graph-specific selection projection containing selected nodes, edges, and optional groups.
_Avoid_: Highlight, focus, core selection model

**Primary Graph Selection**:
The selected graph entity treated as the anchor for inspection or follow-up actions when multiple graph entities are selected.
_Avoid_: Active item, focused item

**Viewport**:
Optional persisted view state for the visible graph coordinate space, including pan position and zoom.
_Avoid_: Camera, runtime state, screen state

## Install

Install the current source by pinning a Git revision, as the editor-family consumers do:

```sh
bun add "@moritzbrantner/graph-editor@git+https://github.com/moritzbrantner/graph-editor.git#<commit>"
```

The npm registry still serves `0.2.0`, the last published release. It predates everything listed
under "Unreleased" in [RELEASE_NOTES.md](RELEASE_NOTES.md), and this README describes the
current source.

The editor-core dependency is pinned to Git source and builds through its trusted `prepare`
script. Bun 1.4.4 also requires the consuming application's `dependencies` to declare
`@moenarch/editor-core` at the same Git revision recorded in this package's `package.json`;
include it in the application's `trustedDependencies`. When installing graph-editor itself
from Git, also trust `@moritzbrantner/graph-editor`.

## Local Development

```sh
bun install --frozen-lockfile
bun run verify
bun run dev:examples
```

Use `bun run verify:full` before larger releases. It runs the fast checks, coverage, the checked
Pages build, and the Playwright e2e suite.

`bun run verify` also runs two governance checks. `check:conventions` checks that the installed
coding-agent-conventions snapshot (`conventions.json`, `conventions.lock.json`, `.conventions/`)
is intact. `check:package` checks that package and release metadata, the export map, the build
entries and the export smoke test agree. Repository-local convention exceptions live in
[AGENTS.md](AGENTS.md).

## Main APIs

- `GraphCanvas` and `GraphNode` for controlled React graph editing primitives.
- `GraphWorkbench` for a compact generic graph editor shell with multi-select, groups, panning,
  wheel zoom, clipboard, import/export, and inspectable node/edge/group properties.
- `normalizeGraphEditorDocument(...)`, `validateGraphEditorDocument(...)`, and mutation helpers.
- `createGraphEditorAddNodeOperation(...)` and other semantic graph operation factories.
- `createGraphEditorRuntime(...)` and `applyGraphEditorOperation(...)` for headless editing,
  undo/redo, normalized selection, diagnostics, and dirty state.
- `createGraphEditorCommands(...)` and shortcut helpers for generic graph editor command menus.
- `serializeGraphEditorDocument(...)`, patch helpers, plugin registries, interaction sessions, and
  deterministic operation-log helpers for headless integrations.
- `copyGraphEditorSelection(...)`, `pasteGraphEditorClipboardPayload(...)`, and selection helpers.
- `layoutGraphEditorDocument(...)` for deterministic Dagre-powered layout.
- `getGraphEditorNodeSize(...)` for headless deterministic node measurement.

## Layers

- `@moritzbrantner/graph-editor/core`: document types, validation, normalization, mutation
  helpers, graph adapters, indexes, and selection conversion.
- `@moritzbrantner/graph-editor/operations`: semantic graph edits that can be used without React.
- `@moritzbrantner/graph-editor/runtime`: operation runtime integration with undo/redo,
  normalized selection, validation diagnostics, and saved/dirty tracking.
- `@moritzbrantner/graph-editor/commands`: command definitions, shortcut matching, and command
  resolution helpers.
- `@moritzbrantner/graph-editor/serialization`: graph document envelopes, JSON parsing, and
  migration-aware reads.
- `@moritzbrantner/graph-editor/persistence`: adapter-level runtime load/save helpers plus browser
  local storage and memory storage adapters.
- `@moritzbrantner/graph-editor/patches`: graph document diff/apply/invert helpers.
- `@moritzbrantner/graph-editor/plugins`: plugin registry, validator, preflight, and command
  composition helpers.
- `@moritzbrantner/graph-editor/interaction`: headless preview/cancel/commit interaction sessions.
- `@moritzbrantner/graph-editor/operation-log`: deterministic serialized operation-log helpers.
- `@moritzbrantner/graph-editor/react`: React canvas, node, inspector, palette, and workbench UI.

```ts
import {
  applyGraphEditorOperation,
  createGraphEditorAddNodeOperation,
  createGraphEditorRuntime,
} from "@moritzbrantner/graph-editor";

const runtime = createGraphEditorRuntime({
  initialDocument: { nodes: [], edges: [] },
});

const next = applyGraphEditorOperation(
  runtime,
  createGraphEditorAddNodeOperation({
    node: { id: "node-1", label: "Node 1", x: 0, y: 0 },
  }),
);
```

## Quickstarts

### Core

```ts
import {
  normalizeGraphEditorDocument,
  validateGraphEditorDocument,
} from "@moritzbrantner/graph-editor/core";

const document = normalizeGraphEditorDocument({
  nodes: [{ id: "source", label: "Source", x: 0, y: 0 }],
  edges: [],
});

const diagnostics = validateGraphEditorDocument(document);
```

### Operations

```ts
import { createGraphEditorAddNodeOperation } from "@moritzbrantner/graph-editor/operations";

const operation = createGraphEditorAddNodeOperation({
  node: { id: "node-1", label: "Node 1", x: 0, y: 0 },
});
```

### Runtime

```ts
import { createGraphEditorAddNodeOperation } from "@moritzbrantner/graph-editor/operations";
import {
  applyGraphEditorOperation,
  createGraphEditorRuntime,
} from "@moritzbrantner/graph-editor/runtime";

let runtime = createGraphEditorRuntime({ initialDocument: { nodes: [], edges: [] } });
runtime = applyGraphEditorOperation(
  runtime,
  createGraphEditorAddNodeOperation({
    node: { id: "node-1", label: "Node 1", x: 0, y: 0 },
  }),
);
```

### Commands

```ts
import { createGraphEditorCommands } from "@moritzbrantner/graph-editor/commands";

const commands = createGraphEditorCommands({
  context: {
    document: { nodes: [], edges: [] },
    selection: { nodeIds: [], edgeIds: [] },
    readOnly: false,
  },
  actions: {
    undo() {},
    redo() {},
    copy() {},
    paste() {},
    duplicate() {},
    delete() {},
    "select-all"() {},
    "fit-view"() {},
    "auto-layout"() {},
    "export-json"() {},
    "import-json"() {},
    "group-selection"() {},
    "ungroup-selection"() {},
  },
});
```

### Layout

```ts
import {
  getGraphEditorNodeSize,
  layoutGraphEditorDocument,
} from "@moritzbrantner/graph-editor/layout";

const result = layoutGraphEditorDocument(document, { direction: "right" });
const size = getGraphEditorNodeSize(result.document.nodes[0]);

// Arrange only a selection; pinned nodes and every node outside `nodeIds` keep their position.
const arranged = layoutGraphEditorDocument(document, {
  nodeIds: ["validate", "enrich", "route"],
  pinnedNodeIds: ["validate"],
});
arranged.diagnostics; // cycles, unknown ids, displaced nodes, unseparable pinned overlaps, …
```

Layout is deterministic, and ties are broken by document order. Group members stay together
(`groups: "cluster"`, the default), and other arranged nodes keep clear of groups whose members
all stay fixed. Arranged nodes move along the cross axis to keep clear of fixed nodes. Set
`avoidOverlaps: false` to turn this off. `GraphWorkbench` arranges only the selection when two or
more nodes, or a group, are selected. Its `layoutOptions` prop passes options such as
`pinnedNodeIds` to the built-in layout.

Expanded nodes render one compact row per port: `graphEditorNodePortRowHeight` (30px) tall,
`graphEditorNodePortRowGap` (2px) apart. `getGraphEditorNodeSize` and
`getGraphEditorNodePortCenterOffset` use the same values as the rendered rows, so edges, snapping
and bounds match the anchors drawn on the node edge.

Every node has one of three presentations (`getGraphEditorNodePresentation`), and
`getGraphEditorNodeGeometry(node, options)` returns its complete deterministic geometry: size,
header and body heights, and an anchor (`x`, `y` from the node's top-left) for every port.
Rendering, edges, snapping, hit testing, selection bounds and the minimap all read it.

- `default`: header, optional composed body and one row per port.
- `compact` (`variant: "compact"`): an intrinsically small node, one fixed 240×48 line with its
  label and a one-line port summary. It has no description, body, category chip, menu or
  minimize control. Every port is an edge anchor, and each side spreads its anchors evenly over
  the line. `minimized` has no effect on a compact node.
- `minimized` (`minimized: true`): a temporary collapsed form of a normal node, one stable
  230×36 line (`nodeWidth` can widen it) with the label, optional minimized content and the
  controls. Its ports are edge anchors laid out exactly like a compact node's, so every
  connection keeps its endpoint, and restoring returns the identical `default` geometry.

### Serialization

```ts
import {
  parseGraphEditorDocumentJson,
  readSerializedGraphEditorDocument,
  serializeGraphEditorDocument,
} from "@moritzbrantner/graph-editor/serialization";

const serialized = serializeGraphEditorDocument(document, {
  exportedAt: false,
  metadata: { source: "importer" },
});

const fromEnvelope = readSerializedGraphEditorDocument(serialized);
const fromJson = parseGraphEditorDocumentJson(JSON.stringify(serialized));
```

### Persistence

```ts
import {
  createGraphEditorLocalStorage,
  loadGraphEditorRuntimePersistence,
  saveGraphEditorRuntimePersistence,
} from "@moritzbrantner/graph-editor/persistence";
import { createGraphEditorRuntime } from "@moritzbrantner/graph-editor/runtime";

const storage = createGraphEditorLocalStorage({ key: "graph-editor:document" });

let runtime = createGraphEditorRuntime({ initialDocument: { nodes: [], edges: [] } });
runtime = (await loadGraphEditorRuntimePersistence(runtime, storage)).runtime;
runtime = (await saveGraphEditorRuntimePersistence(runtime, storage, { force: true })).runtime;
```

`loadGraphEditorRuntimePersistence` clears operation history after replacing the committed document
snapshot. `createGraphEditorMemoryStorage(document)` is available for tests and examples without a
browser storage dependency.

### Patches

```ts
import {
  applyGraphEditorDocumentPatch,
  diffGraphEditorDocuments,
} from "@moritzbrantner/graph-editor/patches";

const patch = diffGraphEditorDocuments(beforeDocument, afterDocument);
const nextDocument = applyGraphEditorDocumentPatch(beforeDocument, patch);
```

### Plugins

```ts
import { applyGraphEditorOperation, createGraphEditorRuntime } from "@moritzbrantner/graph-editor";
import { createGraphEditorAddNodeOperation } from "@moritzbrantner/graph-editor/operations";
import { createGraphEditorPluginRegistry } from "@moritzbrantner/graph-editor/plugins";

const qualityPlugin = {
  id: "quality",
  validators: [
    (document) =>
      document.nodes.some((node) => node.label === "Blocked")
        ? [{ path: "$.nodes", message: "Blocked label" }]
        : [],
  ],
  commands: [{ id: "quality.inspect", label: "Inspect" }],
};

createGraphEditorPluginRegistry([qualityPlugin]);

let runtime = createGraphEditorRuntime({
  initialDocument: { nodes: [], edges: [] },
  plugins: [qualityPlugin],
});
runtime = applyGraphEditorOperation(
  runtime,
  createGraphEditorAddNodeOperation({
    node: { id: "node-1", label: "Node 1", x: 0, y: 0 },
  }),
);
```

### Operation Logs

```ts
import { applyGraphEditorOperation, createGraphEditorRuntime } from "@moritzbrantner/graph-editor";
import {
  graphEditorOperationFromSerializedOperation,
  readGraphEditorOperationLog,
  serializeGraphEditorOperation,
  serializeGraphEditorOperationLog,
} from "@moritzbrantner/graph-editor/operation-log";

const addNode = serializeGraphEditorOperation("graph.add-node", {
  type: "graph.add-node",
  node: { id: "node-1", label: "Node 1", x: 0, y: 0 },
});
const log = serializeGraphEditorOperationLog([addNode], { exportedAt: false });

const runtime = readGraphEditorOperationLog(log).reduce(
  (currentRuntime, operation) =>
    applyGraphEditorOperation(
      currentRuntime,
      graphEditorOperationFromSerializedOperation(operation),
    ),
  createGraphEditorRuntime({ initialDocument: { nodes: [], edges: [] } }),
);
```

Operation logs intentionally reject `graph.paste` and `graph.duplicate-selection` payloads unless a
consumer materializes their generated ids into deterministic patches or replacement documents.

### React

```tsx
import { GraphWorkbench } from "@moritzbrantner/graph-editor/react";

export function Editor() {
  return (
    <GraphWorkbench
      document={{ nodes: [], edges: [] }}
      nodeTemplates={[{ id: "task", label: "Task", inputs: [], outputs: [] }]}
      onDocumentChange={(nextDocument) => console.log(nextDocument)}
    />
  );
}
```

`GraphCanvas` supports controlled multi-selection through `selectedNodeIds`, `selectedEdgeIds`,
`selectedGroupIds`, and `onSelectionStateChange`. Use modifier-clicks to extend/toggle selection
and modifier-drag on the canvas to marquee-select nodes, edges, and groups. Empty-canvas drag pans
the viewport, and modifier wheel zooms around the pointer.

Connection lifecycle callbacks are split by intent:

```tsx
<GraphCanvas
  nodes={nodes}
  edges={edges}
  groups={groups}
  onConnectionCreate={(connection) => {
    // add one edge
    return true;
  }}
  onConnectionRewire={(edge, connection) => {
    // update edge in place; preserve edge.id
    return true;
  }}
  onConnectionDelete={(edge, reason) => {
    // remove one edge
  }}
/>
```

`isConnectionValid` is the only connection authority. When it refuses a pointer drop or a
keyboard attempt, the canvas shows the reason in a polite status region
(`data-slot="workflow-builder-connection-status"`), previews it next to the pointer while a drag
hovers the refusing port, and calls `onConnectionReject`. Each built-in reason (`cycle`,
`duplicate`, `input-occupied`, `kind-mismatch`, `missing-node`, `missing-port`,
`self-connection`, `type-mismatch`) has its own sentence. A checker can return a `message` with
domain details, which the canvas shows verbatim:

```tsx
<GraphCanvas
  nodes={nodes}
  edges={edges}
  isConnectionValid={(input) => {
    const validity = getGraphCanvasConnectionValidity(input);
    return validity.reason === "type-mismatch"
      ? { ...validity, message: "Expected an image, received a number" }
      : validity;
  }}
  onConnectionReject={(rejection) => console.log(rejection.input, rejection.message)}
/>
```

#### Composing node content

Domain editors put their own controls inside nodes through `renderNodeBody`. They don't need
portals, DOM queries or CSS overrides. GraphCanvas keeps owning selection, dragging, connections
and geometry:

```tsx
<GraphCanvas
  nodes={nodes}
  edges={edges}
  getNodeBodyHeight={(node) => (node.kind === "threshold" ? 48 : 0)}
  renderNodeBody={({ node, readOnly, height }) => (
    <ThresholdField nodeId={node.id} disabled={readOnly} />
  )}
/>
```

- The body sits between the header and the ports of expanded nodes. Minimized and compact nodes
  have none.
- `getNodeBodyHeight` feeds the one geometry model (`GraphNodeLayoutOptions.nodeBodyHeight`), so
  port anchors, edges, snapping, bounds and `alignGraphEditorNodes` / `distributeGraphEditorNodes`
  (via their `layoutOptions` argument) stay consistent.
- Pointer interaction inside the body never starts a node drag (see "Node drag ownership" below).
  Graph shortcuts such as Delete and Shift+Arrow ignore keys pressed on body content.
- `renderMinimizedNodeContent` shows compact content, such as one value field, inline in a
  minimized node's header. It fits the fixed minimized geometry and also never starts a drag.
  `GraphNode` takes it as `minimizedContent`.
- `renderPortContent({ node, port, direction })` puts compact content, such as an inline port
  name editor, on an expanded node's port row. It covers the row's label and type but not the
  anchor at the outer edge, so the socket stays a connection target. The port row keeps its fixed
  height (`graphEditorNodePortRowHeight`), the port button keeps its role and label, and the
  content never starts a drag.
- `getNodeMenuItems(node)` fills the node's action menu (the "⋯" trigger), so a consumer does
  not need its own action overlay. `nodeMenuLabel` names the menu.
- `renderNodeTitle({ node, selected, readOnly })` replaces the header's select button and label,
  for example with an inline rename field. Return `undefined` to keep the default title. The
  title area never starts a drag. `GraphNode` takes it as `titleContent`.
- `GraphNode` accepts the same content as `body` + `nodeBodyHeight`. `GraphNodeBody` is the
  exported slot component, alongside `GraphNodeMenu`, `GraphNodeMinimizeButton`,
  `GraphNodePortColumn` and `GraphNodeMinimizedPorts`.

#### Node chrome, focus and connection targets

- A node's face keeps only what changes the next action: its label, category chip, and a status
  dot for a non-idle status. Secondary actions live in one action surface
  (`GraphNodeActions`, `data-slot="graph-node-actions"`): `renderNodeActions(context)` content
  (`GraphNode` `actions`), the minimize control and the menu. The surface shows while the node is
  hovered, keyboard-focused or selected, or its menu is open, and always on touch screens. It
  stays in the tab order otherwise, so Tab from the title reaches every action and reveals it. A
  node without menu items renders no menu trigger.
- Selection is the node's dark border and halo (`data-selected`). Keyboard focus anywhere in the
  node is a separate, offset sky outline, so either state is visible without the other.
- During a connection gesture (a pointer drag, an output activated by keyboard, or an edge
  rewire), `GraphCanvas` classifies every candidate port with `isConnectionValid`, the same
  checker a drop uses. Ports and node shells carry `data-connection-target`: `origin` for the fixed
  end, `compatible` (emphasized dot and row) and `incompatible` (dimmed dot). An incompatible
  port stays a target: its tooltip and accessible description carry the exact rejection sentence,
  and activating or hovering it reports the same rejection. `getGraphCanvasConnectionTargets`
  computes the states headlessly, `GraphNode` renders them from `connectionTargets`, and
  `renderPortContent` receives the port's `connectionTarget`.

#### Node drag ownership

Only declared drag surfaces move a node, so consumers compose ordinary controls without stopping
pointer or mouse events:

- The node shell, header (including the default title button) and port area are drag surfaces.
  They accept mouse, pen and touch drags, and never start text selection.
- Consumer slots (body, title, port content, minimized content) are not. Pressing, typing,
  toggling, choosing or selecting text there selects the node and focuses the control, but never
  moves it.
- Interactive elements never start a drag, even inside a surface: native form controls, buttons,
  links, labels, editable content and ARIA widget roles.
- `GraphNodeDragHandle` declares an extra surface inside consumer content, such as a grip in a
  body:

```tsx
renderNodeBody={({ node }) => (
  <div className="flex items-center gap-2">
    <ThresholdField nodeId={node.id} />
    <GraphNodeDragHandle aria-label={`Move ${node.label}`}>⠿</GraphNodeDragHandle>
  </div>
)}
```

The contract is the `data-graph-node-drag` attribute (`graphNodeDragAttribute`): the nearest
`"handle"` or `"none"` marker wins, and interactive elements count as `"none"` unless they carry
`"handle"` themselves. `getGraphNodeDragOwnership(target)` and `isGraphNodeDragTarget(target)`
resolve a pointer target the same way the canvas does.

`GraphWorkbench` exposes the same selection state through its controller and default UI. Consumers
can add host-specific commands with the `commands` prop and can customize group inspection with
`inspectorSchema.getGroupSections` and `inspectorSchema.applyGroupValues`.

### Controlled Workbench

```tsx
import {
  GraphWorkbench,
  createGraphEditorRuntime,
  type GraphEditorRuntimeState,
} from "@moritzbrantner/graph-editor";
import * as React from "react";

export function ControlledEditor() {
  const [runtime, setRuntime] = React.useState<GraphEditorRuntimeState>(() =>
    createGraphEditorRuntime({ initialDocument: { nodes: [], edges: [] } }),
  );

  return <GraphWorkbench runtime={runtime} onRuntimeChange={setRuntime} />;
}
```

### Advanced Workbench Integration

`GraphWorkbench` can stay generic while host applications provide domain behavior at the edges.
Use `createEdge` when a connection only needs custom edge data:

```tsx
<GraphWorkbench
  document={document}
  createEdge={(connection) => ({
    id: `${connection.sourceNodeId}-${connection.targetNodeId}`,
    ...connection,
    data: { label: "domain edge" },
  })}
/>
```

Use `connectDocument` when the host owns the full connection transaction, including validation
side effects, edge replacement, or related document updates:

```tsx
<GraphWorkbench
  document={document}
  connectDocument={(currentDocument, connection, validity) => {
    if (!validity.valid) {
      return { document: currentDocument, connected: false };
    }

    return {
      document: connectGraphEditorNodes(currentDocument, connection),
      connected: true,
    };
  }}
/>
```

Import/export and clipboard formats can also be host-owned:

```tsx
<GraphWorkbench
  document={document}
  onImportDocument={async (file) => loadGraphFromFile(file)}
  onExportDocument={(currentDocument) => saveGraph(currentDocument)}
  copySelection={(currentDocument, selection) => toDomainClipboard(currentDocument, selection)}
  pasteClipboardPayload={(currentDocument, payload) =>
    pasteDomainClipboard(currentDocument, payload)
  }
/>
```

Customize inspector fields with `inspectorSchema`, and replace workbench regions with render
overrides when the default UI is too generic:

```tsx
<GraphWorkbench
  document={document}
  inspectorSchema={{
    getNodeSections: (node) => getDomainNodeSections(node),
    applyNodeValues: (node, values) => applyDomainNodeValues(node, values),
  }}
  renderToolbar={(controller) => <DomainToolbar controller={controller} />}
  renderPalette={(controller) => <DomainPalette controller={controller} />}
  renderInspector={(controller) => <DomainInspector controller={controller} />}
  renderContextPad={(controller) => <DomainContextPad controller={controller} />}
  renderCanvasOverlay={(controller, { containerRef }) => (
    <DomainOverlay controller={controller} containerRef={containerRef} />
  )}
/>
```

Built-in import, copy, paste, and command failures are exposed through
`controller.status.actionError` and `onActionError`. The default toolbar renders a dismissible
`role="alert"` message.

```tsx
<GraphWorkbench
  document={document}
  onActionError={(error) => {
    console.warn(error.code, error.detail ?? error.message);
  }}
/>
```

Keyboard editing is available in the canvas by default. Arrow keys move selection between visible
nodes. `Shift+Arrow` nudges selected nodes by 10 graph units, and `Alt+Shift+Arrow` nudges by 1
graph unit. Keyboard movement is disabled in `readOnly` mode.

## Document Invariants

- Node IDs, edge IDs, and group IDs must be non-empty strings and unique within their collection.
- Edges must reference existing source and target nodes.
- If a source node declares `outputs`, the edge `sourcePortId` must exist in those outputs.
- If a target node declares `inputs`, the edge `targetPortId` must exist in those inputs.
- Nodes without declared port arrays remain valid for loose graph models.
- Self edges and cycles are invalid by default; use `allowSelfEdges` or `allowCycles` when the
  host graph model intentionally permits them.
- Groups may only contain existing node IDs, and each node may appear at most once in a group.
- `normalizeGraphEditorDocument(document, { mode: "repair" })` drops recoverably invalid edges and
  groups while preserving valid nodes.
- Clipboard payloads use `@moritzbrantner/graph-editor/clipboard` with version `1`; consumers should
  treat other formats or versions as unsupported.

This package intentionally does not include workflow templates, typed workflow semantics,
persistence backends or persistence UI, sharing UI, collaboration transport, sync, presence, or a
document-library editor shell. It does provide headless adapter-level persistence helpers over
`editor-core`; consumers still own storage backends, sharing flows, and product-specific document
management.
