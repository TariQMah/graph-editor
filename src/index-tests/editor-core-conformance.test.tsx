import {
  checkEditorConformanceSuite,
  type EditorConformanceImportDiagnostic,
  type EditorConformanceSuite,
} from "@moenarch/editor-core/conformance";
import { EditorJsonParseError } from "@moenarch/editor-core/serialization";
import {
  normalizeGraphEditorDocument,
  type GraphEditorConnectionInput,
  type GraphEditorDocument,
  type GraphEditorNode,
  type GraphEditorSelectionState,
} from "@moritzbrantner/graph-editor/core";
import {
  beginGraphEditorMoveInteraction,
  cancelGraphEditorInteraction,
  commitGraphEditorInteraction,
  createGraphEditorInteractionSession,
  previewGraphEditorMoveInteraction,
} from "@moritzbrantner/graph-editor/interaction";
import {
  createGraphEditorAddEdgeOperation,
  createGraphEditorAddNodeOperation,
  createGraphEditorCreateGroupOperation,
  createGraphEditorDuplicateSelectionOperation,
  createGraphEditorMoveNodesOperation,
  createGraphEditorRemoveSelectionOperation,
  createGraphEditorReplaceDocumentOperation,
  createGraphEditorUpdateNodeOperation,
  type GraphEditorOperation,
} from "@moritzbrantner/graph-editor/operations";
import { createGraphEditorLocalStorage } from "@moritzbrantner/graph-editor/persistence";
import {
  GraphWorkbench,
  useGraphWorkbenchController,
  type GraphWorkbenchController,
} from "@moritzbrantner/graph-editor/react";
import {
  applyGraphEditorOperation,
  createGraphEditorRuntime,
  markGraphEditorRuntimeSaved,
  redoGraphEditorRuntime,
  setGraphEditorRuntimeSelection,
  undoGraphEditorRuntime,
  type GraphEditorRuntimeState,
} from "@moritzbrantner/graph-editor/runtime";
import {
  parseGraphEditorDocumentJson,
  serializeGraphEditorDocument,
} from "@moritzbrantner/graph-editor/serialization";
import { act, cleanup, fireEvent, render, renderHook, within } from "@testing-library/react";
/**
 * Editor-family conformance (#80, editor-core#3): runs `checkEditorConformanceSuite` from
 * `@moenarch/editor-core/conformance` against Graph Editor's public entry points
 * (`/core`, `/operations`, `/runtime`, `/serialization`, `/persistence`, `/interaction`, `/react`).
 *
 * Every capability the suite offers is either adapted below or listed in
 * `notApplicableCapabilities` with the reason it is not adapted. Graph semantics stay in this
 * repository; the adapter only maps graph operations onto the suite's generic mechanics.
 */
import * as React from "react";
import { afterEach, describe, expect, test } from "vitest";

type Document = GraphEditorDocument;
type Runtime = GraphEditorRuntimeState;

type Action =
  | { type: "add-node"; node: GraphEditorNode }
  | { type: "connect"; connection: GraphEditorConnectionInput }
  | { type: "select"; selection: GraphEditorSelectionState }
  /** The canvas `Shift+ArrowRight` nudge of the selected node. */
  | { type: "nudge-right"; nodeId: string }
  | { type: "rename"; nodeId: string; label: string }
  | { type: "group"; groupId: string; nodeIds: string[] }
  | { type: "duplicate"; selection: GraphEditorSelectionState }
  | { type: "delete-selection"; selection: GraphEditorSelectionState };

/** `move.right` (`Shift+ArrowRight`) nudges by this many canvas units. */
const nudgeDistance = 10;

function selectNodes(...nodeIds: string[]): GraphEditorSelectionState {
  return { nodeIds, edgeIds: [], primary: { type: "node", id: nodeIds.at(-1)! } };
}

function normalized(document: Document): Document {
  return normalizeGraphEditorDocument(document);
}

/**
 * The runtime, workbench, imports and storage only ever hold normalized documents, so the suite
 * starts from one. Opaque node data rides along through every action.
 */
function createDocument(): Document {
  return normalized({
    nodes: [
      {
        id: "source",
        label: "Source",
        x: 0,
        y: 0,
        outputs: [{ id: "out", label: "Out" }],
        data: { plugin: { opaque: [1, "two", null] } },
      },
      { id: "sink", label: "Sink", x: 320, y: 0, inputs: [{ id: "in", label: "In" }] },
      { id: "note", label: "Note", x: 0, y: 240 },
    ],
    edges: [],
  });
}

/** The runtime starts with a selection, so undo has a non-empty selection to restore. */
const initialSelection = selectNodes("note");

/** Every action targets the initial document, so each also runs on its own (read-only check). */
const actions: readonly Action[] = [
  {
    type: "add-node",
    node: {
      id: "transform",
      label: "Transform",
      x: 160,
      y: 120,
      inputs: [{ id: "in", label: "In" }],
      outputs: [{ id: "out", label: "Out" }],
    },
  },
  {
    type: "connect",
    connection: {
      sourceNodeId: "source",
      sourcePortId: "out",
      targetNodeId: "sink",
      targetPortId: "in",
    },
  },
  { type: "select", selection: selectNodes("sink") },
  { type: "nudge-right", nodeId: "source" },
  { type: "rename", nodeId: "sink", label: "Result" },
  { type: "group", groupId: "pipeline", nodeIds: ["source", "sink"] },
  { type: "duplicate", selection: selectNodes("note") },
  { type: "delete-selection", selection: selectNodes("note") },
];

/** The graph operation behind an action; selection changes are runtime state, not operations. */
function toOperation(document: Document, action: Action): GraphEditorOperation | null {
  switch (action.type) {
    case "add-node":
      return createGraphEditorAddNodeOperation({ node: action.node });
    case "connect":
      return createGraphEditorAddEdgeOperation({ connection: action.connection });
    case "select":
      return null;
    case "nudge-right": {
      const node = document.nodes.find((candidate) => candidate.id === action.nodeId)!;
      return createGraphEditorMoveNodesOperation({
        [node.id]: { x: node.x + nudgeDistance, y: node.y },
      });
    }
    case "rename":
      return createGraphEditorUpdateNodeOperation(action.nodeId, { label: action.label });
    case "group":
      return createGraphEditorCreateGroupOperation(action.nodeIds, { id: action.groupId });
    case "duplicate":
      return createGraphEditorDuplicateSelectionOperation(action.selection);
    case "delete-selection":
      return createGraphEditorRemoveSelectionOperation(action.selection);
  }
}

function apply(document: Document, action: Action): Document {
  return toOperation(document, action)?.apply(document) ?? document;
}

function createRuntime(document: Document): Runtime {
  return createGraphEditorRuntime({ initialDocument: document, initialSelection });
}

/**
 * Applies an action the way the workbench commits it: graph operations through the runtime
 * (which records the selection before and after each one), selection changes through
 * `setGraphEditorRuntimeSelection`, which is not a history entry.
 */
function applyToRuntime(runtime: Runtime, action: Action): Runtime {
  if (action.type === "select") {
    return setGraphEditorRuntimeSelection(runtime, action.selection);
  }
  return applyGraphEditorOperation(runtime, toOperation(runtime.document, action)!);
}

const customDataCases = [
  {
    name: "opaque node, port and group data and metadata",
    document: normalized({
      nodes: [
        {
          id: "plugin",
          label: "Plugin node",
          x: 0,
          y: 0,
          inputs: [
            {
              id: "in",
              label: "In",
              type: { kind: "custom", schema: { nested: [true, null] } },
              data: { unit: "px" },
              metadata: { "x-vendor": [1, 2] },
            },
          ],
          data: {
            unknownPlugin: { version: 3, settings: { nested: [{ deep: true }, null, "ü"] } },
            emptyObject: {},
            emptyArray: [],
            zero: 0,
            negative: -1.5,
          },
          metadata: { "x-vendor": { trace: ["a", "b"] } },
        },
      ],
      edges: [],
      groups: [{ id: "group", label: "Group", nodeIds: ["plugin"], data: { color: "teal" } }],
      viewport: { x: -40, y: 12.5, zoom: 1.25 },
    }),
  },
  {
    name: "opaque edge data and metadata",
    document: normalized({
      nodes: [
        { id: "a", label: "A", x: 0, y: 0, outputs: [{ id: "out", label: "Out" }] },
        { id: "b", label: "B", x: 200, y: 0, inputs: [{ id: "in", label: "In" }] },
      ],
      edges: [
        {
          id: "a-b",
          sourceNodeId: "a",
          sourcePortId: "out",
          targetNodeId: "b",
          targetPortId: "in",
          data: { routing: { waypoints: [{ x: 1, y: 2 }] }, label: null },
          metadata: { "x-vendor": true },
        },
      ],
    }),
  },
];

/** An in-memory `Storage`, so the browser storage adapter persists without a browser. */
function createMemoryWebStorage(initial: Record<string, string> = {}): Storage {
  const backing = new Map(Object.entries(initial));
  return {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => {
      backing.set(key, value);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
    clear: () => backing.clear(),
    key: (index) => [...backing.keys()][index] ?? null,
    get length() {
      return backing.size;
    },
  };
}

const storageKey = "graph-editor-conformance";

/** What `createGraphEditorLocalStorage` writes: the raw stored string. */
function persist(document: Document): string {
  const webStorage = createMemoryWebStorage();
  void createGraphEditorLocalStorage({ key: storageKey, storage: webStorage }).save(document);
  return webStorage.getItem(storageKey)!;
}

function restore(raw: string): Document {
  const storage = createGraphEditorLocalStorage({
    key: storageKey,
    storage: createMemoryWebStorage({ [storageKey]: raw }),
  });
  const loaded = storage.load();
  if (!loaded || loaded instanceof Promise) {
    throw new Error("The local storage adapter did not load synchronously.");
  }
  return loaded;
}

/** The serialization import boundary: a rejected input leaves the open document untouched. */
function attemptImport(document: Document, text: string) {
  try {
    return { document: parseGraphEditorDocumentJson(text), diagnostics: [] };
  } catch (error) {
    const diagnostics: EditorConformanceImportDiagnostic[] =
      error instanceof EditorJsonParseError
        ? error.issues.map(({ message, path }) => ({ message, path }))
        : [{ message: error instanceof Error ? error.message : String(error) }];
    return { document, diagnostics };
  }
}

function envelopeText(document: unknown, overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "@moritzbrantner/graph-editor/document",
    schemaVersion: 1,
    document,
    ...overrides,
  });
}

const transformTemplate = {
  id: "transform",
  label: "Transform",
  inputs: [{ id: "in", label: "In" }],
  outputs: [{ id: "out", label: "Out" }],
};

function port(container: HTMLElement, nodeId: string, direction: "input" | "output") {
  return container.querySelector<HTMLButtonElement>(
    `[data-node-id='${nodeId}'] [data-slot='workflow-node-port'][data-port-direction='${direction}']`,
  )!;
}

/**
 * Runs one suite action through the entry point a person uses on a rendered `GraphWorkbench`
 * (palette command, canvas port activation, canvas nudge, inspector apply, registered command),
 * returning the document it emits, or the input when it emits none. Selection-dependent commands
 * first select their targets, as the canvas does.
 */
function executeOnWorkbench(document: Document, action: Action, readOnly: boolean): Document {
  let emitted: Document | undefined;
  const controller: { current: GraphWorkbenchController | null } = { current: null };

  function Harness() {
    const [current, setCurrent] = React.useState(document);
    return (
      <GraphWorkbench
        document={current}
        readOnly={readOnly}
        nodeTemplates={[transformTemplate]}
        onDocumentChange={(next) => {
          emitted = next;
          setCurrent(next);
        }}
        renderToolbar={(next) => {
          controller.current = next;
          return null;
        }}
      />
    );
  }

  const { container, unmount } = render(<Harness />);
  const workbench = () => controller.current!;
  const select = (selection: GraphEditorSelectionState) =>
    act(() => workbench().actions.setSelection(selection));
  const runCommand = (commandId: string) =>
    act(() => {
      void workbench().actions.runCommand(commandId);
    });

  switch (action.type) {
    case "add-node":
      act(() =>
        workbench().actions.addTemplateNode(workbench().palette.items[0]!, {
          x: action.node.x,
          y: action.node.y,
        }),
      );
      break;
    case "connect":
      act(() => {
        fireEvent.click(port(container, action.connection.sourceNodeId, "output"));
      });
      act(() => {
        fireEvent.click(port(container, action.connection.targetNodeId, "input"));
      });
      break;
    case "select":
      select(action.selection);
      break;
    case "nudge-right": {
      select(selectNodes(action.nodeId));
      const canvas = container.querySelector<HTMLElement>("[data-slot='workflow-builder']")!;
      act(() => {
        fireEvent.keyDown(canvas, { key: "ArrowRight", shiftKey: true });
      });
      break;
    }
    case "rename": {
      select(selectNodes(action.nodeId));
      const inspector = container.querySelector<HTMLElement>("[data-slot='inspector-panel']")!;
      fireEvent.change(within(inspector).getByLabelText("Label"), {
        target: { value: action.label },
      });
      act(() => {
        fireEvent.click(within(inspector).getByRole("button", { name: "Apply" }));
      });
      break;
    }
    case "group":
      select(selectNodes(...action.nodeIds));
      runCommand("group-selection");
      break;
    case "duplicate":
      select(action.selection);
      runCommand("duplicate");
      break;
    case "delete-selection":
      select(action.selection);
      runCommand("delete");
      break;
  }

  unmount();
  return emitted ?? document;
}

/**
 * Runs a canvas node drag through the workbench controller bound to `runtime`, as
 * `GraphWorkbenchCanvas` reports it: per-frame previews (`drag: "move"`, outside history), then
 * the release (`drag: "end"`).
 */
function dragOnWorkbench(runtime: Runtime, frames: readonly Document[], release: Document) {
  let latest = runtime;
  const { result, rerender, unmount } = renderHook(
    ({ current }: { current: Runtime }) =>
      useGraphWorkbenchController({
        runtime: current,
        onRuntimeChange: (next) => {
          latest = next;
        },
      }),
    { initialProps: { current: runtime } },
  );
  for (const frame of frames) {
    act(() => result.current.actions.updateDocument(frame, { history: false, drag: "move" }));
    rerender({ current: latest });
  }
  act(() => result.current.actions.updateDocument(release, { drag: "end" }));
  unmount();
  return latest;
}

function moveNode(document: Document, nodeId: string, x: number, y: number): Document {
  return createGraphEditorMoveNodesOperation({ [nodeId]: { x, y } }).apply(document);
}

const suite: EditorConformanceSuite<
  Document,
  Action,
  Runtime,
  string,
  string,
  GraphEditorSelectionState,
  string,
  Runtime
> = {
  createDocument,
  actions,
  apply,
  normalization: { normalize: normalized },
  // `/runtime` is the undo stack behind the workbench; it restores the selection with the document.
  history: {
    create: createRuntime,
    apply: applyToRuntime,
    undo: undoGraphEditorRuntime,
    redo: redoGraphEditorRuntime,
    getDocument: (runtime) => runtime.document,
    getSelection: (runtime) => runtime.selection,
  },
  // Export / import of a document envelope.
  serialization: {
    serialize: (document) =>
      JSON.stringify(serializeGraphEditorDocument(document, { exportedAt: false })),
    parse: (text) => parseGraphEditorDocumentJson(text),
    cases: customDataCases,
  },
  // The browser storage adapter that hosts autosave through.
  persistence: { serialize: persist, parse: restore, cases: customDataCases },
  invalidImports: {
    cases: [
      { name: "malformed JSON", input: "{ not json" },
      { name: "not a graph document", input: JSON.stringify({ format: "other", nodes: 1 }) },
      {
        name: "unsupported future schema version",
        input: envelopeText(createDocument(), { schemaVersion: 2 }),
      },
      {
        name: "duplicate node ids",
        input: envelopeText({
          nodes: [
            { id: "a", label: "A", x: 0, y: 0 },
            { id: "a", label: "A again", x: 10, y: 0 },
          ],
          edges: [],
        }),
      },
      {
        name: "edge to a missing node",
        input: envelopeText({
          nodes: [{ id: "a", label: "A", x: 0, y: 0, outputs: [{ id: "out", label: "Out" }] }],
          edges: [
            {
              id: "dangling",
              sourceNodeId: "a",
              sourcePortId: "out",
              targetNodeId: "missing",
              targetPortId: "in",
            },
          ],
        }),
      },
      {
        name: "non-numeric node position",
        input: envelopeText({ nodes: [{ id: "a", label: "A", x: "0", y: 0 }], edges: [] }),
      },
    ],
    attempt: attemptImport,
  },
  /**
   * Each suite action runs through its workbench entry point on a read-only `GraphWorkbench`.
   * Known gap outside these actions: read-only undo/redo still run when the runtime already has
   * history (moritzbrantner/graph-editor#181); a fresh document has none, so the suite cannot see it.
   */
  readOnly: {
    execute: (document, action) => executeOnWorkbench(document, action, true),
  },
  // The runtime's saved/dirty status: revisions advance only on document changes.
  dirtyState: {
    create: (document) => createRuntime(document),
    apply: applyToRuntime,
    markSaved: markGraphEditorRuntimeSaved,
    isDirty: (runtime) => runtime.runtime.status === "dirty",
    getDocument: (runtime) => runtime.document,
  },
  /**
   * Graph Editor owns these gestures, so the cancel cases drive them here. GraphCanvas has no
   * Escape-cancel for a node drag (Escape drops connection, marquee and pan gestures, none of
   * which commit a document); a drag returned to its origin is the canvas form of a cancel.
   */
  interactions: {
    cancelled: [
      {
        name: "headless move interaction cancelled, then committed",
        cancel: (runtime) => {
          const session = beginGraphEditorMoveInteraction(
            createGraphEditorInteractionSession(runtime.document),
            { nodeIds: ["source"], origin: { x: 10, y: 0 } },
          );
          const previewed = previewGraphEditorMoveInteraction(session, {
            source: { x: 400, y: 400 },
          });
          const committed = commitGraphEditorInteraction(cancelGraphEditorInteraction(previewed));
          return applyGraphEditorOperation(
            runtime,
            createGraphEditorReplaceDocumentOperation(committed.committedDocument),
          );
        },
      },
      {
        name: "canvas node drag released at its origin",
        cancel: (runtime) =>
          dragOnWorkbench(
            runtime,
            [moveNode(runtime.document, "source", 200, 200), runtime.document],
            runtime.document,
          ),
      },
      {
        name: "connection rejected by preflight",
        cancel: (runtime) =>
          applyGraphEditorOperation(
            runtime,
            createGraphEditorAddEdgeOperation({
              edge: {
                id: "rejected",
                sourceNodeId: "source",
                sourcePortId: "out",
                targetNodeId: "missing",
                targetPortId: "in",
              },
            }),
          ),
      },
    ],
  },
};

/**
 * Capabilities without an adapter, and why. Adding one of these adapters means removing it here.
 */
const notApplicableCapabilities = {
  migration:
    "Graph Editor has no legacy schema of its own: the document envelope is at schema version 1 " +
    "(`graphEditorSchemaVersion`) and ships no built-in migrations. `readSerializedGraphEditorDocument` " +
    "only runs host-supplied `migrations` (covered in serialization.test.ts); a future version is " +
    "rejected, which invalidImports covers.",
} as const;

afterEach(() => {
  cleanup();
});

describe("editor-core conformance", () => {
  test("Graph Editor passes the editor-family conformance suite", () => {
    const result = checkEditorConformanceSuite(suite);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("records every capability it does not adapt", () => {
    expect(suite.migration).toBeUndefined();
    for (const reason of Object.values(notApplicableCapabilities)) {
      expect(reason.length).toBeGreaterThan(0);
    }
  });

  test("the read-only adapter reaches entry points that do edit when the workbench is writable", () => {
    // Guards against a vacuous read-only check: the same entry points must change the document.
    for (const action of actions.filter((candidate) => candidate.type !== "select")) {
      const document = createDocument();
      expect(executeOnWorkbench(document, action, false), action.type).not.toEqual(document);
    }
  });

  test("the writable canvas nudge matches the transition the suite applies", () => {
    const document = createDocument();
    const action = actions.find((candidate) => candidate.type === "nudge-right")!;
    expect(executeOnWorkbench(document, action, false)).toEqual(apply(document, action));
  });

  test("the conformance adapter detects a cancelled interaction that enters history", () => {
    // Guards against a vacuous interaction check: committing a real drag must be reported.
    const result = checkEditorConformanceSuite({
      ...suite,
      interactions: {
        cancelled: [
          {
            name: "uncancelled drag",
            cancel: (runtime) =>
              dragOnWorkbench(
                runtime,
                [moveNode(runtime.document, "source", 200, 200)],
                moveNode(runtime.document, "source", 200, 200),
              ),
          },
        ],
      },
    });
    expect(result.issues.map((issue) => issue.capability)).toContain("interaction");
  });

  test("the history adapter restores a non-empty selection", () => {
    // Guards against a vacuous selection check: undo must land on the seeded selection.
    let runtime = actions.reduce(applyToRuntime, createRuntime(createDocument()));
    for (let index = 0; index < actions.length; index += 1) {
      runtime = undoGraphEditorRuntime(runtime);
    }
    expect(runtime.selection).toEqual(initialSelection);
  });
});
