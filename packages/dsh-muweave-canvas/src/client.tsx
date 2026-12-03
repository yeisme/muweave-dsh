import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CompanionList,
  Poster,
  SHOT_MEDIA_ROLE_LIST,
  ShotGenerateButton,
  ShotMedia,
  StatusTag,
  WorkspaceShell,
  consumePendingFocusRef,
  navigateToTheaterRoom,
  openGeneration,
  registerMuweaveCreatorPlugin,
  shotDescription,
  shotReadinessSummary,
  stageAgentRefsToFloatingAgent,
  useGenerationStore,
  useOptionalMuweaveSurface,
  usePendingFocusRef,
  type CanvasBoardV1,
  type DshClientContextLike,
  type MuweaveElementSummaryV1,
  type MuweaveElementV1,
  type MuweaveRpcClient,
  type MuweaveTranslator,
  type ProductionAnchorV1,
  type ShotReviewRecordV1,
  type WorkspaceNotice,
  type BundleReadModel,
} from "@yeisme/dsh-muweave-core/client";
import { buildProductionIndex } from "@yeisme/dsh-muweave-core/projections";
import {
  SpatialCanvas,
  createPinnedLayoutEngine,
  lanesLayoutEngine,
  radialLayoutEngine,
  type CanvasEdge,
  type CanvasNode,
  type ClusterBy,
  type SpatialCanvasItem,
  type SpatialRect,
} from "@yeisme/dsh-muweave-core/client/spatial";
import { CANVAS_CSS_CHUNK } from "@yeisme/dsh-muweave-core/client/styles/canvas.css";
import { SPATIAL_CSS_CHUNK } from "@yeisme/dsh-muweave-core/client/styles/spatial.css";
import { OutlineDrawer } from "./outline-drawer";
import { deriveReferenceWall, deriveStoryFlow } from "./story-flow";

export const name = "@yeisme/dsh-muweave-canvas";
export const inject: readonly string[] = [
  "slots",
  "locale",
  "sidebarRightTabs",
];
export const CANVAS_PANEL_ID = "muweave-canvas";
export const CANVAS_COMPANION_ID = "muweave-canvas/companion";
export const CANVAS_LOCALE_NS = "muweaveCanvas";

const clusterLabels = {
  zh: { cluster: "聚类方式", none: "不聚类", hue: "按色相", score: "按评分", character: "按角色" },
  en: { cluster: "Cluster", none: "None", hue: "By Hue", score: "By Score", character: "By Character" },
};

const zh = {
  panelTitle: "空间画布",
  roomTitle: "创作画布",
  companionTitle: "画布节点与连线",
  wall: "参考墙",
  flow: "分镜故事流",
  wallRoomTitle: "参考墙",
  flowRoomTitle: "分镜故事流",
  outline: "大纲",
  save: "保存",
  reset: "重置",
  addNote: "添加便签",
  connect: "连线",
  sync: "同步 .muweave/",
  syncRequired: "媒体已更新，需要同步 .muweave/。",
  flowSyncRequired: "媒体已更新，需要同步 .muweave/。",
  openDrama: "进入分镜台预演",
  generate: "为此镜出图",
  scenes: "场次",
  shots: "镜头",
  imaged: "已出图",
  flowScenes: "场次",
  flowShots: "镜头",
  flowImaged: "已出图",
  notePlaceholder: "输入便签内容",
  saveNote: "保存便签",
  noteTooLong: "便签内容超过 UTF-8 2048 字节。",
  conflict: "画布版本冲突，请重新加载。",
};
const en: Record<keyof typeof zh, string> = {
  panelTitle: "Spatial Canvas",
  roomTitle: "Canvas",
  companionTitle: "Canvas Nodes & Edges",
  wall: "Reference Wall",
  flow: "Story Flow",
  wallRoomTitle: "Reference Wall",
  flowRoomTitle: "Story Flow",
  outline: "Outline",
  save: "Save",
  reset: "Reset",
  addNote: "Add note",
  connect: "Connect",
  sync: "Sync .muweave/",
  syncRequired: "Media changed. Sync .muweave/.",
  flowSyncRequired: "Media changed. Sync .muweave/.",
  openDrama: "Open Drama Studio",
  generate: "Generate shot",
  scenes: "scenes",
  shots: "shots",
  imaged: "imaged",
  flowScenes: "scenes",
  flowShots: "shots",
  flowImaged: "imaged",
  notePlaceholder: "Write a note",
  saveNote: "Save note",
  noteTooLong: "The note exceeds 2048 UTF-8 bytes.",
  conflict: "Canvas revision conflict. Reload before saving.",
};

export function CanvasIcon({
  size = 16,
  active = false,
}: {
  size?: number;
  active?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      data-active={active ? "true" : "false"}
    >
      <rect x="2" y="2" width="5" height="5" rx="1" stroke="currentColor" />
      <rect x="9" y="2" width="5" height="5" rx="1" stroke="currentColor" />
      <rect x="5.5" y="9" width="5" height="5" rx="1" stroke="currentColor" />
      <path d="M7 4.5h2M4.5 7v2h3M11.5 7v2h-3" stroke="currentColor" />
    </svg>
  );
}

interface HydratedData {
  elements: Array<MuweaveElementSummaryV1 | MuweaveElementV1>;
  reviews: Record<string, ShotReviewRecordV1>;
  bible: unknown;
  revision: number;
}

async function loadCanvasData(rpc: MuweaveRpcClient): Promise<HydratedData> {
  const kinds = [
    "script.scene_card",
    "drama.storyboard_table",
    "eikona.master_binding",
    "eikona.candidate_group",
    "script.timeline",
    "drama.asset_readiness",
  ];
  const lists = await Promise.all(
    kinds.map((kind) =>
      rpc.call<{ elements?: MuweaveElementSummaryV1[]; revision?: number }>(
        "bundle.elements.list",
        { kind },
      ),
    ),
  );
  const rawSummaries = lists.flatMap((result, index) =>
    result.ok && Array.isArray(result.data.elements)
      ? result.data.elements.map((element) => ({
          ...element,
          kind: element.kind ?? kinds[index],
        }))
      : [],
  );
  const summaryMap = new Map<string, (typeof rawSummaries)[number]>();
  for (const element of rawSummaries) {
    if (!summaryMap.has(element.elementId)) summaryMap.set(element.elementId, element);
  }
  const summaries = [...summaryMap.values()];
  const revision = lists.reduce(
    (max, result) =>
      result.ok ? Math.max(max, Number(result.data.revision ?? 0)) : max,
    0,
  );
  const needsPayload = summaries.filter((element) =>
    [
      "script.scene_card",
      "drama.storyboard_table",
      "eikona.master_binding",
      "eikona.candidate_group",
    ].includes(element.kind),
  );
  const [details, bibleRes, reviewsRes] = await Promise.all([
    Promise.all(
      needsPayload.map(async (element) => {
        const result = await rpc.call<{ element?: MuweaveElementV1 }>(
          "bundle.element.get",
          { elementId: element.elementId },
        );
        return result.ok && result.data?.element
          ? result.data.element
          : undefined;
      }),
    ),
    rpc.call<{ bible?: unknown }>("project.bible.get", {}),
    rpc.call<{ reviews?: ShotReviewRecordV1[] }>("drama.shot.review.list", {}),
  ]);
  const byId = new Map(
    details.filter(Boolean).map((element) => [element!.elementId, element!]),
  );
  const reviews: Record<string, ShotReviewRecordV1> = {};
  for (const review of reviewsRes.ok ? (reviewsRes.data?.reviews ?? []) : [])
    reviews[review.shotRef] = review;
  return {
    elements: summaries.map((element) => {
      const detail = byId.get(element.elementId);
      return detail
        ? {
            ...element,
            ...detail,
            kind: detail.kind ?? element.kind,
            sceneRef: detail.sceneRef ?? element.sceneRef,
            episodeRef: detail.episodeRef ?? element.episodeRef,
          }
        : element;
    }),
    reviews,
    bible: bibleRes.ok ? (bibleRes.data?.bible ?? null) : null,
    revision,
  };
}

function boardNodes(board: CanvasBoardV1 | null): CanvasNode[] {
  return (board?.nodes ?? []).map((node) => {
    const isNote = node.kind === "note";
    const kind = isNote
      ? "note"
      : node.kind === "asset"
        ? "media"
        : node.kind === "scene"
          ? "scene_frame"
          : node.kind === "shot"
            ? "shot"
            : "master";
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
  });
}

function toBoardNodes(
  nodes: readonly CanvasNode[],
  current: CanvasBoardV1,
): CanvasBoardV1["nodes"] {
  return nodes.map((node) => {
    const previous = current.nodes.find((item) => item.id === node.id);
    const rect = node.pinned;
    const kind =
      node.kind === "note"
        ? "note"
        : node.kind === "scene_frame"
          ? "scene"
          : node.kind === "shot"
            ? "shot"
            : "asset";
    return {
      ...(previous ?? {}),
      id: node.id,
      kind,
      title: node.title,
      subtitle: node.noteText ?? node.subtitle,
      ...(rect
        ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        : {}),
    } as CanvasBoardV1["nodes"][number];
  });
}

function findCanvasNodeId(nodes: readonly CanvasNode[], candidates: readonly (string | undefined)[]): string | undefined {
  const keys = candidates.filter((v): v is string => typeof v === "string" && v.length > 0);
  if (keys.length === 0) return undefined;
  for (const key of keys) {
    const exact = nodes.find((n) => n.id === key);
    if (exact) return exact.id;
    const byMeta = nodes.find((n) => {
      const data = (n.data ?? {}) as Record<string, unknown>;
      return (
        n.agentRef?.elementId === key ||
        n.agentRef?.sourceRef === key ||
        data.shotRef === key ||
        data.assetRef === key ||
        data.sceneRef === key ||
        n.id === `shot:${key}` ||
        n.id === `master:${key}` ||
        n.id === `scene:${key}` ||
        n.id === `element:${key}`
      );
    });
    if (byMeta) return byMeta.id;
  }
  return undefined;
}

export function CanvasMainPage({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient;
  t: (key: string) => string;
  coreT: MuweaveTranslator;
}) {
  const generation = useGenerationStore();
  const lang = coreT("langCode") === "en" ? "en" : "zh";
  const surface = useOptionalMuweaveSurface();
  const pendingFocus = usePendingFocusRef();
  const [stageTab, setStageTab] = useState<"wall" | "flow">("wall");
  const [wallSelectedIds, setWallSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [flowSelectedIds, setFlowSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [focusItemId, setFocusItemId] = useState<string | undefined>(undefined);
  const [board, setBoard] = useState<CanvasBoardV1 | null>(null);
  const [data, setData] = useState<HydratedData>({
    elements: [],
    reviews: {},
    bible: null,
    revision: 0,
  });
  const [clusterBy, setClusterBy] = useState<ClusterBy>("none");
  const [revision, setRevision] = useState("0");
  const [notice, setNotice] = useState<WorkspaceNotice | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteEditing, setNoteEditing] = useState(false);
  const [connectMode, setConnectMode] = useState(false);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<{
    nonce: number;
    mediaRevision?: number;
  }>({
    nonce: 0,
    mediaRevision: undefined,
  });
  const [reload, setReload] = useState(0);

  const load = useCallback(async () => {
    const [nextBoard, nextData] = await Promise.all([
      rpc.call<any>("canvas.board.get", {}),
      loadCanvasData(rpc),
    ]);
    if (nextBoard.ok) {
      const value = nextBoard.data?.board ?? nextBoard.data;
      if (value) {
        setBoard(value);
        setRevision(String(value.revision ?? "0"));
      }
    }
    setData(nextData);
  }, [rpc]);
  useEffect(() => {
    void load();
  }, [load, reload]);

  const bundle: BundleReadModel = useMemo(
    () => ({
      elements: data.elements,
      revision: data.revision,
      bound: data.elements.length > 0,
    }),
    [data],
  );
  const production = useMemo(
    () =>
      buildProductionIndex({ bundle, jobs: [], bible: data.bible as never }),
    [bundle, data.bible],
  );
  const flow = useMemo(
    () =>
      deriveStoryFlow({
        production,
        board,
        elements: data.elements,
        reviews: data.reviews,
      }),
    [production, board, data.elements, data.reviews],
  );
  const wall = useMemo(
    () =>
      deriveReferenceWall({ production, elements: data.elements, clusterBy }),
    [production, data.elements, clusterBy],
  );
  const wallCards = useMemo(() => wall.nodes.map((node) =>
    node.sha256 ? node : { ...node, aspectRatio: 2 },
  ), [wall.nodes]);
  const syncRequired = Boolean(
    generation.mediaRevision &&
      (generation.nonce !== lastSync.nonce ||
        generation.mediaRevision !== lastSync.mediaRevision),
  );
  const sceneCount = flow.nodes.filter(
    (node) => node.kind === "scene_frame",
  ).length;
  const shots = flow.nodes.filter((node) => node.kind === "shot");
  const currentBoard = board ?? {
    schema: "muweave.canvas-board.v1",
    workspaceId: "canvas",
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    revision: "0",
    updatedAt: "",
  };

  const save = async (nodes = flow.nodes, edges = flow.edges) => {
    const result = await rpc.call<any>("canvas.board.save", {
      expectedRevision: revision,
      nodes: toBoardNodes(nodes, currentBoard),
      edges: edges
        .filter((edge) => edge.source === "board")
        .map((edge) => ({
          id: edge.id,
          from: edge.from,
          to: edge.to,
          kind: "flow",
          ...(edge.label ? { label: edge.label } : {}),
        })),
      viewport: currentBoard.viewport,
    });
    if (!result.ok) {
      setNotice({
        tone: "warn",
        text:
          result.error?.code === "muweave/canvas_revision_conflict"
            ? t("conflict")
            : String(result.error?.message ?? "保存失败"),
      });
      return;
    }
    const value = result.data?.board ?? result.data;
    setBoard(value);
    setRevision(String(value.revision));
    setNotice({ tone: "ok", text: "画布已保存" });
  };
  const addNote = () => {
    const bytes = new TextEncoder().encode(noteText).byteLength;
    if (!noteText.trim() || bytes > 2048) {
      setNotice({ tone: "warn", text: t("noteTooLong") });
      return;
    }
    const node: CanvasNode = {
      id: "note:" + Date.now(),
      kind: "note",
      title: noteText.slice(0, 40),
      subtitle: noteText,
      noteText,
      aspectRatio: 1.2,
      data: {},
    };
    void save([...flow.nodes, node]);
    setNoteText("");
    setNoteEditing(false);
  };
  const connectNode = (node: CanvasNode) => {
    if (!connectMode) return;
    if (!connectFrom) {
      setConnectFrom(node.id);
      return;
    }
    if (connectFrom === node.id) return;
    const edge: CanvasEdge = {
      id: "board:" + connectFrom + ":" + node.id,
      from: connectFrom,
      to: node.id,
      kind: "relation",
      source: "board",
      label: "relation",
    };
    void save(flow.nodes, [...flow.edges, edge]);
    setConnectFrom(null);
    setConnectMode(false);
  };
  const handleSynced = useCallback(() => {
    setLastSync({
      nonce: generation.nonce,
      mediaRevision: generation.mediaRevision,
    });
    setReload((value) => value + 1);
  }, [generation.mediaRevision, generation.nonce]);

  const fallbackEpisodeRef = useMemo(() => {
    const sb = data.elements.find((e) => e.kind === "drama.storyboard_table");
    return sb?.episodeRef || sb?.sourceRef || flow.index.episodes[0]?.episodeRef || "";
  }, [data.elements, flow.index.episodes]);

  const stageCanvasRefs = useCallback(
    (picked: readonly { agentRef?: CanvasNode["agentRef"] }[], modeTag: "reference_wall" | "story_flow") => {
      const refs = picked
        .map((item) => item.agentRef)
        .filter((ref): ref is NonNullable<CanvasNode["agentRef"]> => Boolean(ref));
      if (refs.length === 0) return;
      const episodeTag = fallbackEpisodeRef ? ` · ${fallbackEpisodeRef}` : "";
      const header = `MuWeave 画布选区（${refs.length} 项 · ${modeTag}${episodeTag}）`;
      if (surface) {
        surface.stageRefs(refs, { header });
      } else {
        stageAgentRefsToFloatingAgent(refs, { lang: coreT("langCode") === "en" ? "en" : "zh" });
      }
    },
    [coreT, fallbackEpisodeRef, surface],
  );

  const handleBatchEstimate = useCallback(
    (sourceNodes: readonly CanvasNode[], ids: readonly string[]) => {
      const selectedSet = new Set(ids);
      const anchors: ProductionAnchorV1[] = [];
      for (const node of sourceNodes) {
        if (!selectedSet.has(node.id)) continue;
        const payload = (node.data ?? {}) as Record<string, unknown>;
        const ep =
          (typeof payload.episodeRef === "string" && payload.episodeRef) ||
          fallbackEpisodeRef ||
          undefined;
        const sc =
          (typeof node.sceneRef === "string" && node.sceneRef) ||
          (typeof payload.sceneRef === "string" && payload.sceneRef) ||
          undefined;
        if (node.kind === "shot") {
          const shotRef =
            (typeof payload.shotRef === "string" && payload.shotRef) ||
            node.id.replace(/^shot:/, "");
          anchors.push({ ...(ep ? { episodeRef: ep } : {}), ...(sc ? { sceneRef: sc } : {}), shotRef });
        } else if (node.kind === "master" || node.kind === "media") {
          const assetRef =
            (typeof payload.assetRef === "string" && payload.assetRef) ||
            node.agentRef?.sourceRef ||
            node.id.replace(/^(?:master|element):/, "");
          anchors.push({ ...(ep ? { episodeRef: ep } : {}), ...(sc ? { sceneRef: sc } : {}), characterRefs: [assetRef] });
        } else if (node.kind === "scene_frame" && sc) {
          anchors.push({ ...(ep ? { episodeRef: ep } : {}), sceneRef: sc });
        }
      }
      openGeneration({
        capabilityId: "eikona.image.generate",
        ...(anchors.length ? { anchors } : {}),
      });
    },
    [fallbackEpisodeRef],
  );

  const resolvedFocus = surface?.kind === "conversation" ? surface.resolvedFocus : null;
  useEffect(() => {
    const fromSurface = resolvedFocus;
    const fromTheater =
      pendingFocus && (!pendingFocus.roomId || pendingFocus.roomId === "muweave-canvas")
        ? pendingFocus
        : undefined;
    const active = fromSurface ?? fromTheater;
    if (!active) return;
    const candidates = [active.subRef, active.elementId, active.rawRef];
    const requestedSegment =
      fromSurface?.segment === "flow" || fromSurface?.segment === "wall"
        ? fromSurface.segment
        : undefined;
    const inFlow = findCanvasNodeId(flow.nodes, candidates);
    const inWall = findCanvasNodeId(wall.nodes, candidates);
    const matched = requestedSegment === "flow" ? (inFlow ?? inWall) : requestedSegment === "wall" ? (inWall ?? inFlow) : (inFlow ?? inWall);
    if (!matched && !requestedSegment) return;
    if (requestedSegment) {
      setStageTab(requestedSegment);
    } else if (inFlow && !inWall) {
      setStageTab("flow");
    } else if (inWall && !inFlow) {
      setStageTab("wall");
    }
    if (matched) setFocusItemId(matched);
    if (fromSurface) surface?.clearResolvedFocus?.();
    if (fromTheater) consumePendingFocusRef(fromTheater.nonce);
  }, [flow.nodes, pendingFocus, resolvedFocus, surface, wall.nodes]);

  const renderCardOverlay = (item: any) => {
    const node = item as CanvasNode;
    if (node.kind === "note")
      return (
        <div className="mw-cstudio-note" data-canvas-note="true">
          {node.noteText}
        </div>
      );
    if (node.kind !== "shot") return null;
    const payload = (node.data ?? {}) as Record<string, unknown>;
    if (typeof payload.shotRef !== "string" || !payload.shotRef) return null;
    const media = Array.isArray(payload.media) ? payload.media : [];
    const readiness = shotReadinessSummary(media as never);
    const review =
      typeof payload.review === "string" ? payload.review : "draft";
    const shotRef = payload.shotRef;
    const shotNum = String(Number(payload.shotIndex ?? 0)).padStart(2, "0");
    const cells =
      payload.cells && typeof payload.cells === "object"
        ? (payload.cells as Record<string, unknown>)
        : { description: String(payload.description ?? "") };
    const restricted = Array.isArray(payload.restrictedFields)
      ? (payload.restrictedFields as string[])
      : [];
    const epRef = String(payload.episodeRef ?? fallbackEpisodeRef ?? "");
    const scRef = String(payload.sceneRef ?? "");
    return (
      <div
        data-muweave-shot-card={shotRef}
        data-flow-review-status={review}
        data-flow-readiness={shotRef}
      >
        <div className="mw-cstudio-poster">
          <ShotMedia
            rpc={rpc}
            linked={media as never}
            alt={shotRef}
            poster={<Poster title={shotNum} meta={scRef} />}
          />
        </div>
        <span className="dr-role-dots" data-role-readiness={`${readiness.filledCount}/6`}>
          {SHOT_MEDIA_ROLE_LIST.map((role) => (
            <span
              key={role}
              className="dr-role-dot"
              data-role={role}
              data-filled={readiness.rolesPresent.has(role) ? "true" : "false"}
            />
          ))}
        </span>
        <ShotGenerateButton
          t={coreT}
          shotRef={shotRef}
          prompt={shotDescription(cells, restricted)}
          anchor={{ ...(epRef ? { episodeRef: epRef } : {}), sceneRef: scRef }}
        />
        <button
          type="button"
          data-flow-open-drama="true"
          onClick={() => navigateToTheaterRoom("muweave-drama")}
        >
          {t("openDrama")}
        </button>
      </div>
    );
  };
  const renderWallSummary = (item: SpatialCanvasItem) => {
    if (item.sha256) return null;
    const meta = item.data as Partial<MuweaveElementSummaryV1>;
    return (
      <div className="mw-cstudio-wall-summary">
        <span className="mw-chip">{item.agentRef.owner}</span>
        {meta.sceneRef || meta.episodeRef ? <span className="mw-chip">{meta.sceneRef || meta.episodeRef}</span> : null}
        <StatusTag status={meta.stale ? "stale" : meta.status} lang={lang} />
      </div>
    );
  };
  const renderFrameHeader = (frame: { sceneRef?: string; label: string }) => {
    if (!frame.sceneRef) return null;
    const scene = flow.nodes.find(
      (node) => node.kind === "scene_frame" && node.sceneRef === frame.sceneRef,
    );
    const payload = (scene?.data ?? {}) as Record<string, unknown>;
    const epRef = String(payload.episodeRef || fallbackEpisodeRef || "");
    return (
      <header
        className="mw-cstudio-scene-frame"
        data-muweave-scene-card={frame.sceneRef}
      >
        <strong>{frame.label}</strong>
        <span>{String(payload.goal ?? "")}</span>
        <button
          type="button"
          data-muweave-scene-voice={frame.sceneRef}
          onClick={() =>
            openGeneration({
              capabilityId: "sonora.voice.tts",
              input: { text: String(payload.dialogue || payload.goal || "") },
              anchor: {
                ...(epRef ? { episodeRef: epRef } : {}),
                sceneRef: frame.sceneRef,
              },
            })
          }
        >
          🔊
        </button>
      </header>
    );
  };

  const imagedCount = shots.filter(
    (node) =>
      Array.isArray((node.data as any)?.media) &&
      (node.data as any).media.length > 0,
  ).length;
  const flowView = (
    <div className="mw-cstudio-flow" data-muweave-canvas-flow="true" data-canvas-board="true">
      <div className="mw-cstudio-flow-toolbar">
        <span className="mw-hero-stat">{sceneCount}{t("flowScenes")}</span>
        <span className="mw-hero-stat">{shots.length}{t("flowShots")}</span>
        <span className="mw-hero-stat">{imagedCount}{t("flowImaged")}</span>
        <button
          type="button"
          data-canvas-add-note="true"
          onClick={() => setNoteEditing(true)}
        >
          {t("addNote")}
        </button>
        <button
          type="button"
          data-canvas-connect="flow"
          onClick={() => {
            setConnectMode((value) => !value);
            setConnectFrom(null);
          }}
        >
          {t("connect")}
        </button>
        <button
          type="button"
          data-canvas-save="true"
          onClick={() => void save()}
        >
          {t("save")}
        </button>
        <button
          type="button"
          onClick={() => {
            setBoard(null);
            setRevision("0");
          }}
        >
          {t("reset")}
        </button>
        <button
          type="button"
          data-canvas-outline-toggle="true"
          onClick={() => setOutlineOpen((value) => !value)}
        >
          {t("outline")}
        </button>
      </div>
      {noteEditing ? (
        <form
          data-canvas-note-editor="true"
          onSubmit={(event) => {
            event.preventDefault();
            addNote();
          }}
        >
          <textarea
            value={noteText}
            onChange={(event) => setNoteText(event.target.value)}
            placeholder={t("notePlaceholder")}
          />
          <button type="submit">{t("saveNote")}</button>
        </form>
      ) : null}
      {syncRequired ? (
        <div data-muweave-flow-sync-required="true">{t("flowSyncRequired")}</div>
      ) : null}
      <SpatialCanvas
        items={flow.nodes}
        rpc={rpc}
        t={coreT}
        storageKey="muweave.canvas.flow.v1"
        mode="infinite"
        onModeChange={() => undefined}
        selectedIds={flowSelectedIds}
        focusItemId={stageTab === "flow" ? focusItemId : undefined}
        onSelectionChange={(ids) => {
          setFlowSelectedIds(ids);
          if (connectMode) {
            const id = [...ids][0];
            const node = flow.nodes.find((item) => item.id === id);
            if (node) connectNode(node);
          }
        }}
        onStageToAgent={(picked) => stageCanvasRefs(picked, "story_flow")}
        onBatchEstimate={(ids) => handleBatchEstimate(flow.nodes, ids)}
        engine={createPinnedLayoutEngine(lanesLayoutEngine)}
        initialGap={8}
        initialZoom={0.68}
        edges={flow.edges}
        onNodeDragEnd={(nodeId, rect: SpatialRect) =>
          void save(
            flow.nodes.map((node) =>
              node.id === nodeId ? { ...node, pinned: rect } : node,
            ),
          )
        }
        renderCardOverlay={renderCardOverlay}
        renderFrameHeader={renderFrameHeader}
      />
      <OutlineDrawer
        open={outlineOpen}
        nodes={flow.nodes}
        edges={flow.edges}
        board={board}
        onFocus={(id) => setFocusItemId(id)}
        onClose={() => setOutlineOpen(false)}
        placeholder="搜索节点标题、类型或引用…"
      />
    </div>
  );
  const wallView = (
    <div className="mw-cstudio-wall" data-canvas-mode="wall">
      <div className="mw-cstudio-cluster">
        <label>
          {clusterLabels[lang].cluster}
          <select
            value={clusterBy}
            onChange={(event) => setClusterBy(event.target.value as ClusterBy)}
          >
            {(["none", "hue", "score", "character"] as const).map((value) => (
              <option key={value} value={value}>{clusterLabels[lang][value]}</option>
            ))}
          </select>
        </label>
        <span data-canvas-clusters="true">
          {wall.clusters.clusters.map((cluster) => cluster.label).join(" · ")}
        </span>
      </div>
      <SpatialCanvas
        items={wallCards}
        rpc={rpc}
        t={coreT}
        storageKey="muweave.canvas.wall.v1"
        mode="infinite"
        onModeChange={() => undefined}
        selectedIds={wallSelectedIds}
        focusItemId={stageTab === "wall" ? focusItemId : undefined}
        onSelectionChange={setWallSelectedIds}
        onStageToAgent={(picked) => stageCanvasRefs(picked, "reference_wall")}
        onBatchEstimate={(ids) => handleBatchEstimate(wall.nodes, ids)}
        engine={radialLayoutEngine}
        initialGap={8}
        initialZoom={1}
        renderCardOverlay={renderWallSummary}
      />
    </div>
  );
  return (
    <WorkspaceShell
      title={t("panelTitle")}
      rpc={rpc}
      t={coreT}
      immersiveCanvas
      activeTabId={stageTab}
      onTabChange={(id) => setStageTab(id === "flow" ? "flow" : "wall")}
      stageTabs={[
        { id: "wall", label: () => t("wallRoomTitle"), render: () => wallView },
        { id: "flow", label: () => t("flowRoomTitle"), render: () => flowView },
      ]}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      onSyncRequested={handleSynced}
      headerActions={null}
    />
  );
}

export function CanvasCompanionPane({
  rpc,
  t,
  coreT,
}: {
  rpc: MuweaveRpcClient;
  t: (key: string) => string;
  coreT: MuweaveTranslator;
}) {
  return (
    <CompanionList
      rpc={rpc}
      coreT={coreT}
      title={t("companionTitle")}
      companionId="canvas"
    />
  );
}
export function apply(ctx: DshClientContextLike): void {
  const tFn = () => ctx.locale.bind(CANVAS_LOCALE_NS);
  registerMuweaveCreatorPlugin(ctx, {
    pluginNamespace: CANVAS_LOCALE_NS,
    dictionaries: { zh, en },
    group: "core",
    pane: {
      pluginId: "muweave-canvas",
      panelId: CANVAS_PANEL_ID,
      order: 42,
      title: () => tFn()("panelTitle"),
      roomTitle: () => tFn()("roomTitle"),
      domains: ["drama", "script", "eikona"],
      icon: CanvasIcon,
    },
    MainComponent: CanvasMainPage,
    CompanionComponent: CanvasCompanionPane,
    styleChunks: [CANVAS_CSS_CHUNK, SPATIAL_CSS_CHUNK],
    sessionView: {
      id: "muweave-canvas",
      order: 21,
      label: () => tFn()("roomTitle"),
      mode: "main",
    },
  });
}
