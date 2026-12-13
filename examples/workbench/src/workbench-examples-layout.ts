import type { WorkbenchExampleDefinition } from "./workbench-example-types";
import { document, edge, node, port } from "./workbench-builders";
import { workflowNodeTemplates } from "./workbench-node-templates";

const payloadIn = [port("input", "Payload", "payload")];
const payloadOut = [port("output", "Payload", "payload")];

/**
 * A deliberately untidy graph for the pinned, group-aware layout: auto layout keeps the pinned
 * nodes in place and the enrichment group together, and arranging a selection leaves every other
 * node where it is.
 */
export const workbenchLayoutExamples: WorkbenchExampleDefinition[] = [
  {
    id: "pinned-group-layout",
    label: "Pinned group layout",
    category: "Layout",
    description:
      "Auto layout keeps pinned nodes in place and grouped nodes together; select nodes to arrange only them.",
    tags: ["layout", "pinned", "groups"],
    nodeTemplates: workflowNodeTemplates,
    layoutOptions: { pinnedNodeIds: ["orders-feed", "fulfil-order"] },
    document: {
      ...document(
        [
          node("orders-feed", "Orders feed", "Incoming order events", "trigger", 40, 200, {
            eyebrow: "Pinned",
            tone: "info",
            outputs: payloadOut,
            data: { owner: "Commerce" },
          }),
          node("validate-order", "Validate order", "Schema and totals", "action", 520, 420, {
            inputs: payloadIn,
            outputs: payloadOut,
            data: { owner: "Commerce" },
          }),
          node("geo-lookup", "Geo lookup", "Resolve shipping region", "action", 120, 520, {
            inputs: payloadIn,
            outputs: payloadOut,
            data: { owner: "Platform" },
          }),
          node("fraud-score", "Fraud score", "Score payment risk", "action", 860, 40, {
            inputs: payloadIn,
            outputs: payloadOut,
            data: { owner: "Risk" },
          }),
          node("merge-signals", "Merge signals", "Combine enrichment", "transform", 420, 60, {
            inputs: payloadIn,
            outputs: payloadOut,
            data: { owner: "Platform" },
          }),
          node("route-order", "Route order", "Approve or hold", "decision", 900, 480, {
            tone: "warning",
            inputs: payloadIn,
            outputs: [port("approved", "Approved", "payload"), port("held", "Held", "payload")],
            data: { owner: "Risk" },
          }),
          node("fulfil-order", "Fulfil order", "Create shipment", "output", 2310, 340, {
            eyebrow: "Pinned",
            tone: "success",
            inputs: payloadIn,
            data: { owner: "Logistics" },
          }),
          node("review-queue", "Review queue", "Manual risk review", "review", 1300, 600, {
            inputs: payloadIn,
            data: { owner: "Risk" },
          }),
        ],
        [
          edge("orders-feed", "output", "validate-order", "input"),
          edge("validate-order", "output", "geo-lookup", "input"),
          edge("validate-order", "output", "fraud-score", "input"),
          edge("geo-lookup", "output", "merge-signals", "input"),
          edge("fraud-score", "output", "merge-signals", "input"),
          edge("merge-signals", "output", "route-order", "input"),
          edge("route-order", "approved", "fulfil-order", "input", "approved"),
          edge("route-order", "held", "review-queue", "input", "held"),
        ],
      ),
      groups: [
        {
          id: "enrichment",
          label: "Enrichment",
          nodeIds: ["geo-lookup", "fraud-score", "merge-signals"],
        },
      ],
    },
  },
];
