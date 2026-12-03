import {
  buildProductionIndex,
  type BundleReadModel,
  type ProductionIndex,
} from "@yeisme/dsh-muweave-core/projections";
import type { CanvasBoardV1 } from "@yeisme/dsh-muweave-core/protocol";
import {
  clusterNodes,
  deriveCanvasEdges,
  type CanvasEdge,
  type CanvasNode,
  type ClusterBy,
} from "@yeisme/dsh-muweave-core/client/spatial";
import type { LinkedMediaRef } from "@yeisme/dsh-muweave-core/client";
import type {
  MuweaveElementSummaryV1,
  MuweaveElementV1,
} from "@yeisme/muweave-bundle/consumer";

export interface StoryFlowInput {
  production?: ProductionIndex;
  index?: ProductionIndex;
  bundle?: BundleReadModel | null;
  jobs?: readonly unknown[];
  bible?: ProductionIndex["bible"];
  board?: CanvasBoardV1 | null;
  elements?: readonly (MuweaveElementSummaryV1 | MuweaveElementV1)[];
  reviews?: Record<string, { status?: string; note?: string; tags?: string[] }>;
}

export interface StoryFlowResult {
  mode: "story_flow";
  nodes: readonly CanvasNode[];
  edges: readonly CanvasEdge[];
  index: ProductionIndex;
  mediaRevision?: number;
}

export interface ReferenceWallResult {
  mode: "reference_wall";
  nodes: readonly CanvasNode[];
  clusters: ReturnType<typeof clusterNodes>;
  clusterBy: ClusterBy;
}

type Payload = Record<string, unknown>;

function payloadOf(
  element: MuweaveElementSummaryV1 | MuweaveElementV1,
): Payload {
  return "payload" in element &&
    element.payload &&
    typeof element.payload === "object"
    ? (element.payload as Payload)
    : {};
}
function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function linkedMedia(value: unknown): LinkedMediaRef[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is LinkedMediaRef =>
    Boolean(
      item &&
        typeof item === "object" &&
        typeof (item as Record<string, unknown>).role === "string",
    ),
  );
}
function asProduction(input: StoryFlowInput): ProductionIndex {
  if (input.production) return input.production;
  if (input.index) return input.index;
  return buildProductionIndex({
    bundle: input.bundle ?? null,
    jobs: (input.jobs ?? []) as never,
    bible: input.bible ?? undefined,
  });
}
function baseNode(
  kind: "master" | "shot" | "scene_frame",
  id: string,
  title: string,
  data: Payload,
  extra: Partial<CanvasNode> = {},
): CanvasNode {
  return {
    id,
    kind,
    title,
    subtitle: stringValue(data.subtitle),
    aspectRatio:
      typeof data.aspectRatio === "number" && data.aspectRatio > 0
        ? data.aspectRatio
        : 0.75,
    agentRef: {
      elementId: stringValue(data.elementId) ?? id,
      owner: "muweave",
      sourceRef: stringValue(data.sourceRef) ?? id,
      title,
    },
    data,
    ...extra,
  } as CanvasNode;
}
function boardNodeToCanvas(node: CanvasBoardV1["nodes"][number]): CanvasNode {
  const isNote = node.kind === "note";
  const kind = isNote
    ? "note"
    : node.kind === "asset"
      ? "media"
      : node.kind === "character" || node.kind === "prop"
        ? "master"
        : node.kind === "scene"
          ? "scene_frame"
          : "shot";
  return {
    id: node.id,
    kind,
    title: node.title,
    subtitle: node.subtitle,
    noteText: isNote ? node.subtitle : undefined,
    aspectRatio: node.width && node.height ? node.width / node.height : 0.75,
    ...(isNote
      ? {}
      : {
          agentRef: {
            elementId: node.elementId ?? node.id,
            owner: "muweave",
            sourceRef: node.refId ?? node.id,
            title: node.title,
          },
        }),
    ...(node.x !== undefined && node.y !== undefined
      ? {
          pinned: {
            x: node.x,
            y: node.y,
            width: node.width ?? 220,
            height: node.height ?? 160,
          },
        }
      : {}),
    data: node,
  } as CanvasNode;
}
function sceneRefs(
  index: ProductionIndex,
  elements: readonly (MuweaveElementSummaryV1 | MuweaveElementV1)[],
): string[] {
  const refs = new Set<string>();
  for (const episode of index.episodes)
    for (const sceneRef of episode.sceneRefs) refs.add(sceneRef);
  for (const shot of index.shotsInOrder)
    if (shot.sceneRef) refs.add(shot.sceneRef);
  for (const element of elements)
    if (element.kind === "script.scene_card") {
      const ref =
        stringValue(element.sceneRef) ??
        stringValue(payloadOf(element).sceneRef) ??
        stringValue(element.sourceRef);
      if (ref) refs.add(ref);
    }
  return [...refs].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function deriveStoryFlow(input: StoryFlowInput): StoryFlowResult {
  const index = asProduction(input);
  const elements =
    input.elements ??
    input.bundle?.elements ??
    input.bundle?.index?.elements ??
    [];
  const nodes: CanvasNode[] = [];
  const assets = [...index.assets].sort((a, b) =>
    a.assetRef.localeCompare(b.assetRef),
  );
  for (const asset of assets)
    nodes.push(
      baseNode(
        "master",
        "master:" + asset.assetRef,
        asset.assetRef,
        {
          kind: asset.kind,
          elementId: asset.elementId,
          aspectRatio: asset.aspectRatio,
          score: asset.score,
          characterRefs: [asset.assetRef],
        },
        {
          laneId: "masters",
          dominantTone: index.measuredTones?.get(asset.assetRef),
        },
      ),
    );
  for (const character of index.bible?.characterAnchors ?? [])
    if (!nodes.some((node) => node.id === "master:" + character.name))
      nodes.push(
        baseNode(
          "master",
          "master:" + character.name,
          character.name,
          {
            kind: "character",
            characterRefs: [character.name],
            subtitle: character.roleRef ?? character.wardrobe,
          },
          { laneId: "masters" },
        ),
      );
  if (index.bible)
    nodes.push(
      baseNode(
        "master",
        "master:continuity-bible",
        "Continuity Bible",
        {
          kind: "continuity",
          subtitle: index.bible.visualGrammar.styleDirective,
        },
        { laneId: "masters" },
      ),
    );

  const sceneElements = new Map<
    string,
    MuweaveElementSummaryV1 | MuweaveElementV1
  >();
  for (const element of elements)
    if (element.kind === "script.scene_card") {
      const ref =
        stringValue(element.sceneRef) ??
        stringValue(payloadOf(element).sceneRef) ??
        stringValue(element.sourceRef);
      if (ref) sceneElements.set(ref, element);
    }
  const rowsByScene = new Map<string, Payload[]>();
  for (const element of elements) {
    if (element.kind !== "drama.storyboard_table") continue;
    const payload = payloadOf(element);
    for (const raw of Array.isArray(payload.rows) ? payload.rows : []) {
      if (!raw || typeof raw !== "object") continue;
      const row = raw as Payload;
      const sceneRef = stringValue(row.sceneRef) ?? stringValue(row.scene_ref);
      if (!sceneRef) continue;
      const rows = rowsByScene.get(sceneRef) ?? [];
      rows.push({
        ...row,
        episodeRef:
          row.episodeRef ??
          row.episode_ref ??
          element.episodeRef ??
          element.sourceRef,
      });
      rowsByScene.set(sceneRef, rows);
    }
  }
  for (const sceneRef of sceneRefs(index, elements)) {
    const scene = sceneElements.get(sceneRef);
    const scenePayload = scene ? payloadOf(scene) : {};
    nodes.push(
      baseNode(
        "scene_frame",
        "scene:" + sceneRef,
        scene?.title ?? sceneRef,
        {
          sceneRef,
          episodeRef:
            stringValue(scene?.episodeRef) ??
            stringValue(scenePayload.episodeRef),
          goal: stringValue(scenePayload.goal) ?? "",
          obstacle: stringValue(scenePayload.obstacle) ?? "",
          turn: stringValue(scenePayload.turn) ?? "",
          dialogue:
            stringValue(scenePayload.dialogue) ??
            stringValue(scenePayload.lines) ??
            "",
          subtitle: "场次卡",
        },
        { laneId: sceneRef, sceneRef, frameId: "frame:" + sceneRef },
      ),
    );
    const rows = [...(rowsByScene.get(sceneRef) ?? [])].sort(
      (a, b) => Number(a.order ?? 0) - Number(b.order ?? 0),
    );
    for (const row of rows) {
      const shotRef = stringValue(row.shotRef) ?? stringValue(row.shot_ref);
      if (!shotRef) continue;
      const media = linkedMedia(row.linkedMedia ?? row.linked_media);
      const review = input.reviews?.[shotRef];
      const cells =
        row.cells && typeof row.cells === "object"
          ? (row.cells as Payload)
          : {};
      nodes.push(
        baseNode(
          "shot",
          "shot:" + shotRef,
          shotRef,
          {
            shotRef,
            episodeRef: stringValue(row.episodeRef),
            sceneRef,
            shotIndex: Number(row.order ?? 0),
            plannedDurationMicros: Number(
              row.plannedDurationMicros ?? row.planned_duration_micros ?? 0,
            ),
            cells,
            restrictedFields: Array.isArray(row.restrictedFields)
              ? row.restrictedFields.filter((v): v is string => typeof v === "string")
              : [],
            description:
              stringValue(row.description) ??
              stringValue(cells.description) ??
              stringValue(cells.visual) ??
              "",
            linkedMedia: media,
            media,
            review: review?.status ?? "draft",
            reviewNote: review?.note,
            readiness: new Set(media.map((item) => item.role)).size,
            aspectRatio: 0.75,
          },
          { laneId: sceneRef, sceneRef, shotIndex: Number(row.order ?? 0) },
        ),
      );
    }
  }
  for (const node of input.board?.nodes ?? []) {
    const converted = boardNodeToCanvas(node);
    const indexOfExisting = nodes.findIndex((item) => item.id === converted.id);
    if (indexOfExisting >= 0)
      nodes[indexOfExisting] = {
        ...nodes[indexOfExisting],
        pinned: converted.pinned,
      } as CanvasNode;
    else nodes.push(converted);
  }
  const boardEdges: CanvasEdge[] = (input.board?.edges ?? []).map((edge) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    kind: "relation",
    source: "board",
    ...(edge.label ? { label: edge.label } : {}),
  }));
  return {
    mode: "story_flow",
    nodes,
    edges: deriveCanvasEdges(index, boardEdges, {
      selectedMasterRefs: new Set(assets.map((asset) => asset.assetRef)),
    }),
    index,
    mediaRevision:
      Number(input.bundle?.manifest?.revision ?? input.bundle?.revision ?? 0) ||
      undefined,
  };
}

export function deriveReferenceWall(
  input: StoryFlowInput & { clusterBy?: ClusterBy },
): ReferenceWallResult {
  const index = asProduction(input);
  const elements =
    input.elements ??
    input.bundle?.elements ??
    input.bundle?.index?.elements ??
    [];
  const nodes: CanvasNode[] = [];
  for (const asset of index.assets)
    nodes.push(
      baseNode(
        "master",
        "master:" + asset.assetRef,
        asset.assetRef,
        {
          elementId: asset.elementId,
          artifactId: asset.artifactId,
          score: asset.score,
          characterRefs: [asset.assetRef],
          aspectRatio: asset.aspectRatio,
        },
        { dominantTone: index.measuredTones?.get(asset.assetRef) },
      ),
    );
  for (const element of elements) {
    if (!element || typeof element.kind !== "string") continue;
    const id = "element:" + element.elementId;
    if (nodes.some((item) => item.id === id)) continue;
    const kind = element.kind.includes("master")
      ? "master"
      : element.kind.includes("storyboard")
        ? "shot"
        : "media";
    nodes.push({
      id,
      kind,
      title: element.title,
      subtitle: element.subtitle,
      aspectRatio: element.mediaBlobs?.[0]?.aspectRatio ?? 0.75,
      sha256: element.mediaBlobs?.[0]?.blobDigest,
      dominantTone: element.mediaBlobs?.[0]?.dominantTone,
      badgeLabel: element.role ?? element.kind,
      agentRef: {
        elementId: element.elementId,
        owner: element.sourceOwner,
        sourceRef: element.sourceRef,
        title: element.title,
      },
      data: element,
    } as CanvasNode);
  }
  const clusterBy = input.clusterBy ?? "none";
  const clusters = clusterNodes(nodes, clusterBy);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const ordered = clusters.order.flatMap((id) =>
    byId.has(id) ? [byId.get(id)!] : [],
  );
  return { mode: "reference_wall", nodes: ordered, clusters, clusterBy };
}
