/**
 * Node drag ownership (#46): which parts of a node start a node drag.
 *
 * A press starts a node drag only when its target resolves to a declared drag surface. The
 * nearest ownership marker wins:
 *
 * - `data-graph-node-drag="handle"` declares a drag surface. The default node shell, header and
 *   port area are surfaces; consumers declare more with `GraphNodeDragHandle`.
 * - `data-graph-node-drag="none"` declares content that never drags. Consumer slots (body, title,
 *   port content, minimized content) are `none`.
 * - Interactive elements (native form controls, buttons, links, labels, editable content and
 *   ARIA widget roles) are implicitly `none`, even inside a surface, so typing, toggling,
 *   clicking and selecting text never move the node. An interactive element that should also be
 *   a grip, such as the default title button, carries `data-graph-node-drag="handle"` itself.
 *
 * Unmarked content outside any surface never drags.
 */

/** The attribute that declares node drag ownership on an element and its descendants. */
export const graphNodeDragAttribute = "data-graph-node-drag";

/** `handle` starts node drags; `none` never does. */
export type GraphNodeDragOwnership = "handle" | "none";

const graphNodeInteractiveRoles = [
  "button",
  "checkbox",
  "combobox",
  "link",
  "listbox",
  "menu",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "scrollbar",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
  "treeitem",
];

/** Elements that own their own pointer interaction and never start a node drag implicitly. */
export const graphNodeInteractiveSelector = [
  "input",
  "textarea",
  "select",
  "option",
  "button",
  "a[href]",
  "label",
  "summary",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  ...graphNodeInteractiveRoles.map((role) => `[role='${role}']`),
].join(", ");

const graphNodeOwnershipSelector = `[${graphNodeDragAttribute}], ${graphNodeInteractiveSelector}`;

/**
 * Resolves the drag ownership of a pointer target: `handle` when a press there starts a node
 * drag, `none` otherwise. See the module comment for the resolution order.
 */
export function getGraphNodeDragOwnership(target: EventTarget | null): GraphNodeDragOwnership {
  // `Element`, not `HTMLElement`: icons inside a header are SVG elements.
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return "none";
  }

  const owner = target.closest(graphNodeOwnershipSelector);
  return owner?.getAttribute(graphNodeDragAttribute) === "handle" ? "handle" : "none";
}

/** Whether a press on `target` starts a node drag. */
export function isGraphNodeDragTarget(target: EventTarget | null) {
  return getGraphNodeDragOwnership(target) === "handle";
}

/**
 * Whether `target` is consumer content inside a node: an element within a `none` region (body,
 * title, port or minimized content). That content owns its keyboard input, so graph shortcuts
 * such as Delete and Shift+Arrow ignore it, like editable targets.
 */
export function isGraphNodeContentTarget(target: EventTarget | null) {
  return (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(`[${graphNodeDragAttribute}='none']`) !== null
  );
}
