import { useMemo, useState } from "react";
import type { CanvasBoardV1 } from "@yeisme/dsh-muweave-core/protocol";
import {
  exportCanvasMermaid,
  type CanvasEdge,
  type CanvasNode,
} from "@yeisme/dsh-muweave-core/client/spatial";

export function OutlineDrawer({
  open,
  nodes,
  edges,
  board,
  onClose,
  onFocus,
  placeholder = "搜索节点…",
}: {
  open: boolean;
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  board?: CanvasBoardV1 | null;
  onClose?: () => void;
  onFocus?: (id: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState("");
  const [mermaid, setMermaid] = useState<string | null>(null);
  const filtered = useMemo(
    () =>
      nodes.filter((node) =>
        (node.title + " " + node.id + " " + node.kind)
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [nodes, query],
  );
  const exportBoard: CanvasBoardV1 = board ?? {
    schema: "muweave.canvas-board.v1",
    workspaceId: "canvas",
    nodes: nodes.map(
      (node) =>
        ({
          id: node.id,
          kind:
            node.kind === "note"
              ? "note"
              : node.kind === "master"
                ? "asset"
                : node.kind === "shot"
                  ? "shot"
                  : "scene",
          title: node.title,
          subtitle: node.subtitle,
          x: node.pinned?.x ?? 0,
          y: node.pinned?.y ?? 0,
        }) as CanvasBoardV1["nodes"][number],
    ),
    edges: edges
      .filter((edge) => edge.source === "board")
      .map((edge) => ({
        id: edge.id,
        from: edge.from,
        to: edge.to,
        kind: "flow",
        ...(edge.label ? { label: edge.label } : {}),
      })),
    viewport: { x: 0, y: 0, zoom: 1 },
    revision: "0",
    updatedAt: "",
  };
  if (!open) return null;
  return (
    <aside className="mw-cstudio-outline" data-canvas-outline="true">
      <div className="mw-cstudio-outline-head">
        <strong>大纲</strong>
        <button type="button" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <section>
        <h3>节点</h3>
        <ul>
          {filtered.map((node) => (
            <li key={node.id}>
              <button type="button" onClick={() => onFocus?.(node.id)}>
                {node.title}
                <small>{node.kind}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>连线</h3>
        <ul>
          {edges.map((edge) => (
            <li key={edge.id}>
              <button type="button" onClick={() => onFocus?.(edge.from)}>
                {edge.from} → {edge.to}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <button
        type="button"
        data-canvas-mermaid="true"
        onClick={() => setMermaid(exportCanvasMermaid(exportBoard))}
      >
        导出 Mermaid
      </button>
      {mermaid !== null ? (
        <pre data-canvas-mermaid-output="true">{mermaid}</pre>
      ) : null}
    </aside>
  );
}
