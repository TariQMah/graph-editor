"use client";

import type * as React from "react";

import {
  getGraphEditorNodeBodyHeight,
  getGraphEditorNodeHeaderHeight,
  getGraphEditorNodeGeometry,
  getGraphEditorNodePortCenterOffset,
  getGraphEditorNodePresentation,
  getGraphEditorNodeSize,
  type GraphEditorNodeGeometry,
  type GraphEditorNodeLayoutOptions,
  type GraphEditorNodePresentation,
  type GraphEditorNodeSize,
} from "../../node-metrics";

export type GraphNodeTypeScriptType<TypeScriptType = unknown> =
  | string
  | {
      label?: string;
      source?: string;
      kind?: string;
      description?: string;
      metadata?: Record<string, unknown>;
      readonly __type?: TypeScriptType;
    };

export type GraphNodePort<TypeScriptType = unknown> = {
  id: string;
  label: string;
  kind?: string;
  type?: GraphNodeTypeScriptType<TypeScriptType>;
  required?: boolean;
  description?: string;
  badge?: string;
  color?: string;
  metadata?: Record<string, unknown>;
};

export type GraphNodeData<
  Inputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
  Outputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = {
  id: string;
  label: string;
  description?: string;
  kind?: string;
  category?: string;
  eyebrow?: string;
  packageLabel?: string;
  status?: "idle" | "running" | "success" | "error" | "warning" | string;
  tone?: "neutral" | "info" | "success" | "warning" | "error" | string;
  variant?: "default" | "compact";
  minimized?: boolean;
  tags?: string[];
  inputs?: Inputs;
  outputs?: Outputs;
  metadata?: Record<string, unknown>;
};

export type GraphInputOnlyNodeData<
  Inputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = Omit<GraphNodeData<Inputs, []>, "outputs"> & {
  inputs: Inputs;
  outputs?: never;
};

export type GraphOutputOnlyNodeData<
  Outputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = Omit<GraphNodeData<[], Outputs>, "inputs"> & {
  inputs?: never;
  outputs: Outputs;
};

export type GraphNodeSize = GraphEditorNodeSize;

export type GraphNodeLayoutOptions = GraphEditorNodeLayoutOptions;

export type GraphNodeMenuItem = {
  id: string;
  label: React.ReactNode;
  disabled?: boolean;
  destructive?: boolean;
  onSelect?: (node: GraphNodeData) => void;
};

/**
 * A port's role in the connection gesture in progress (#49):
 *
 * - `origin`: the fixed end of the gesture: the output a new connection starts from, or the
 *   endpoint an edge rewire keeps.
 * - `compatible`: the authoritative connection checker accepts a connection to this port.
 * - `incompatible`: the checker refuses it. The port stays a target, so activating it reports why.
 */
export type GraphNodePortConnectionState = "origin" | "compatible" | "incompatible";

export type GraphNodePortConnectionTarget = {
  state: GraphNodePortConnectionState;
  /**
   * Why an incompatible port refuses the connection, worded like the rejection the attempt would
   * report. It is the port's tooltip and part of its accessible description.
   */
  message?: string;
};

/**
 * Connection-gesture states of one node's ports by direction and port id. Ports without an entry
 * take no part in the gesture. `GraphCanvas` derives them from `isConnectionValid`.
 */
export type GraphNodeConnectionTargets = {
  input?: Readonly<Record<string, GraphNodePortConnectionTarget>>;
  output?: Readonly<Record<string, GraphNodePortConnectionTarget>>;
};

export type GraphNodeProps<
  Inputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
  Outputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = React.ComponentProps<"div"> & {
  node: GraphNodeData<Inputs, Outputs>;
  selected?: boolean;
  readOnly?: boolean;
  inputDisabled?: boolean;
  outputDisabled?: boolean;
  showPortColumnHeaders?: boolean;
  /** Shows the category/kind chip (default true); when false only an explicit eyebrow shows. */
  showCategory?: boolean;
  /** Node width override (see `GraphEditorNodeLayoutOptions.nodeWidth`). */
  nodeWidth?: GraphNodeLayoutOptions["nodeWidth"];
  /** @deprecated Minimized nodes are always one line since #48. Accepted and ignored. */
  minimizedLayout?: GraphNodeLayoutOptions["minimizedLayout"];
  /** Composed content between the header and the ports of an expanded node. */
  body?: React.ReactNode;
  /** Compact content inline in a minimized node's header, after its label. */
  minimizedContent?: React.ReactNode;
  /**
   * Compact single-line content on an expanded node's port row, for example an inline editor for
   * the port's name. It covers the row's label and metadata but not the anchor at the outer edge.
   * Return null for none.
   */
  renderPortContent?: (port: GraphNodePort, direction: "input" | "output") => React.ReactNode;
  /**
   * Replaces the header's select button and label, for example with an inline rename field.
   * Leave undefined for the default title.
   */
  titleContent?: React.ReactNode;
  /** Body height for the geometry model (see `GraphNodeLayoutOptions.nodeBodyHeight`). */
  nodeBodyHeight?: GraphNodeLayoutOptions["nodeBodyHeight"];
  menuItems?: GraphNodeMenuItem[];
  menuLabel?: React.ReactNode;
  /**
   * Extra secondary controls in the node's one action surface (`GraphNodeActions`), before the
   * minimize control and the menu. Like them, they show while the node is hovered, focused or
   * selected, and stay in the tab order otherwise. Compact nodes have no action surface.
   */
  actions?: React.ReactNode;
  /**
   * Connection-gesture states of the node's ports (`GraphCanvas` passes them while a connection
   * or rewire is in progress). Compatible ports are emphasized; incompatible ports are dimmed but
   * keep their rejection message discoverable.
   */
  connectionTargets?: GraphNodeConnectionTargets;
  onNodeSelect?: (node: GraphNodeData) => void;
  /**
   * Called when the minimize control toggles. With a controlled `node.minimized` the control only
   * renders when this handler is given, so the rendered node never diverges from the geometry its
   * owner computes from `node.minimized`.
   */
  onMinimizedChange?: (node: GraphNodeData, minimized: boolean) => void;
  onMenuItemSelect?: (item: GraphNodeMenuItem, node: GraphNodeData) => void;
  onInputClick?: (port: GraphNodePort, node: GraphNodeData) => void;
  onOutputClick?: (port: GraphNodePort, node: GraphNodeData) => void;
  onInputPointerUp?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  onOutputPointerDown?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  onOutputPointerUp?: (
    port: GraphNodePort,
    node: GraphNodeData,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => void;
  getInputAriaLabel?: (port: GraphNodePort, node: GraphNodeData) => string;
  getOutputAriaLabel?: (port: GraphNodePort, node: GraphNodeData) => string;
};

export type GraphInputOnlyNodeProps<
  Inputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = Omit<
  GraphNodeProps<Inputs, []>,
  "node" | "outputDisabled" | "onOutputClick" | "getOutputAriaLabel"
> & {
  node: GraphInputOnlyNodeData<Inputs>;
};

export type GraphOutputOnlyNodeProps<
  Outputs extends readonly GraphNodePort[] = readonly GraphNodePort[],
> = Omit<
  GraphNodeProps<[], Outputs>,
  "node" | "inputDisabled" | "onInputClick" | "getInputAriaLabel"
> & {
  node: GraphOutputOnlyNodeData<Outputs>;
};

/**
 * The node-level summary of its ports' connection states: `origin` when the gesture is anchored
 * on the node, otherwise `compatible` when any port accepts the connection, otherwise
 * `incompatible` when its candidate ports all refuse it, and undefined outside a gesture.
 */
export function getGraphNodeConnectionTargetState(
  targets: GraphNodeConnectionTargets | undefined,
): GraphNodePortConnectionState | undefined {
  if (!targets) {
    return undefined;
  }
  const states = new Set(
    [...Object.values(targets.input ?? {}), ...Object.values(targets.output ?? {})].map(
      (target) => target.state,
    ),
  );
  if (states.has("origin")) {
    return "origin";
  }
  if (states.has("compatible")) {
    return "compatible";
  }
  return states.has("incompatible") ? "incompatible" : undefined;
}

/** Classes of a port's connection dot for its connection-gesture state. */
export function getGraphNodePortConnectionDotClassName(
  state: GraphNodePortConnectionState | undefined,
) {
  if (state === "compatible") {
    return "scale-125 ring-2 ring-emerald-600 ring-offset-1";
  }
  if (state === "origin") {
    return "ring-2 ring-zinc-950 ring-offset-1";
  }
  // Dimming the dot rather than the row keeps label text contrast intact.
  return state === "incompatible" ? "opacity-30 grayscale" : undefined;
}

/** The accessible description of a port's connection-gesture state. */
export function getGraphNodePortConnectionDescription(
  target: GraphNodePortConnectionTarget | undefined,
) {
  if (target?.state === "compatible") {
    return "compatible connection target";
  }
  if (target?.state === "incompatible") {
    return target.message ?? "incompatible connection target";
  }
  return undefined;
}

export const graphNodeControlButtonClassName =
  "inline-flex h-6 w-6 items-center justify-center rounded-md border border-zinc-300 bg-white/80 text-zinc-700 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-zinc-950 focus-visible:ring-offset-1";

export function graphNodeCompactPortSummary(node: GraphNodeData) {
  const input = node.inputs?.[0];
  const output = node.outputs?.[0];

  if (input && output) {
    return `${graphNodePortSummaryLabel(input)} -> ${graphNodePortSummaryLabel(output)}`;
  }

  if (input || output) {
    return graphNodePortSummaryLabel(input ?? output);
  }

  return "No ports";
}

export function graphNodePortSummaryLabel(port: GraphNodePort | undefined) {
  if (!port) {
    return "port";
  }

  return formatGraphNodePortKind(getGraphNodePortTypeLabel(port) ?? port.badge ?? port.label);
}

export function getGraphNodePortTypeLabel(port: GraphNodePort) {
  if (!port.type) {
    return port.kind;
  }

  if (typeof port.type === "string") {
    return port.type.trim();
  }

  const label = port.type.label ?? port.type.source ?? port.type.kind;
  return typeof label === "string" ? label.trim() : port.kind;
}

export function getGraphNodePortTypeSource(port: GraphNodePort) {
  if (!port.type) {
    return undefined;
  }

  const source = typeof port.type === "string" ? port.type : (port.type.source ?? port.type.kind);
  return typeof source === "string" ? source.trim() : undefined;
}

export function getGraphNodePortLayout(node: GraphNodeData) {
  const hasInputs = (node.inputs?.length ?? 0) > 0;
  const hasOutputs = (node.outputs?.length ?? 0) > 0;

  if (hasInputs && !hasOutputs) {
    return "input-only";
  }

  if (!hasInputs && hasOutputs) {
    return "output-only";
  }

  return "duplex";
}

export function graphNodeUsesCompactVariant(node: GraphNodeData) {
  return getGraphEditorNodePresentation(node) === "compact";
}

export function getGraphNodePresentation(node: GraphNodeData): GraphEditorNodePresentation {
  return getGraphEditorNodePresentation(node);
}

export function getGraphNodeGeometry(
  node: GraphNodeData,
  options: GraphNodeLayoutOptions = {},
): GraphEditorNodeGeometry {
  return getGraphEditorNodeGeometry(node, options);
}

export function getGraphNodeSize(
  node: GraphNodeData,
  options: GraphNodeLayoutOptions = {},
): GraphNodeSize {
  return getGraphEditorNodeSize(node, options);
}

export function getGraphNodeBodyHeight(node: GraphNodeData, options: GraphNodeLayoutOptions = {}) {
  return getGraphEditorNodeBodyHeight(node, options);
}

export function getGraphNodePortCenterOffset(
  node: GraphNodeData,
  portIndex: number,
  options: GraphNodeLayoutOptions = {},
  direction?: "input" | "output",
) {
  return getGraphEditorNodePortCenterOffset(node, portIndex, options, direction);
}

export function getGraphNodeToneFromStatus(status?: string): GraphNodeData["tone"] {
  if (status === "success") {
    return "success";
  }
  if (status === "warning") {
    return "warning";
  }
  if (status === "error") {
    return "error";
  }
  if (status === "running") {
    return "info";
  }
  return "neutral";
}

export function getGraphNodeToneClasses(tone?: GraphNodeData["tone"]) {
  if (tone === "success" || tone === "emerald") {
    return "border-emerald-100 bg-emerald-50";
  }
  if (tone === "warning" || tone === "amber") {
    return "border-amber-100 bg-amber-50";
  }
  if (tone === "error" || tone === "rose") {
    return "border-rose-100 bg-rose-50";
  }
  if (tone === "info" || tone === "sky") {
    return "border-sky-100 bg-sky-50";
  }
  if (tone === "violet") {
    return "border-violet-100 bg-violet-50";
  }
  if (tone === "cyan") {
    return "border-cyan-100 bg-cyan-50";
  }
  if (tone === "indigo") {
    return "border-indigo-100 bg-indigo-50";
  }
  if (tone === "fuchsia") {
    return "border-fuchsia-100 bg-fuchsia-50";
  }
  if (tone === "slate") {
    return "border-slate-100 bg-slate-50";
  }
  return "border-zinc-100 bg-zinc-50";
}

export function getGraphNodeToneDotClass(tone?: GraphNodeData["tone"]) {
  if (tone === "success" || tone === "emerald") {
    return "bg-emerald-500";
  }
  if (tone === "warning" || tone === "amber") {
    return "bg-amber-500";
  }
  if (tone === "error" || tone === "rose") {
    return "bg-rose-500";
  }
  if (tone === "info" || tone === "sky") {
    return "bg-sky-500";
  }
  if (tone === "violet") {
    return "bg-violet-500";
  }
  if (tone === "cyan") {
    return "bg-cyan-500";
  }
  if (tone === "indigo") {
    return "bg-indigo-500";
  }
  if (tone === "fuchsia") {
    return "bg-fuchsia-500";
  }
  if (tone === "slate") {
    return "bg-slate-500";
  }
  return "bg-zinc-500";
}

export function getGraphNodeHeaderHeight(node: GraphNodeData) {
  return getGraphEditorNodeHeaderHeight(node);
}

export function getGraphNodePackageLabel(node: GraphNodeData) {
  return node.packageLabel;
}

export function graphNodeInlineTitle(node: GraphNodeData) {
  const input = node.inputs?.[0];
  const output = node.outputs?.[0];

  if (input && output) {
    return `${node.label} - ${input.label} to ${output.label}`;
  }

  return `${node.label} - ${(input ?? output)?.label ?? "port"}`;
}

const graphNodePortKindColors: Record<string, string> = {
  asset: "#2563eb",
  audio: "#0d9488",
  boolean: "#059669",
  document: "#7c3aed",
  event: "#ea580c",
  image: "#db2777",
  labels: "#16a34a",
  null: "#71717a",
  number: "#ca8a04",
  object: "#7c3aed",
  page: "#0891b2",
  promise: "#4f46e5",
  result: "#4f46e5",
  string: "#0284c7",
  table: "#ca8a04",
  task: "#dc2626",
  text: "#0284c7",
  unknown: "#71717a",
  video: "#9333ea",
  void: "#71717a",
};

const graphNodePortFallbackColors = [
  "#0284c7",
  "#16a34a",
  "#ca8a04",
  "#db2777",
  "#7c3aed",
  "#ea580c",
  "#4f46e5",
  "#0d9488",
];

export function getGraphNodePortColor(port: GraphNodePort) {
  if (port.color) {
    return port.color;
  }

  const key = (port.kind ?? getGraphNodePortTypeLabel(port) ?? port.badge ?? port.label)
    .toLowerCase()
    .trim();
  const knownColor = graphNodePortKindColors[key];

  if (knownColor) {
    return knownColor;
  }

  const hash = Array.from(key).reduce((value, char) => value + char.charCodeAt(0), 0);

  return graphNodePortFallbackColors[hash % graphNodePortFallbackColors.length] ?? "#71717a";
}

export function formatGraphNodePortKind(value: string) {
  return value.replace(/[_-]/g, " ");
}

export function hexToRgba(hex: string, alpha: number) {
  const normalized = normalizeHexColor(hex);

  if (!normalized) {
    return `rgba(113, 113, 122, ${alpha})`;
  }

  const value = Number.parseInt(normalized.slice(1), 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;

  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function normalizeHexColor(value: string) {
  if (/^#[0-9A-Fa-f]{6}$/.test(value)) {
    return value;
  }

  if (/^#[0-9A-Fa-f]{3}$/.test(value)) {
    return `#${value
      .slice(1)
      .split("")
      .map((part) => `${part}${part}`)
      .join("")}`;
  }

  return null;
}

export function getGraphNodePortBadgeTextColor(color: string) {
  void color;
  return "#18181b";
}
