# GraphCanvas and React Flow

React Flow is an independent interaction reference for `GraphCanvas` (#56), following the reuse-first capability ADR in `coding-agent-conventions` (`docs/adr/0001-capability-internalization.md`). The comparison is for development only. It does not make React Flow normative, does not switch any consumer's renderer, and does not change `GraphCanvas` defaults.

| Capability                                                      | Provider                                 | Role                |
| --------------------------------------------------------------- | ---------------------------------------- | ------------------- |
| Generic graph gestures (selection, drag, viewport, connections) | `GraphCanvas` (this repository)          | production          |
| Gesture reference                                               | `@xyflow/react` `13.0.3`, pinned exactly | reference/test-only |

`@xyflow/react` is an exact-pinned `devDependency`, never a dependency or peer dependency of the published package; the journey asserts this. The pin was released on 2026-11-23, at least two weeks before it was adopted. Renovate updates it like any other development dependency.

## Comparison page and journey

- Page: `?fixture=react-flow-comparison` in the Pages playground (linked from its header as "React Flow comparison"). It is loaded on demand, so React Flow stays out of the main bundle. The page shows the exact installed versions.
- Fixture (`examples/workbench/src/react-flow-comparison/comparison-fixture.ts`): four nodes with typed ports, two edges, and a `Pipeline` group around Source and Transform. The React Flow pane takes node sizes and port offsets from `getGraphNodeSize`/`getGraphNodePortCenterOffset`, so both panes have identical geometry. The group becomes a React Flow parent node with GraphCanvas's derived group bounds.
- Each pane publishes the same implementation-neutral model in an `<output>` (absolute node positions, endpoint-keyed edges, selection, viewport).
- Journey: `src/react-flow-comparison.e2e.spec.ts`. Every step performs one physical gesture in both panes and asserts each pane against that library's own expected outcome. After each gesture it also checks cleanup: no marquee or connection preview left behind, no gesture still attached to the pointer, and the other pane unchanged. Desktop pointer and keyboard steps run on `chromium`, touch steps through CDP touch events on `mobile-chrome`. A step whose expectations differ is a divergence and must carry a classification that matches the table below. The test attaches a JSON report with versions, per-step observations, per-step wall-clock times and GraphCanvas work counters.

Reference configuration. React Flow runs with its defaults except for the following:

- `nodeDragThreshold={0}`. The default threshold drops the first pointer step from the drag delta, so equal gestures would move nodes unequally.
- Auto-pan off. GraphCanvas has no edge auto-pan, and timer-driven panning would make the journey depend on wall-clock time.

Run it with `bun run test:e2e src/react-flow-comparison.e2e.spec.ts`.

## Parity

Both libraries behave the same for:

- click selection and tap selection;
- marquee selection that fully covers nodes;
- node drag by header, by mouse and by touch;
- group drag, which moves the members and selects the group;
- empty-canvas mouse pan;
- ctrl+wheel zoom anchored at the pointer (step sizes differ: GraphCanvas 1.1×, React Flow 1.15× for one wheel notch);
- connect by drag, by mouse and by touch;
- rewiring a selected edge's target end;
- Backspace deleting the selected edge;
- Escape during a marquee;
- a tap after a cancelled touch.

Neither canvas primitive owns undo/redo: Ctrl/Cmd+Z after a drag changes nothing in either. In graph-editor, history belongs to `GraphWorkbench` and the runtime; in React Flow, to the application.

Shared findings that are not divergences:

- Escape does not cancel an in-progress node drag in either library. GraphCanvas's Escape cancels connection and surface gestures only.
- A cancelled touch (`touchcancel`) during a node drag commits the last position in both.
- A cancelled touch during a connection drag leaves the connection preview in both. For GraphCanvas this is a defect (#178), whatever the reference does.

## Divergences

| Step                        | Classification             | GraphCanvas                                                                  | React Flow                                                           | Issue |
| --------------------------- | -------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------- | ----- |
| `modifier-click-add`        | graph-editor defect        | Ctrl/Cmd-click changes nothing (the press is handled twice and toggles back) | adds the node                                                        | #176  |
| `shift-click`               | intentional product choice | Shift-click extends the selection                                            | Shift is the box-selection key; a shift-click on a node does nothing | –     |
| `empty-click-clears`        | graph-editor defect        | keeps the selection                                                          | clears the selection                                                 | #177  |
| `marquee-partial`           | intentional product choice | selects nodes the marquee touches                                            | selects only fully covered nodes (`selectionMode="full"` default)    | –     |
| `drag-selection`            | graph-editor defect        | moves only the pressed node and collapses the selection                      | moves the whole selection                                            | #176  |
| `escape-clears`             | intentional product choice | Escape clears the selection                                                  | Escape only unselects a focused node or edge                         | –     |
| `drag-snap`                 | intentional product choice | snaps a dropped node to a compatible port's adjacent position                | no snapping (grid snapping is opt-in)                                | –     |
| `plain-wheel`               | intentional product choice | plain wheel scrolls the surface; zoom needs Ctrl/Cmd                         | plain wheel zooms                                                    | –     |
| `rewire-to-empty`           | intentional product choice | dropping a rewired end on empty canvas detaches (deletes) the edge           | keeps the edge                                                       | –     |
| `escape-cancels-connection` | intentional product choice | Escape cancels a connection drag                                             | the drag continues and connects                                      | –     |
| `delete-key`                | intentional product choice | Delete and Backspace delete                                                  | only Backspace deletes by default                                    | –     |
| `shortcut-scope`            | intentional product choice | graph shortcuts act only on the focused canvas                               | the delete key listens on the whole document                         | –     |
| `tab-focus`                 | intentional product choice | Tab focuses the canvas, then arrow keys navigate                             | Tab walks edges and nodes                                            | –     |
| `arrow-key`                 | intentional product choice | arrows move the selection to the neighbouring node                           | arrows move the selected node 5 units                                | –     |
| `shift-arrow-key`           | intentional product choice | Shift+arrow nudges 10 units                                                  | Shift+arrow moves 20 units                                           | –     |
| `leave-during-drag`         | graph-editor defect        | the drag ends where the pointer leaves the surface                           | the drag tracks the pointer until release                            | #178  |
| `touch-pan`                 | graph-editor defect        | a one-finger drag on the empty canvas does not pan                           | pans                                                                 | #179  |

## Timings

Wall-clock numbers are informational and never gate. The journey attaches its per-step times; on the 4-node fixture both libraries take tens to hundreds of milliseconds per scripted gesture, which mostly measures Playwright. The scale test renders the 1,000-node large-graph grid in both panes (`?nodes=1000&zoom=0.5`) and checks hit-test correctness: only the pressed node moves, by the pointer delta. It reports render time, rendered DOM nodes, the time of a 10-step drag, GraphCanvas's work counters for that drag, and Chromium's JS heap. Two local runs (headless Chromium):

| Measure (1,000 nodes, 999 edges)     | GraphCanvas               | React Flow     |
| ------------------------------------ | ------------------------- | -------------- |
| Rendered DOM nodes                   | 25 (virtualized)          | 1,000          |
| 10-step drag                         | 432–447 ms                | 1,214–1,259 ms |
| Both panes rendered, from navigation | 2,235–2,476 ms (one page) |                |
| JS heap, both panes                  | 159–169 MB (one page)     |                |

GraphCanvas's work for that drag: 26 node and edge plans, 10 incremental node and edge index updates, no index rebuilds, and 20 snap queries visiting 80 candidates. The comparison page passes a stable `getNodeWidth`. An inline callback changes the layout options on every render and rebuilds the spatial indexes on every drag frame.

Deterministic GraphCanvas scale evidence stays in the work-counter ratchets (`docs/spatial-editing.md`). This comparison does not measure pointer-to-frame latency or per-library memory.
