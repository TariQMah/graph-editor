"use client";

import { cn } from "@moritzbrantner/ui";
import * as React from "react";

import {
  getGraphNodeConnectionTargetState,
  getGraphNodeGeometry,
  getGraphNodePackageLabel,
  getGraphNodePortLayout,
  getGraphNodeToneClasses,
  getGraphNodeToneDotClass,
  getGraphNodeToneFromStatus,
  type GraphNodeProps,
} from "../index-core";
import { GraphNodeActions } from "./GraphNodeActions";
import { GraphNodeBody } from "./GraphNodeBody";
import { GraphNodeInline } from "./GraphNodeInline";
import { GraphNodeMenu } from "./GraphNodeMenu";
import { GraphNodeMinimizeButton } from "./GraphNodeMinimizeButton";
import { GraphNodeMinimizedPorts } from "./GraphNodeMinimizedPorts";
import { GraphNodePortColumn } from "./GraphNodePortColumn";

/** Width in pixels of the node shell's border (`border`). */
const graphNodeBorderWidth = 1;

/**
 * Shared shell state styling (#49). Selection is the dark border and halo; keyboard focus anywhere
 * in the node is a separate offset sky outline, so either state reads without the other. The
 * `group/graph-node` name lets the action surface react to hover, focus and selection.
 */
const graphNodeShellStateClassName =
  "group/graph-node has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-600";

export function GraphNode({
  node,
  selected,
  readOnly = false,
  inputDisabled = false,
  outputDisabled = false,
  showPortColumnHeaders = true,
  showCategory = true,
  body,
  minimizedContent,
  renderPortContent,
  titleContent,
  nodeBodyHeight,
  nodeWidth,
  // Deprecated and ignored: minimized nodes are always one line (#48). Kept out of `props`.
  minimizedLayout: _minimizedLayout,
  menuItems = [],
  menuLabel = "Actions",
  actions,
  connectionTargets,
  onNodeSelect,
  onMinimizedChange,
  onMenuItemSelect,
  onInputClick,
  onOutputClick,
  onInputPointerUp,
  onOutputPointerDown,
  onOutputPointerUp,
  getInputAriaLabel,
  getOutputAriaLabel,
  className,
  style,
  ...props
}: GraphNodeProps) {
  const [uncontrolledMinimized, setUncontrolledMinimized] = React.useState(node.minimized ?? false);

  React.useEffect(() => {
    setUncontrolledMinimized(node.minimized ?? false);
  }, [node.id, node.minimized]);

  const minimized = node.minimized ?? uncontrolledMinimized;

  const resolvedNode = React.useMemo(
    () => (node.minimized === minimized ? node : { ...node, minimized }),
    [minimized, node],
  );
  const layoutOptions = React.useMemo(
    () => ({
      showPortColumnHeaders,
      ...(nodeBodyHeight ? { nodeBodyHeight } : {}),
      ...(nodeWidth ? { nodeWidth } : {}),
    }),
    [nodeBodyHeight, nodeWidth, showPortColumnHeaders],
  );
  // One deterministic geometry model drives the shell size, header, body and every anchor (#48).
  const geometry = getGraphNodeGeometry(resolvedNode, layoutOptions);
  const presentation = geometry.presentation;
  const compact = presentation === "compact";
  const collapsed = presentation === "minimized";
  const bodyHeight = body ? geometry.bodyHeight : 0;
  // A controlled `minimized` without a handler cannot change, so it shows no control.
  const minimizable = node.minimized === undefined || onMinimizedChange !== undefined;
  // An idle status carries no information, so it draws no indicator (#49).
  const statusTone = resolvedNode.tone ?? getGraphNodeToneFromStatus(resolvedNode.status);
  const chip = showCategory
    ? (resolvedNode.eyebrow ?? resolvedNode.category ?? resolvedNode.kind)
    : resolvedNode.eyebrow;
  const portLayout = getGraphNodePortLayout(resolvedNode);
  const connectionTargetState = getGraphNodeConnectionTargetState(connectionTargets);
  // One action surface, rendered only when it has something to offer (#49).
  const hasActions =
    (actions !== undefined && actions !== null && actions !== false) ||
    minimizable ||
    menuItems.length > 0 ||
    onMenuItemSelect !== undefined;

  const changeMinimized = (nextMinimized: boolean) => {
    if (node.minimized === undefined) {
      setUncontrolledMinimized(nextMinimized);
    }
    onMinimizedChange?.(resolvedNode, nextMinimized);
  };

  if (compact) {
    return (
      <div
        data-slot="workflow-node"
        data-graph-node-drag="handle"
        data-compact="true"
        data-presentation="compact"
        data-selected={selected ? "true" : undefined}
        data-connection-target={connectionTargetState}
        data-status={resolvedNode.status}
        className={cn(
          "relative overflow-visible rounded-lg border bg-white text-left shadow-sm transition-colors",
          // Drag surfaces take touch drags and never start text selection (#46).
          !readOnly && "touch-none select-none",
          graphNodeShellStateClassName,
          selected ? "border-zinc-950 ring-2 ring-zinc-950/10" : "border-zinc-200",
          className,
        )}
        style={{ width: geometry.width, height: geometry.height, ...style }}
        {...props}
      >
        <GraphNodeInline node={resolvedNode} onNodeSelect={onNodeSelect} />
        <GraphNodeMinimizedPorts
          node={resolvedNode}
          geometry={geometry}
          slot="workflow-node-compact-ports"
          inputDisabled={inputDisabled}
          outputDisabled={outputDisabled || readOnly}
          onInputClick={onInputClick}
          onOutputClick={onOutputClick}
          onInputPointerUp={onInputPointerUp}
          onOutputPointerDown={onOutputPointerDown}
          onOutputPointerUp={onOutputPointerUp}
          getInputAriaLabel={getInputAriaLabel}
          getOutputAriaLabel={getOutputAriaLabel}
          connectionTargets={connectionTargets}
        />
      </div>
    );
  }

  return (
    <div
      data-slot="workflow-node"
      data-graph-node-drag="handle"
      data-minimized={collapsed ? "true" : undefined}
      data-presentation={presentation}
      data-selected={selected ? "true" : undefined}
      data-connection-target={connectionTargetState}
      data-status={resolvedNode.status}
      // Kept for consumers that read it; minimized nodes have only the one-line layout (#48).
      data-minimized-layout={collapsed ? "inline" : undefined}
      className={cn(
        "relative flex overflow-visible rounded-lg border bg-white text-left shadow-sm transition-colors",
        collapsed ? "flex-row items-stretch" : "flex-col",
        graphNodeShellStateClassName,
        selected ? "border-zinc-950 ring-2 ring-zinc-950/10" : "border-zinc-200",
        className,
      )}
      style={{ width: geometry.width, height: geometry.height, ...style }}
      {...props}
    >
      <div
        data-slot="workflow-node-header"
        data-graph-node-drag="handle"
        className={cn(
          "shrink-0 overflow-hidden",
          // Drag surfaces take touch drags and never start text selection (#46).
          !readOnly && "touch-none select-none",
          collapsed
            ? "relative z-10 flex min-w-0 flex-1 items-center rounded-lg px-2 py-1"
            : "rounded-t-lg border-b px-3 py-2",
          getGraphNodeToneClasses(statusTone),
        )}
        style={
          collapsed
            ? undefined
            : {
                // The node's 1px top border is part of the modelled header height, so the port
                // rows start exactly where the geometry model places them (#47). A fixed height
                // keeps taller header content from shifting the rows (#48).
                height: geometry.headerHeight - graphNodeBorderWidth,
              }
        }
      >
        <div
          className={cn(
            "flex justify-between gap-3",
            collapsed ? "w-full min-w-0 items-center" : "items-start",
          )}
        >
          {titleContent !== undefined ? (
            <div
              data-slot="graph-node-title"
              data-graph-node-drag="none"
              className="min-w-0 flex-1 select-text"
            >
              {titleContent}
            </div>
          ) : (
            <div className="min-w-0 flex-1">
              <button
                type="button"
                data-slot="workflow-node-select"
                data-graph-node-drag="handle"
                aria-label={resolvedNode.label}
                className="block w-full min-w-0 rounded-md text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={(event) => {
                  event.stopPropagation();
                  onNodeSelect?.(resolvedNode);
                }}
              >
                <div className="truncate text-sm font-semibold text-zinc-950">
                  {resolvedNode.label}
                </div>
              </button>
              {/* Outside the button, so its accessible name stays the node label. */}
              {getGraphNodePackageLabel(resolvedNode) && !collapsed ? (
                <div className="mt-0.5 truncate text-[11px] font-medium text-zinc-600">
                  {getGraphNodePackageLabel(resolvedNode)}
                </div>
              ) : null}
            </div>
          )}
          {collapsed && minimizedContent ? (
            <div
              data-slot="graph-node-minimized-content"
              data-graph-node-drag="none"
              className="min-w-0 shrink-0 select-text"
            >
              {minimizedContent}
            </div>
          ) : null}
          <div className="mt-0.5 flex shrink-0 items-center gap-1.5">
            {/* Contextual actions sit inward of the persistent category and status. */}
            {hasActions ? (
              <GraphNodeActions>
                {actions}
                {minimizable ? (
                  <GraphNodeMinimizeButton
                    node={resolvedNode}
                    minimized={collapsed}
                    onMinimizedChange={changeMinimized}
                  />
                ) : null}
                <GraphNodeMenu
                  node={resolvedNode}
                  items={menuItems}
                  label={menuLabel}
                  onItemSelect={onMenuItemSelect}
                />
              </GraphNodeActions>
            ) : null}
            {chip && !collapsed ? (
              <span
                data-slot="graph-node-category"
                className="rounded bg-white/70 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-zinc-600"
              >
                {chip}
              </span>
            ) : null}
            {statusTone !== "neutral" ? (
              <span
                aria-hidden="true"
                data-slot="graph-node-status-dot"
                data-tone={statusTone}
                className={cn(
                  "block h-2.5 w-2.5 rounded-full",
                  getGraphNodeToneDotClass(statusTone),
                )}
              />
            ) : null}
          </div>
        </div>
        {resolvedNode.description && !collapsed ? (
          <p className="mt-2 line-clamp-4 text-xs leading-5 text-zinc-600">
            {resolvedNode.description}
          </p>
        ) : null}
      </div>
      {body && bodyHeight > 0 && !collapsed ? (
        <GraphNodeBody height={bodyHeight}>{body}</GraphNodeBody>
      ) : null}
      {collapsed ? (
        <GraphNodeMinimizedPorts
          node={resolvedNode}
          geometry={geometry}
          inputDisabled={inputDisabled}
          outputDisabled={outputDisabled || readOnly}
          onInputClick={onInputClick}
          onOutputClick={onOutputClick}
          onInputPointerUp={onInputPointerUp}
          onOutputPointerDown={onOutputPointerDown}
          onOutputPointerUp={onOutputPointerUp}
          getInputAriaLabel={getInputAriaLabel}
          getOutputAriaLabel={getOutputAriaLabel}
          connectionTargets={connectionTargets}
        />
      ) : (
        <div
          data-slot="workflow-node-ports"
          data-graph-node-drag="handle"
          data-port-layout={portLayout}
          className={cn(
            "grid min-h-0 flex-1 gap-3 px-0 py-3 text-xs",
            !readOnly && "touch-none select-none",
            portLayout === "duplex" ? "grid-cols-2" : "grid-cols-1",
          )}
        >
          {portLayout !== "output-only" ? (
            <GraphNodePortColumn
              title="Inputs"
              direction="input"
              node={resolvedNode}
              ports={resolvedNode.inputs ?? []}
              disabled={inputDisabled}
              showHeader={showPortColumnHeaders}
              renderPortContent={renderPortContent}
              onClick={onInputClick}
              onPointerUp={onInputPointerUp}
              getAriaLabel={getInputAriaLabel}
              connectionTargets={connectionTargets?.input}
            />
          ) : null}
          {portLayout !== "input-only" ? (
            <GraphNodePortColumn
              title="Outputs"
              direction="output"
              node={resolvedNode}
              ports={resolvedNode.outputs ?? []}
              disabled={outputDisabled || readOnly}
              showHeader={showPortColumnHeaders}
              renderPortContent={renderPortContent}
              onClick={onOutputClick}
              onPointerDown={onOutputPointerDown}
              onPointerUp={onOutputPointerUp}
              getAriaLabel={getOutputAriaLabel}
              connectionTargets={connectionTargets?.output}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
