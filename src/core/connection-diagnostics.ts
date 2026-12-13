import type { GraphEditorConnectionInvalidReason, GraphEditorConnectionValidity } from "./types";

/**
 * Default, domain-neutral explanation for each built-in connection rejection reason. Each phrase
 * completes "Cannot connect A to B: …", so hosts can localize by passing their own table.
 */
export const graphEditorConnectionRejectionReasonText: Readonly<
  Record<GraphEditorConnectionInvalidReason, string>
> = {
  cycle: "it would create a cycle",
  duplicate: "these ports are already connected",
  "input-occupied": "the input already has a connection",
  "kind-mismatch": "the port kinds do not match",
  "missing-node": "a node no longer exists",
  "missing-port": "a port no longer exists",
  "self-connection": "a node cannot connect to itself",
  "type-mismatch": "the port types are incompatible",
};

/** Explanation used when a rejection carries neither a host message nor a known reason. */
export const graphEditorConnectionRejectionFallbackText = "the connection is not allowed";

/**
 * Explains why a connection was rejected, without re-validating it.
 *
 * The validity comes from the authoritative checker (`validateGraphEditorConnection` or a host's
 * own). A host-supplied `message` wins and is returned verbatim (trimmed, without a trailing
 * period), so domain-specific details pass through without Graph Editor interpreting them.
 * Otherwise the built-in `reason` maps to `reasonText`. Returns `null` for a valid connection.
 */
export function describeGraphEditorConnectionRejection(
  validity: GraphEditorConnectionValidity,
  reasonText: Partial<Record<GraphEditorConnectionInvalidReason, string>> = {},
): string | null {
  if (validity.valid) {
    return null;
  }
  const hostMessage = typeof validity.message === "string" ? validity.message.trim() : "";
  const text =
    hostMessage ||
    (validity.reason
      ? (reasonText[validity.reason] ?? graphEditorConnectionRejectionReasonText[validity.reason])
      : undefined) ||
    graphEditorConnectionRejectionFallbackText;
  return text.replace(/\.+$/, "");
}
