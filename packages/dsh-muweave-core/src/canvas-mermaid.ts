import type { CanvasBoardV1 } from "./protocol";

function mermaidSafeId(raw: string): string {
  return "n_" + raw.replace(/[^a-zA-Z0-9_]/g, "_");
}
function mermaidSafeLabel(raw: string): string {
  return raw
    .replace(/[\r\n]+/g, " ")
    .replace(/"/g, "'")
    .trim();
}
export function exportCanvasMermaid(board: CanvasBoardV1): string {
  const lines = ["flowchart LR"];
  for (const node of board.nodes)
    lines.push(
      "  " +
        mermaidSafeId(node.id) +
        '["' +
        mermaidSafeLabel("[" + node.kind + "] " + node.title) +
        '"]',
    );
  for (const edge of board.edges)
    lines.push(
      edge.label
        ? "  " +
            mermaidSafeId(edge.from) +
            ' -->|"' +
            mermaidSafeLabel(edge.label) +
            '"| ' +
            mermaidSafeId(edge.to)
        : "  " + mermaidSafeId(edge.from) + " --> " + mermaidSafeId(edge.to),
    );
  return lines.join("\n") + "\n";
}
