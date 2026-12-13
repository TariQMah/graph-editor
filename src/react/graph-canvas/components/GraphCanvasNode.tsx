"use client";

import { cn } from "@moritzbrantner/ui";
import * as React from "react";

import { GraphNode, getGraphNodeBodyHeight, getGraphNodeSize } from "../../nodes";
import { type GraphCanvasNodeProps, type GraphCanvasPort } from "../index-core";

export const GraphCanvasNode = React.memo(function GraphCanvasNode({
  node,
  selected,
  hidden,
  layer,
  readOnly,
  pendingConnection,
  inputsConnectable,
  showPortColumnHeaders = true,
  showNodeCategory = true,
  getNodeWidth,
  // Deprecated and ignored: minimized nodes are always one line (#48). Kept out of `props`.
  minimizedNodeLayout: _minimizedNodeLayout,
  renderNodeBody,
  getNodeBodyHeight,
  renderMinimizedNodeContent,
  renderPortContent,
  getNodeMenuItems,
  nodeMenuLabel,
  renderNodeTitle,
  renderNodeActions,
  connectionTargets,
  onNodeSelect,
  onNodeMinimizedChange,
  onStartConnection,
  onCompleteConnection,
  onInputPointerUp,
  onOutputPointerDown,
  onOutputPointerUp,
  onNodePointerDown,
  className,
  ...props
}: GraphCanvasNodeProps) {
  const nodeBodyHeight =
    renderNodeBody && getNodeBodyHeight
      ? (getNodeBodyHeight as (node: unknown) => number)
      : undefined;
  const nodeWidth = getNodeWidth as ((node: unknown) => number | undefined) | undefined;
  const layoutOptions = React.useMemo(
    () => ({
      showPortColumnHeaders,
      ...(nodeBodyHeight ? { nodeBodyHeight } : {}),
      ...(nodeWidth ? { nodeWidth } : {}),
    }),
    [nodeBodyHeight, nodeWidth, showPortColumnHeaders],
  );
  const nodeSize = getGraphNodeSize(node, layoutOptions);
  const bodyHeight = getGraphNodeBodyHeight(node, layoutOptions);
  // The canvas computes every geometry consumer from `node.minimized`, so the rendered node is
  // controlled by it too: GraphNode never collapses on its own state while edges, snapping and
  // bounds still assume the expanded geometry (#48).
  const renderedNode = React.useMemo(
    () => (node.minimized === undefined ? { ...node, minimized: false } : node),
    [node],
  );

  return (
    <div
      data-slot="workflow-builder-node"
      data-graph-node-drag="handle"
      data-node-id={node.id}
      data-selected={selected ? "true" : undefined}
      data-hidden={hidden ? "true" : undefined}
      data-status={node.status}
      aria-hidden={hidden ? true : undefined}
      className={cn(
        "absolute",
        !readOnly &&
          onOutputPointerDown &&
          "[&_[data-slot=workflow-node-port][data-port-direction=output]]:touch-none",
        className,
      )}
      style={{
        left: node.x,
        pointerEvents: hidden ? "none" : undefined,
        top: node.y,
        visibility: hidden ? "hidden" : undefined,
        width: nodeSize.width,
        height: nodeSize.height,
        zIndex: layer,
      }}
      onPointerDown={(event) => onNodePointerDown?.(event, node)}
      onMouseDown={(event) => onNodePointerDown?.(event, node)}
      {...props}
    >
      <GraphNode
        node={renderedNode}
        selected={selected}
        readOnly={readOnly}
        inputDisabled={readOnly || !(pendingConnection || inputsConnectable)}
        outputDisabled={readOnly}
        showPortColumnHeaders={showPortColumnHeaders}
        showCategory={showNodeCategory}
        nodeBodyHeight={nodeBodyHeight}
        nodeWidth={nodeWidth}
        body={
          renderNodeBody && bodyHeight > 0
            ? renderNodeBody({
                node,
                selected: !!selected,
                readOnly: !!readOnly,
                height: bodyHeight,
              })
            : undefined
        }
        minimizedContent={
          renderMinimizedNodeContent && node.minimized
            ? renderMinimizedNodeContent({
                node,
                selected: !!selected,
                readOnly: !!readOnly,
                height: 0,
              })
            : undefined
        }
        menuItems={getNodeMenuItems?.(node)}
        actions={renderNodeActions?.({
          node,
          selected: !!selected,
          readOnly: !!readOnly,
          height: 0,
        })}
        connectionTargets={connectionTargets}
        {...(nodeMenuLabel === undefined ? {} : { menuLabel: nodeMenuLabel })}
        titleContent={renderNodeTitle?.({
          node,
          selected: !!selected,
          readOnly: !!readOnly,
          height: 0,
        })}
        renderPortContent={
          renderPortContent
            ? (port, direction) =>
                renderPortContent({
                  node,
                  selected: !!selected,
                  readOnly: !!readOnly,
                  height: 0,
                  port: port as GraphCanvasPort,
                  direction,
                  connectionTarget: connectionTargets?.[direction]?.[port.id],
                })
            : undefined
        }
        onNodeSelect={() => onNodeSelect?.(node)}
        onMinimizedChange={
          onNodeMinimizedChange
            ? (_, minimized) => onNodeMinimizedChange(node.id, minimized)
            : undefined
        }
        onInputClick={(port) => onCompleteConnection?.(node.id, port.id)}
        onOutputClick={(port) => onStartConnection?.(node.id, port.id)}
        onInputPointerUp={(port, _, event) => onInputPointerUp?.(event, node.id, port.id)}
        onOutputPointerDown={(port, _, event) => onOutputPointerDown?.(event, node.id, port.id)}
        onOutputPointerUp={(port, _, event) => onOutputPointerUp?.(event, node.id, port.id)}
        getInputAriaLabel={(port) => `Connect to ${node.label} ${port.label}`}
        getOutputAriaLabel={(port) => `Start ${node.label} ${port.label}`}
      />
    </div>
  );
});
