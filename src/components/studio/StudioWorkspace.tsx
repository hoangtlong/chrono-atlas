"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Filter,
  Image as ImageIcon,
  Loader2,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { MediaCandidate } from "@/lib/ai/media-resolver";
import type {
  ExpandDonePayload,
  ExpandTargetType,
} from "@/lib/ai/synthesizer";
import type { StudioDomainEntry } from "@/lib/content/registry";
import type {
  Artifact,
  DomainAtlas,
  EditorialArticle,
  MosaicLayoutPreset,
  ReviewStatus,
  TimelineNode,
} from "@/lib/schemas/timeline.schema";
import { ArchivalImage } from "@/components/shared/ArchivalImage";
import { getArticleReadingMetrics } from "@/components/shared/format";
import { ExpandNodeModal } from "./ExpandNodeModal";
import { GenerateAtlasModal } from "./GenerateAtlasModal";
import { MediaPickerModal } from "./MediaPickerModal";

interface FlatTreeItem {
  node: TimelineNode;
  depth: number;
  slugPath: string[];
  siblingIndex: number;
  siblingCount: number;
}

function flattenNodes(
  nodes: TimelineNode[],
  depth = 1,
  prefix: string[] = [],
): FlatTreeItem[] {
  const items: FlatTreeItem[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const slugPath = [...prefix, node.slug];
    items.push({
      node,
      depth,
      slugPath,
      siblingIndex: i,
      siblingCount: nodes.length,
    });
    if (node.nodeType === "timeline") {
      items.push(...flattenNodes(node.children, depth + 1, slugPath));
    }
  }
  return items;
}

function moveItemInArray<T>(
  list: T[],
  index: number,
  delta: -1 | 1,
): T[] {
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= list.length) return list;
  const copy = [...list];
  const [moved] = copy.splice(index, 1);
  copy.splice(targetIndex, 0, moved);
  return copy;
}

function moveNodeInTree(
  nodes: TimelineNode[],
  targetId: string,
  delta: -1 | 1,
): TimelineNode[] {
  const directIdx = nodes.findIndex((n) => n.id === targetId);
  if (directIdx !== -1) {
    return moveItemInArray(nodes, directIdx, delta);
  }

  return nodes.map((node) => {
    if (node.nodeType === "timeline") {
      return {
        ...node,
        children: moveNodeInTree(node.children, targetId, delta),
      };
    }
    return node;
  });
}

function updateNodeInTree(
  nodes: TimelineNode[],
  targetId: string,
  updater: (node: TimelineNode) => TimelineNode,
): TimelineNode[] {
  return nodes.map((node) => {
    if (node.id === targetId) {
      return updater(node);
    }
    if (node.nodeType === "timeline") {
      return {
        ...node,
        children: updateNodeInTree(node.children, targetId, updater),
      };
    }
    return node;
  });
}

function findNodeById(
  nodes: TimelineNode[],
  targetId: string,
): TimelineNode | null {
  for (const node of nodes) {
    if (node.id === targetId) return node;
    if (node.nodeType === "timeline") {
      const found = findNodeById(node.children, targetId);
      if (found) return found;
    }
  }
  return null;
}

const STATUS_STYLES: Record<ReviewStatus, string> = {
  "ai-draft": "bg-amber-100 text-amber-900 border-amber-300",
  "ai-verified": "bg-emerald-100 text-emerald-900 border-emerald-300",
  manual: "bg-paper-dark text-ink border-hairline",
};

type MediaTarget =
  | { kind: "node-cover"; nodeId: string; query: string }
  | { kind: "artifact"; nodeId: string; artifactIndex: number; query: string };

function sanitizeAtlasBeforeSave(atlas: DomainAtlas): DomainAtlas {
  const cleanNodes = (nodes: TimelineNode[]): TimelineNode[] =>
    nodes.map((node) => {
      if (node.nodeType === "timeline") {
        return {
          ...node,
          children: cleanNodes(node.children),
        };
      }

      if (!node.article) return node;

      const quoteText = node.article.pullQuote?.text.trim() ?? "";
      const quoteAttr = node.article.pullQuote?.attribution?.trim() ?? "";
      const cleanedArticle: EditorialArticle = {
        lead: node.article.lead.trim(),
        sections: node.article.sections.map((s) => ({
          heading: s.heading.trim(),
          content: s.content.trim(),
        })),
        ...(quoteText
          ? {
              pullQuote: {
                text: quoteText,
                ...(quoteAttr ? { attribution: quoteAttr } : {}),
              },
            }
          : {}),
      };

      return {
        ...node,
        article: cleanedArticle,
      };
    });

  return {
    ...atlas,
    nodes: cleanNodes(atlas.nodes),
  };
}

/**
 * Không gian quản trị & kiểm duyệt nội dung nội bộ (chỉ chạy trong môi trường development).
 */
export function StudioWorkspace() {
  const [entries, setEntries] = useState<StudioDomainEntry[]>([]);
  const [selectedDomain, setSelectedDomain] = useState<string | null>(null);
  const [atlas, setAtlas] = useState<DomainAtlas | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [onlyDrafts, setOnlyDrafts] = useState(false);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingAtlas, setLoadingAtlas] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
    details?: string[];
  } | null>(null);

  const [mediaTarget, setMediaTarget] = useState<MediaTarget | null>(null);
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [expandTarget, setExpandTarget] = useState<{
    targetType: ExpandTargetType;
    targetNodeId?: string;
    targetTitle?: string;
  } | null>(null);
  const [deleteTargetDomain, setDeleteTargetDomain] = useState<string | null>(
    null,
  );
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const isAiStreaming = isGenerateOpen || expandTarget !== null;

  const refreshDomainList = useCallback(async () => {
    try {
      const res = await fetch("/api/studio/domains");
      const data = (await res.json()) as { domains?: StudioDomainEntry[] };
      const list = data.domains ?? [];
      setEntries(list);
      setSelectedDomain((prev) => {
        if (prev && list.some((d) => d.domain === prev)) return prev;
        return list.find((d) => d.valid)?.domain ?? null;
      });
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/studio/domains")
      .then((res) => res.json() as Promise<{ domains?: StudioDomainEntry[] }>)
      .then((data) => {
        if (cancelled) return;
        const list = data.domains ?? [];
        setEntries(list);
        setSelectedDomain((prev) => {
          if (prev && list.some((d) => d.domain === prev)) return prev;
          return list.find((d) => d.valid)?.domain ?? null;
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!selectedDomain) return;

    let cancelled = false;
    fetch(`/api/studio/domains/${selectedDomain}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          atlas?: DomainAtlas;
          error?: string;
        };
        if (!res.ok || !data.atlas) {
          throw new Error(data.error ?? "Không thể tải dữ liệu.");
        }
        if (!cancelled) {
          setAtlas(data.atlas);
          setIsDirty(false);
          setFeedback(null);
          const flat = flattenNodes(data.atlas.nodes);
          setSelectedNodeId(flat[0]?.node.id ?? null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFeedback({
            type: "error",
            message: err instanceof Error ? err.message : "Lỗi tải lĩnh vực.",
          });
          setAtlas(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAtlas(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedDomain, reloadTick]);

  const flatTree = useMemo(
    () => (atlas ? flattenNodes(atlas.nodes) : []),
    [atlas],
  );

  const filteredTree = useMemo(() => {
    if (!onlyDrafts) return flatTree;
    return flatTree.filter(
      (item) => item.node.meta.reviewStatus === "ai-draft",
    );
  }, [flatTree, onlyDrafts]);

  const activeTreeItem = useMemo(() => {
    if (!atlas || !selectedNodeId) return null;
    return flatTree.find((item) => item.node.id === selectedNodeId) ?? null;
  }, [atlas, flatTree, selectedNodeId]);

  const activeNode = useMemo(
    () =>
      atlas && selectedNodeId ? findNodeById(atlas.nodes, selectedNodeId) : null,
    [atlas, selectedNodeId],
  );

  const mutateAtlas = useCallback(
    (updater: (prev: DomainAtlas) => DomainAtlas) => {
      setAtlas((prev) => (prev ? updater(prev) : prev));
      setIsDirty(true);
      setFeedback(null);
    },
    [],
  );

  const mutateSelectedNode = useCallback(
    (updater: (node: TimelineNode) => TimelineNode) => {
      if (!selectedNodeId) return;
      mutateAtlas((prev) => ({
        ...prev,
        nodes: updateNodeInTree(prev.nodes, selectedNodeId, updater),
      }));
    },
    [mutateAtlas, selectedNodeId],
  );

  const handleSave = async () => {
    if (!atlas) return;
    setSaving(true);
    setFeedback(null);

    const payloadToSave = sanitizeAtlasBeforeSave(atlas);

    try {
      const res = await fetch(`/api/studio/domains/${atlas.domain}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadToSave),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        atlas?: DomainAtlas;
        error?: string;
        issues?: Array<{ path: string; message: string }>;
      };

      if (!res.ok || !data.atlas) {
        setFeedback({
          type: "error",
          message: data.error ?? "Lưu thất bại.",
          details: data.issues?.map((i) => `${i.path}: ${i.message}`),
        });
        return;
      }

      setAtlas(data.atlas);
      setIsDirty(false);
      setFeedback({
        type: "success",
        message: `Đã kiểm định Zod và lưu src/content/${atlas.domain}.json thành công.`,
      });
      await refreshDomainList();
    } catch (err) {
      setFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Lỗi kết nối khi lưu.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDomain = async () => {
    if (!deleteTargetDomain || deleteConfirmInput.trim() !== deleteTargetDomain) {
      return;
    }

    setDeleting(true);
    setFeedback(null);

    try {
      const res = await fetch(`/api/studio/domains/${deleteTargetDomain}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        deletedDomain?: string;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(data.error ?? "Không thể xóa lĩnh vực.");
      }

      const deletedSlug = deleteTargetDomain;
      setDeleteTargetDomain(null);
      setDeleteConfirmInput("");
      setIsDirty(false);
      setAtlas(null);
      setSelectedNodeId(null);

      const listRes = await fetch("/api/studio/domains");
      const listData = (await listRes.json()) as {
        domains?: StudioDomainEntry[];
      };
      const nextEntries = listData.domains ?? [];
      setEntries(nextEntries);
      const nextSelected = nextEntries.find((d) => d.valid)?.domain ?? null;
      if (nextSelected) {
        setLoadingAtlas(true);
      }
      setSelectedDomain(nextSelected);
      setFeedback({
        type: "success",
        message: `Đã xóa vĩnh viễn file src/content/${deletedSlug}.json.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Lỗi kết nối khi xóa lĩnh vực.",
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleVerifyAllAndSave = () => {
    if (!atlas) return;

    const markVerified = (nodes: TimelineNode[]): TimelineNode[] =>
      nodes.map((node) =>
        node.nodeType === "timeline"
          ? {
              ...node,
              meta: { ...node.meta, reviewStatus: "ai-verified" },
              children: markVerified(node.children),
            }
          : {
              ...node,
              meta: { ...node.meta, reviewStatus: "ai-verified" },
            },
      );

    mutateAtlas((prev) => ({
      ...prev,
      meta: { ...prev.meta, reviewStatus: "ai-verified", published: true },
      nodes: markVerified(prev.nodes),
    }));
  };

  const handleMediaPicked = (candidate: MediaCandidate, queryUsed: string) => {
    if (!mediaTarget) return;

    if (mediaTarget.kind === "node-cover") {
      mutateAtlas((prev) => ({
        ...prev,
        nodes: updateNodeInTree(prev.nodes, mediaTarget.nodeId, (node) => ({
          ...node,
          coverMedia: {
            url: candidate.url,
            alt: node.coverMedia?.alt ?? node.title,
            aspectRatio: candidate.aspectRatio,
            visualWeight: node.coverMedia?.visualWeight ?? node.importance,
            palette: node.coverMedia?.palette ?? ["#9A7B4F", "#6E6A63"],
            imageSearchQuery: queryUsed,
          },
          meta: {
            ...node.meta,
            license: candidate.license,
          },
        })),
      }));
    } else {
      mutateAtlas((prev) => ({
        ...prev,
        nodes: updateNodeInTree(prev.nodes, mediaTarget.nodeId, (node) => {
          if (node.nodeType !== "moodboard") return node;
          const updatedArtifacts = node.artifacts.map((art, idx) =>
            idx === mediaTarget.artifactIndex
              ? {
                  ...art,
                  media: {
                    ...art.media,
                    url: candidate.url,
                    aspectRatio: candidate.aspectRatio,
                    imageSearchQuery: queryUsed,
                  },
                }
              : art,
          );
          return { ...node, artifacts: updatedArtifacts };
        }),
      }));
    }

    setMediaTarget(null);
  };

  const handleAddManualArtifact = () => {
    if (!activeNode || activeNode.nodeType !== "moodboard") return;

    const templateAttrs =
      activeNode.artifacts[0]?.attributes.map((a) => ({
        label: a.label,
        value: "Đang cập nhật",
      })) ?? [{ label: "Phân loại", value: "Tư liệu bổ sung" }];

    const nextNumber = activeNode.artifacts.length + 1;
    const newArtifact: Artifact = {
      id: `${activeNode.slug}-manual-${Date.now()}`,
      title: `Tư liệu mới #${nextNumber}`,
      subtitle: activeNode.title,
      period: activeNode.period,
      summary: "Mô tả ngắn gọn về bối cảnh và giá trị tư liệu.",
      media: {
        url: "",
        alt: `Tư liệu mới #${nextNumber}`,
        aspectRatio: 1.33,
        visualWeight: 3,
        palette: ["#9A7B4F", "#6E6A63"],
        imageSearchQuery: activeNode.title,
      },
      attributes: templateAttrs,
    };

    mutateSelectedNode((node) => {
      if (node.nodeType !== "moodboard") return node;
      return {
        ...node,
        artifacts: [...node.artifacts, newArtifact],
      };
    });
  };

  const handleExpanded = useCallback(
    (payload: ExpandDonePayload) => {
      if (payload.targetType === "domain" && payload.newNodes?.length) {
        const added = payload.newNodes;
        mutateAtlas((prev) => ({
          ...prev,
          nodes: [...prev.nodes, ...added],
        }));
        setSelectedNodeId(added[0].id);
        setFeedback({
          type: "success",
          message: `Đã nối thêm ${added.length} thời kỳ mới (ai-draft). Dùng nút ↑ / ↓ để sắp xếp vị trí niên đại trước khi bấm Lưu.`,
        });
      } else if (
        payload.targetType === "timeline" &&
        payload.targetNodeId &&
        payload.newNodes?.length
      ) {
        const added = payload.newNodes;
        const targetId = payload.targetNodeId;
        mutateAtlas((prev) => ({
          ...prev,
          nodes: updateNodeInTree(prev.nodes, targetId, (node) =>
            node.nodeType === "timeline"
              ? { ...node, children: [...node.children, ...added] }
              : node,
          ),
        }));
        setSelectedNodeId(added[0].id);
        setFeedback({
          type: "success",
          message: `Đã nối thêm ${added.length} cột mốc mới (ai-draft). Dùng nút ↑ / ↓ để sắp xếp vị trí rồi bấm Lưu.`,
        });
      } else if (
        payload.targetType === "moodboard" &&
        payload.targetNodeId &&
        payload.newArtifacts?.length
      ) {
        const added = payload.newArtifacts;
        const targetId = payload.targetNodeId;
        mutateAtlas((prev) => ({
          ...prev,
          nodes: updateNodeInTree(prev.nodes, targetId, (node) =>
            node.nodeType === "moodboard"
              ? { ...node, artifacts: [...node.artifacts, ...added] }
              : node,
          ),
        }));
        setFeedback({
          type: "success",
          message: `Đã thêm ${added.length} hiện vật mới vào bảng tư liệu. Hãy kiểm tra và bấm Lưu thay đổi.`,
        });
      } else if (
        payload.targetType === "article" &&
        payload.targetNodeId &&
        payload.newArticle
      ) {
        const nextArticle = payload.newArticle;
        const targetId = payload.targetNodeId;
        mutateAtlas((prev) => ({
          ...prev,
          nodes: updateNodeInTree(prev.nodes, targetId, (node) =>
            node.nodeType === "moodboard"
              ? { ...node, article: nextArticle }
              : node,
          ),
        }));
        setFeedback({
          type: "success",
          message: `Đã soạn bài viết khảo cứu mới (${nextArticle.sections.length} mục). Hãy đọc chỉnh sửa rồi bấm Lưu thay đổi.`,
        });
      }
    },
    [mutateAtlas],
  );

  const previewHref = activeTreeItem
    ? `/${atlas?.domain}/${activeTreeItem.slugPath.join("/")}`
    : atlas
      ? `/${atlas.domain}`
      : "/";

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* Header Studio */}
      <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur-md border-b border-hairline px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="w-7 h-7 rounded-full border border-ink flex items-center justify-center font-serif italic font-semibold text-xs hover:bg-bronze hover:border-bronze hover:text-paper transition-colors shrink-0"
            title="Về trang chủ"
          >
            C
          </Link>
          <div className="min-w-0">
            <div className="font-serif font-bold text-sm text-ink truncate">
              Chrono Atlas Local Studio
            </div>
            <div className="font-mono text-[9px] uppercase tracking-widest text-bronze">
              Dev-Only CMS · Zod Validated
            </div>
          </div>
        </div>

        {atlas ? (
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <select
              aria-label="Trạng thái duyệt toàn lĩnh vực"
              value={atlas.meta.reviewStatus ?? "manual"}
              onChange={(e) =>
                mutateAtlas((prev) => ({
                  ...prev,
                  meta: {
                    ...prev.meta,
                    reviewStatus: e.target.value as ReviewStatus,
                  },
                }))
              }
              className="bg-paper border border-hairline px-2.5 py-1.5 text-xs font-mono text-ink focus:outline-none focus:border-bronze"
            >
              <option value="ai-draft">Domain: ai-draft</option>
              <option value="ai-verified">Domain: ai-verified</option>
              <option value="manual">Domain: manual</option>
            </select>

            <button
              type="button"
              onClick={handleVerifyAllAndSave}
              className="hidden md:inline-flex px-3 py-1.5 border border-hairline hover:border-bronze text-xs font-mono transition-colors cursor-pointer"
              title="Đánh dấu toàn bộ node trong domain thành ai-verified"
            >
              Duyệt tất cả → ai-verified
            </button>

            <Link
              href={previewHref}
              target="_blank"
              className="px-3 py-1.5 border border-hairline hover:border-bronze text-xs font-mono flex items-center gap-1.5 transition-colors"
            >
              <span>Xem trực tiếp</span>
              <ExternalLink className="w-3 h-3" />
            </Link>

            <button
              type="button"
              disabled={saving || deleting || isAiStreaming}
              onClick={() => {
                setDeleteConfirmInput("");
                setDeleteTargetDomain(atlas.domain);
              }}
              title={
                isAiStreaming
                  ? "Đang có tiến trình AI chạy"
                  : `Xóa vĩnh viễn lĩnh vực "${atlas.domain}"`
              }
              className="px-2.5 py-1.5 border border-red-200 text-red-700 hover:bg-red-700 hover:text-paper hover:border-red-700 text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Xóa lĩnh vực</span>
            </button>

            <div className="h-5 w-px bg-hairline hidden sm:block" />

            <button
              type="button"
              onClick={handleSave}
              disabled={saving || deleting}
              className={`px-4 py-1.5 text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer ${
                isDirty
                  ? "bg-bronze text-paper hover:bg-ink"
                  : "bg-ink text-paper hover:bg-bronze"
              } disabled:opacity-50`}
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>{isDirty ? "Lưu thay đổi*" : "Lưu JSON"}</span>
            </button>
          </div>
        ) : null}
      </header>

      {/* Thanh thông báo lỗi / thành công */}
      {feedback ? (
        <div
          className={`px-6 py-2.5 border-b text-xs font-mono flex items-start gap-2 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div>
            <div>{feedback.message}</div>
            {feedback.details && feedback.details.length > 0 ? (
              <ul className="mt-1 list-disc list-inside space-y-0.5 text-[11px]">
                {feedback.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Layout 2 cột */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Sidebar: Danh sách domain + Cây node */}
        <aside className="lg:col-span-4 xl:col-span-3 border-b lg:border-b-0 lg:border-r border-hairline bg-paper-dark/35 p-4 space-y-6 overflow-y-auto custom-scroll">
          <button
            type="button"
            onClick={() => setIsGenerateOpen(true)}
            className="w-full px-3.5 py-2.5 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>+ Tạo chủ đề mới bằng AI</span>
          </button>

          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-ink-light mb-2">
              Lĩnh vực trong src/content/
            </div>
            {loadingList ? (
              <div className="text-xs font-mono text-ink-light">Đang tải...</div>
            ) : (
              <div className="space-y-1.5">
                {entries.map((entry) => (
                  <button
                    key={entry.fileName}
                    type="button"
                    disabled={!entry.valid}
                    onClick={() => {
                      if (entry.domain !== selectedDomain) {
                        setLoadingAtlas(true);
                        setSelectedDomain(entry.domain);
                      }
                    }}
                    className={`w-full text-left p-2.5 border transition-colors cursor-pointer ${
                      selectedDomain === entry.domain
                        ? "bg-paper border-bronze shadow-xs"
                        : "bg-paper/60 border-hairline hover:border-ink/40"
                    } disabled:opacity-50`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif font-semibold text-sm text-ink truncate">
                        {entry.title}
                      </span>
                      <span
                        className={`font-mono text-[9px] px-1.5 py-0.5 border shrink-0 ${
                          STATUS_STYLES[entry.reviewStatus]
                        }`}
                      >
                        {entry.reviewStatus}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-ink-light mt-1">
                      {entry.fileName} · {entry.stats.artifacts} tư liệu
                      {entry.stats.draftNodes > 0
                        ? ` · ${entry.stats.draftNodes} draft`
                        : ""}
                    </div>
                    {!entry.valid && entry.error ? (
                      <div className="text-[10px] text-red-700 font-mono mt-1">
                        {entry.error}
                      </div>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>

          {atlas ? (
            <div className="space-y-2 pt-4 border-t border-hairline">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-widest text-ink-light">
                  Cây nội dung ({filteredTree.length})
                </span>
                <button
                  type="button"
                  onClick={() => setOnlyDrafts((v) => !v)}
                  className={`px-2 py-0.5 border font-mono text-[10px] flex items-center gap-1 transition-colors cursor-pointer ${
                    onlyDrafts
                      ? "bg-amber-100 border-amber-400 text-amber-900"
                      : "bg-paper border-hairline text-ink-light hover:border-bronze"
                  }`}
                >
                  <Filter className="w-3 h-3" />
                  <span>Chỉ ai-draft</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  setExpandTarget({
                    targetType: "domain",
                    targetTitle: atlas.title,
                  })
                }
                className="w-full px-2.5 py-1.5 border border-bronze/60 text-bronze hover:bg-bronze hover:text-paper text-[11px] font-mono flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>+ AI bổ sung Thời kỳ</span>
              </button>

              <div className="space-y-1">
                {filteredTree.length === 0 ? (
                  <p className="text-xs text-ink-light py-3">
                    Không có node nào khớp bộ lọc hiện tại.
                  </p>
                ) : (
                  filteredTree.map(({ node, depth, siblingIndex, siblingCount }) => {
                    const status = node.meta.reviewStatus ?? "manual";
                    return (
                      <div
                        key={node.id}
                        style={{ paddingLeft: `${(depth - 1) * 12 + 8}px` }}
                        className={`w-full pr-1.5 py-1.5 border text-xs transition-colors flex items-center justify-between gap-1.5 ${
                          selectedNodeId === node.id
                            ? "bg-paper border-bronze font-semibold text-ink"
                            : "bg-transparent border-transparent hover:bg-paper/70 hover:border-hairline text-ink-light"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(node.id)}
                          className="flex-1 min-w-0 text-left truncate cursor-pointer py-0.5"
                        >
                          {depth > 1 ? "↳ " : ""}
                          {node.title}
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          {!onlyDrafts && siblingCount > 1 ? (
                            <div className="flex items-center">
                              <button
                                type="button"
                                disabled={siblingIndex === 0}
                                onClick={() =>
                                  mutateAtlas((prev) => ({
                                    ...prev,
                                    nodes: moveNodeInTree(
                                      prev.nodes,
                                      node.id,
                                      -1,
                                    ),
                                  }))
                                }
                                title="Di chuyển lên"
                                aria-label={`Di chuyển ${node.title} lên`}
                                className="p-0.5 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={siblingIndex === siblingCount - 1}
                                onClick={() =>
                                  mutateAtlas((prev) => ({
                                    ...prev,
                                    nodes: moveNodeInTree(
                                      prev.nodes,
                                      node.id,
                                      1,
                                    ),
                                  }))
                                }
                                title="Di chuyển xuống"
                                aria-label={`Di chuyển ${node.title} xuống`}
                                className="p-0.5 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </div>
                          ) : null}

                          <span
                            className={`font-mono text-[9px] px-1.5 py-0.5 border ${STATUS_STYLES[status]}`}
                          >
                            {status === "ai-draft"
                              ? "draft"
                              : status === "ai-verified"
                                ? "verified"
                                : "manual"}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}
        </aside>

        {/* Khu vực biên tập chính */}
        <main className="lg:col-span-8 xl:col-span-9 p-5 sm:p-8 overflow-y-auto custom-scroll">
          {loadingAtlas ? (
            <div className="py-24 flex items-center justify-center gap-2 font-mono text-xs text-ink-light">
              <Loader2 className="w-4 h-4 animate-spin text-bronze" />
              <span>Đang nạp dữ liệu...</span>
            </div>
          ) : !atlas || !activeNode ? (
            <div className="py-24 text-center space-y-3 text-sm text-ink-light">
              <p>
                {entries.length === 0
                  ? "Chưa có lĩnh vực nào trong src/content/."
                  : "Chọn một lĩnh vực và nút thời gian bên trái để bắt đầu biên tập."}
              </p>
              {entries.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setIsGenerateOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>+ Tạo chủ đề mới bằng AI</span>
                </button>
              ) : null}
            </div>
          ) : (
            <div className="max-w-4xl space-y-8">
              {/* Thông tin Node đang chọn */}
              <section className="bg-paper border border-hairline p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-widest text-bronze">
                      {activeNode.nodeType.toUpperCase()} ·{" "}
                      {activeTreeItem?.slugPath.join(" / ")}
                    </div>
                    <h2 className="font-serif text-2xl font-bold text-ink">
                      {activeNode.title}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandTarget({
                          targetType:
                            activeNode.nodeType === "timeline"
                              ? "timeline"
                              : "moodboard",
                          targetNodeId: activeNode.id,
                          targetTitle: activeNode.title,
                        })
                      }
                      className="px-3 py-1.5 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {activeNode.nodeType === "timeline"
                          ? "+ AI bổ sung Cột mốc"
                          : "+ AI bổ sung Hiện vật"}
                      </span>
                    </button>

                    <select
                      aria-label="Trạng thái kiểm duyệt node"
                      value={activeNode.meta.reviewStatus ?? "manual"}
                      onChange={(e) =>
                        mutateSelectedNode((node) => ({
                          ...node,
                          meta: {
                            ...node.meta,
                            reviewStatus: e.target.value as ReviewStatus,
                          },
                        }))
                      }
                      className="bg-paper border border-hairline px-3 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                    >
                      <option value="ai-draft">ai-draft</option>
                      <option value="ai-verified">ai-verified</option>
                      <option value="manual">manual</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase text-ink-light">
                      Tiêu đề (title)
                    </span>
                    <input
                      type="text"
                      value={activeNode.title}
                      onChange={(e) =>
                        mutateSelectedNode((n) => ({
                          ...n,
                          title: e.target.value,
                        }))
                      }
                      className="w-full bg-paper border border-hairline px-3 py-2 text-sm focus:outline-none focus:border-bronze"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase text-ink-light">
                      Niên đại (period)
                    </span>
                    <input
                      type="text"
                      value={activeNode.period}
                      onChange={(e) =>
                        mutateSelectedNode((n) => ({
                          ...n,
                          period: e.target.value,
                        }))
                      }
                      className="w-full bg-paper border border-hairline px-3 py-2 text-sm font-mono focus:outline-none focus:border-bronze"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="font-mono text-[10px] uppercase text-ink-light">
                      Vai trò / Chức danh (role)
                    </span>
                    <input
                      type="text"
                      value={activeNode.role ?? ""}
                      onChange={(e) =>
                        mutateSelectedNode((n) => ({
                          ...n,
                          role: e.target.value || undefined,
                        }))
                      }
                      className="w-full bg-paper border border-hairline px-3 py-2 text-sm focus:outline-none focus:border-bronze"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase text-ink-light">
                        Importance (1-5)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={5}
                        value={activeNode.importance}
                        onChange={(e) =>
                          mutateSelectedNode((n) => ({
                            ...n,
                            importance: Math.min(
                              5,
                              Math.max(1, Number(e.target.value) || 3),
                            ),
                          }))
                        }
                        className="w-full bg-paper border border-hairline px-3 py-2 text-sm font-mono focus:outline-none focus:border-bronze"
                      />
                    </label>

                    {activeNode.nodeType === "moodboard" ? (
                      <label className="block space-y-1">
                        <span className="font-mono text-[10px] uppercase text-ink-light">
                          Layout Preset
                        </span>
                        <select
                          value={activeNode.layoutPreset ?? "clusterA"}
                          onChange={(e) =>
                            mutateSelectedNode((n) =>
                              n.nodeType === "moodboard"
                                ? {
                                    ...n,
                                    layoutPreset: e.target
                                      .value as MosaicLayoutPreset,
                                  }
                                : n,
                            )
                          }
                          className="w-full bg-paper border border-hairline px-2.5 py-2 text-sm font-mono focus:outline-none focus:border-bronze"
                        >
                          <option value="clusterA">clusterA</option>
                          <option value="clusterB">clusterB</option>
                          <option value="clusterC">clusterC</option>
                        </select>
                      </label>
                    ) : (
                      <label className="block space-y-1">
                        <span className="font-mono text-[10px] uppercase text-ink-light">
                          Catalog Code
                        </span>
                        <input
                          type="text"
                          value={activeNode.meta.catalogCode ?? ""}
                          onChange={(e) =>
                            mutateSelectedNode((n) => ({
                              ...n,
                              meta: {
                                ...n.meta,
                                catalogCode: e.target.value || undefined,
                              },
                            }))
                          }
                          className="w-full bg-paper border border-hairline px-3 py-2 text-sm font-mono focus:outline-none focus:border-bronze"
                        />
                      </label>
                    )}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase text-ink-light">
                    Phụ đề ngắn (subtitle)
                  </span>
                  <input
                    type="text"
                    value={activeNode.subtitle ?? ""}
                    onChange={(e) =>
                      mutateSelectedNode((n) => ({
                        ...n,
                        subtitle: e.target.value || undefined,
                      }))
                    }
                    className="w-full bg-paper border border-hairline px-3 py-2 text-sm focus:outline-none focus:border-bronze"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase text-ink-light">
                    Ghi chú tư liệu / Tóm tắt (summary)
                  </span>
                  <textarea
                    rows={3}
                    value={activeNode.summary}
                    onChange={(e) =>
                      mutateSelectedNode((n) => ({
                        ...n,
                        summary: e.target.value,
                      }))
                    }
                    className="w-full bg-paper border border-hairline px-3 py-2 text-sm leading-relaxed focus:outline-none focus:border-bronze"
                  />
                </label>

                {/* Ảnh coverMedia của Node */}
                <div className="pt-4 border-t border-hairline grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                  <div className="sm:col-span-3 h-28 border border-hairline overflow-hidden">
                    <ArchivalImage
                      src={activeNode.coverMedia?.url}
                      alt={activeNode.coverMedia?.alt ?? activeNode.title}
                      subtitle={activeNode.period}
                      palette={activeNode.coverMedia?.palette}
                    />
                  </div>
                  <div className="sm:col-span-9 space-y-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] uppercase text-ink-light">
                        URL Ảnh bìa (coverMedia.url)
                      </span>
                      <input
                        type="text"
                        value={activeNode.coverMedia?.url ?? ""}
                        onChange={(e) =>
                          mutateSelectedNode((n) => ({
                            ...n,
                            coverMedia: {
                              url: e.target.value,
                              alt: n.coverMedia?.alt ?? n.title,
                              aspectRatio: n.coverMedia?.aspectRatio ?? 1.33,
                              visualWeight:
                                n.coverMedia?.visualWeight ?? n.importance,
                              palette: n.coverMedia?.palette ?? [
                                "#9A7B4F",
                                "#6E6A63",
                              ],
                              imageSearchQuery:
                                n.coverMedia?.imageSearchQuery,
                            },
                          }))
                        }
                        placeholder="https://... hoặc để trống cho thẻ fallback"
                        className="w-full bg-paper border border-hairline px-3 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={activeNode.coverMedia?.imageSearchQuery ?? ""}
                        onChange={(e) =>
                          mutateSelectedNode((n) => ({
                            ...n,
                            coverMedia: {
                              url: n.coverMedia?.url ?? "",
                              alt: n.coverMedia?.alt ?? n.title,
                              aspectRatio: n.coverMedia?.aspectRatio ?? 1.33,
                              visualWeight:
                                n.coverMedia?.visualWeight ?? n.importance,
                              palette: n.coverMedia?.palette ?? [
                                "#9A7B4F",
                                "#6E6A63",
                              ],
                              imageSearchQuery: e.target.value,
                            },
                          }))
                        }
                        placeholder="Từ khóa tìm ảnh tiếng Anh..."
                        className="flex-1 min-w-[200px] bg-paper border border-hairline px-3 py-1.5 text-xs focus:outline-none focus:border-bronze"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setMediaTarget({
                            kind: "node-cover",
                            nodeId: activeNode.id,
                            query:
                              activeNode.coverMedia?.imageSearchQuery ||
                              activeNode.title,
                          })
                        }
                        className="px-3 py-1.5 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Tìm lại ảnh khác từ Wikimedia</span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              {/* Bài viết khảo cứu (Tầng 3) nếu node là Moodboard */}
              {activeNode.nodeType === "moodboard" ? (
                <section className="bg-paper border border-hairline p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-widest text-bronze flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Editorial Monograph</span>
                      </div>
                      <h3 className="font-serif text-xl font-bold text-ink">
                        Bài viết khảo cứu (Tầng 3)
                      </h3>
                      {activeNode.article ? (
                        <div className="font-mono text-[11px] text-ink-light mt-0.5">
                          {(() => {
                            const metrics = getArticleReadingMetrics(
                              activeNode.article,
                            );
                            return `~${metrics.minutes} phút đọc · ${metrics.wordCount} từ · ${activeNode.article.sections.length} mục`;
                          })()}
                        </div>
                      ) : (
                        <p className="text-xs text-ink-light mt-0.5">
                          Chưa có bài viết chuyên khảo bên dưới lưới Moodboard.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandTarget({
                            targetType: "article",
                            targetNodeId: activeNode.id,
                            targetTitle: activeNode.title,
                          })
                        }
                        className="px-3.5 py-2 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-xs font-mono flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {activeNode.article
                            ? "Viết lại bằng AI"
                            : "AI soạn bài khảo cứu"}
                        </span>
                      </button>

                      {!activeNode.article ? (
                        <button
                          type="button"
                          onClick={() =>
                            mutateSelectedNode((n) =>
                              n.nodeType === "moodboard"
                                ? {
                                    ...n,
                                    article: {
                                      lead: n.summary,
                                      sections: [
                                        {
                                          heading: "Bối cảnh lịch sử & Giá trị",
                                          content: n.summary,
                                        },
                                      ],
                                    },
                                  }
                                : n,
                            )
                          }
                          className="px-3 py-2 border border-hairline hover:border-ink text-xs font-mono flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Soạn thủ công</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            mutateSelectedNode((n) =>
                              n.nodeType === "moodboard"
                                ? { ...n, article: undefined }
                                : n,
                            )
                          }
                          className="px-3 py-2 border border-hairline hover:border-red-400 hover:text-red-700 text-xs font-mono flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa bài viết</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {activeNode.article ? (
                    <div className="space-y-5">
                      <label className="block space-y-1">
                        <span className="font-mono text-[10px] uppercase text-ink-light">
                          Đoạn dẫn nhập / Sapô (lead)
                        </span>
                        <textarea
                          rows={3}
                          value={activeNode.article.lead}
                          onChange={(e) =>
                            mutateSelectedNode((n) =>
                              n.nodeType === "moodboard" && n.article
                                ? {
                                    ...n,
                                    article: {
                                      ...n.article,
                                      lead: e.target.value,
                                    },
                                  }
                                : n,
                            )
                          }
                          className="w-full bg-paper border border-hairline px-3 py-2 text-sm leading-relaxed focus:outline-none focus:border-bronze"
                        />
                      </label>

                      <div className="bg-paper-dark/40 border border-hairline p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase text-ink-light">
                            Trích dẫn điểm nhấn (pullQuote · tùy chọn)
                          </span>
                          {activeNode.article.pullQuote ? (
                            <button
                              type="button"
                              onClick={() =>
                                mutateSelectedNode((n) =>
                                  n.nodeType === "moodboard" && n.article
                                    ? {
                                        ...n,
                                        article: {
                                          ...n.article,
                                          pullQuote: undefined,
                                        },
                                      }
                                    : n,
                                )
                              }
                              className="font-mono text-[10px] text-ink-light hover:text-red-700 cursor-pointer"
                            >
                              Xóa trích dẫn
                            </button>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <input
                            type="text"
                            value={activeNode.article.pullQuote?.text ?? ""}
                            onChange={(e) => {
                              const nextText = e.target.value;
                              mutateSelectedNode((n) => {
                                if (n.nodeType !== "moodboard" || !n.article)
                                  return n;
                                const attr =
                                  n.article.pullQuote?.attribution ?? "";
                                if (!nextText.trim() && !attr.trim()) {
                                  return {
                                    ...n,
                                    article: {
                                      ...n.article,
                                      pullQuote: undefined,
                                    },
                                  };
                                }
                                return {
                                  ...n,
                                  article: {
                                    ...n.article,
                                    pullQuote: {
                                      text: nextText,
                                      ...(attr ? { attribution: attr } : {}),
                                    },
                                  },
                                };
                              });
                            }}
                            placeholder="Nội dung câu trích dẫn (để trống nếu không dùng)..."
                            className="sm:col-span-2 bg-paper border border-hairline px-3 py-1.5 text-xs focus:outline-none focus:border-bronze"
                          />

                          <input
                            type="text"
                            value={
                              activeNode.article.pullQuote?.attribution ?? ""
                            }
                            onChange={(e) => {
                              const nextAttr = e.target.value;
                              mutateSelectedNode((n) => {
                                if (n.nodeType !== "moodboard" || !n.article)
                                  return n;
                                const text = n.article.pullQuote?.text ?? "";
                                if (!text.trim() && !nextAttr.trim()) {
                                  return {
                                    ...n,
                                    article: {
                                      ...n.article,
                                      pullQuote: undefined,
                                    },
                                  };
                                }
                                return {
                                  ...n,
                                  article: {
                                    ...n.article,
                                    pullQuote: {
                                      text,
                                      ...(nextAttr
                                        ? { attribution: nextAttr }
                                        : {}),
                                    },
                                  },
                                };
                              });
                            }}
                            placeholder="Nguồn / Tác giả trích dẫn..."
                            className="bg-paper border border-hairline px-3 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                          />
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] uppercase text-ink-light">
                            Các mục phân tích ({activeNode.article.sections.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              mutateSelectedNode((n) =>
                                n.nodeType === "moodboard" && n.article
                                  ? {
                                      ...n,
                                      article: {
                                        ...n.article,
                                        sections: [
                                          ...n.article.sections,
                                          {
                                            heading: `Mục ${n.article.sections.length + 1}`,
                                            content:
                                              "Nội dung phân tích chi tiết...",
                                          },
                                        ],
                                      },
                                    }
                                  : n,
                              )
                            }
                            className="font-mono text-[11px] text-bronze hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Thêm mục (section)</span>
                          </button>
                        </div>

                        {activeNode.article.sections.map((section, sIdx) => (
                          <div
                            key={sIdx}
                            className="border border-hairline p-4 space-y-3 bg-paper-canvas/50"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] uppercase text-bronze">
                                Phần {String(sIdx + 1).padStart(2, "0")}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={sIdx === 0}
                                  onClick={() =>
                                    mutateSelectedNode((n) =>
                                      n.nodeType === "moodboard" && n.article
                                        ? {
                                            ...n,
                                            article: {
                                              ...n.article,
                                              sections: moveItemInArray(
                                                n.article.sections,
                                                sIdx,
                                                -1,
                                              ),
                                            },
                                          }
                                        : n,
                                    )
                                  }
                                  aria-label="Di chuyển mục lên"
                                  className="p-1 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    sIdx ===
                                    (activeNode.article?.sections.length ?? 1) -
                                      1
                                  }
                                  onClick={() =>
                                    mutateSelectedNode((n) =>
                                      n.nodeType === "moodboard" && n.article
                                        ? {
                                            ...n,
                                            article: {
                                              ...n.article,
                                              sections: moveItemInArray(
                                                n.article.sections,
                                                sIdx,
                                                1,
                                              ),
                                            },
                                          }
                                        : n,
                                    )
                                  }
                                  aria-label="Di chuyển mục xuống"
                                  className="p-1 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    (activeNode.article?.sections.length ?? 0) <=
                                    1
                                  }
                                  onClick={() =>
                                    mutateSelectedNode((n) =>
                                      n.nodeType === "moodboard" && n.article
                                        ? {
                                            ...n,
                                            article: {
                                              ...n.article,
                                              sections:
                                                n.article.sections.filter(
                                                  (_, i) => i !== sIdx,
                                                ),
                                            },
                                          }
                                        : n,
                                    )
                                  }
                                  aria-label="Xóa mục bài viết"
                                  className="p-1 text-ink-light hover:text-red-700 disabled:opacity-25 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <input
                              type="text"
                              value={section.heading}
                              onChange={(e) =>
                                mutateSelectedNode((n) => {
                                  if (n.nodeType !== "moodboard" || !n.article)
                                    return n;
                                  const next = [...n.article.sections];
                                  next[sIdx] = {
                                    ...section,
                                    heading: e.target.value,
                                  };
                                  return {
                                    ...n,
                                    article: { ...n.article, sections: next },
                                  };
                                })
                              }
                              placeholder="Tiêu đề mục..."
                              className="w-full bg-paper border border-hairline px-3 py-1.5 text-sm font-serif font-semibold focus:outline-none focus:border-bronze"
                            />

                            <textarea
                              rows={5}
                              value={section.content}
                              onChange={(e) =>
                                mutateSelectedNode((n) => {
                                  if (n.nodeType !== "moodboard" || !n.article)
                                    return n;
                                  const next = [...n.article.sections];
                                  next[sIdx] = {
                                    ...section,
                                    content: e.target.value,
                                  };
                                  return {
                                    ...n,
                                    article: { ...n.article, sections: next },
                                  };
                                })
                              }
                              placeholder="Nội dung mục (dùng 2 lần Enter \n\n để tách đoạn văn)..."
                              className="w-full bg-paper border border-hairline px-3 py-2 text-xs leading-relaxed focus:outline-none focus:border-bronze"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {/* Danh sách Artifacts nếu node là Moodboard */}
              {activeNode.nodeType === "moodboard" ? (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <h3 className="font-serif text-xl font-bold text-ink">
                        Tư liệu Moodboard ({activeNode.artifacts.length})
                      </h3>
                      <p className="text-xs text-ink-light">
                        Chỉnh sửa trực tiếp nội dung, ảnh, thứ tự (↑ / ↓), trọng
                        số Hero (visualWeight) và thuộc tính động.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandTarget({
                            targetType: "moodboard",
                            targetNodeId: activeNode.id,
                            targetTitle: activeNode.title,
                          })
                        }
                        className="px-3.5 py-2 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>+ AI bổ sung Hiện vật</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleAddManualArtifact}
                        className="px-3.5 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm tác phẩm thủ công</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {activeNode.artifacts.map((art, artIdx) => (
                      <div
                        key={art.id}
                        className="bg-paper border border-hairline p-5 space-y-4"
                      >
                        <div className="flex items-center justify-between gap-3 border-b border-hairline pb-3">
                          <div className="flex items-center gap-2 font-mono text-xs">
                            <ImageIcon className="w-3.5 h-3.5 text-bronze" />
                            <span className="font-semibold text-ink">
                              #{String(artIdx + 1).padStart(2, "0")} ·{" "}
                              {art.title}
                            </span>
                            <span className="text-ink-light">({art.id})</span>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={artIdx === 0}
                              onClick={() =>
                                mutateSelectedNode((n) => {
                                  if (n.nodeType !== "moodboard") return n;
                                  return {
                                    ...n,
                                    artifacts: moveItemInArray(
                                      n.artifacts,
                                      artIdx,
                                      -1,
                                    ),
                                  };
                                })
                              }
                              title="Di chuyển lên"
                              aria-label="Di chuyển hiện vật lên"
                              className="p-1.5 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={artIdx === activeNode.artifacts.length - 1}
                              onClick={() =>
                                mutateSelectedNode((n) => {
                                  if (n.nodeType !== "moodboard") return n;
                                  return {
                                    ...n,
                                    artifacts: moveItemInArray(
                                      n.artifacts,
                                      artIdx,
                                      1,
                                    ),
                                  };
                                })
                              }
                              title="Di chuyển xuống"
                              aria-label="Di chuyển hiện vật xuống"
                              className="p-1.5 text-ink-light hover:text-bronze disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={activeNode.artifacts.length <= 1}
                              onClick={() =>
                                mutateSelectedNode((n) => {
                                  if (n.nodeType !== "moodboard") return n;
                                  return {
                                    ...n,
                                    artifacts: n.artifacts.filter(
                                      (_, idx) => idx !== artIdx,
                                    ),
                                  };
                                })
                              }
                              title={
                                activeNode.artifacts.length <= 1
                                  ? "Moodboard cần ít nhất 1 tư liệu"
                                  : "Xóa tư liệu này"
                              }
                              className="p-1.5 text-ink-light hover:text-red-700 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                          <div className="md:col-span-4 space-y-2">
                            <div className="h-44 border border-hairline overflow-hidden">
                              <ArchivalImage
                                src={art.media.url}
                                alt={art.title}
                                subtitle={art.period}
                                palette={art.media.palette}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setMediaTarget({
                                  kind: "artifact",
                                  nodeId: activeNode.id,
                                  artifactIndex: artIdx,
                                  query:
                                    art.media.imageSearchQuery || art.title,
                                })
                              }
                              className="w-full px-2.5 py-1.5 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-[11px] font-mono flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Search className="w-3 h-3" />
                              <span>Tìm lại ảnh khác từ Wikimedia</span>
                            </button>
                          </div>

                          <div className="md:col-span-8 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <label className="sm:col-span-2 block space-y-1">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Tên tác phẩm / tư liệu
                                </span>
                                <input
                                  type="text"
                                  value={art.title}
                                  onChange={(e) =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        title: e.target.value,
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-sm focus:outline-none focus:border-bronze"
                                />
                              </label>

                              <label className="block space-y-1">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Niên đại
                                </span>
                                <input
                                  type="text"
                                  value={art.period}
                                  onChange={(e) =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        period: e.target.value,
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-bronze"
                                />
                              </label>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <label className="block space-y-1">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Tác giả / Phụ đề
                                </span>
                                <input
                                  type="text"
                                  value={art.subtitle ?? ""}
                                  onChange={(e) =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        subtitle: e.target.value || undefined,
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-xs focus:outline-none focus:border-bronze"
                                />
                              </label>

                              <label className="block space-y-1">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Visual Weight (1-5)
                                </span>
                                <input
                                  type="number"
                                  min={1}
                                  max={5}
                                  value={art.media.visualWeight}
                                  onChange={(e) =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        media: {
                                          ...art.media,
                                          visualWeight: Math.min(
                                            5,
                                            Math.max(
                                              1,
                                              Number(e.target.value) || 3,
                                            ),
                                          ),
                                        },
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                                />
                              </label>

                              <label className="block space-y-1">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Aspect Ratio
                                </span>
                                <input
                                  type="number"
                                  step="0.01"
                                  min={0.2}
                                  value={art.media.aspectRatio}
                                  onChange={(e) =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        media: {
                                          ...art.media,
                                          aspectRatio: Math.max(
                                            0.2,
                                            Number(e.target.value) || 1.33,
                                          ),
                                        },
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                                />
                              </label>
                            </div>

                            <label className="block space-y-1">
                              <span className="font-mono text-[10px] uppercase text-ink-light">
                                Link ảnh (media.url)
                              </span>
                              <input
                                type="text"
                                value={art.media.url}
                                onChange={(e) =>
                                  mutateSelectedNode((n) => {
                                    if (n.nodeType !== "moodboard") return n;
                                    const next = [...n.artifacts];
                                    next[artIdx] = {
                                      ...art,
                                      media: {
                                        ...art.media,
                                        url: e.target.value,
                                      },
                                    };
                                    return { ...n, artifacts: next };
                                  })
                                }
                                placeholder="https://... hoặc để trống cho thẻ fallback"
                                className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-xs font-mono focus:outline-none focus:border-bronze"
                              />
                            </label>

                            <label className="block space-y-1">
                              <span className="font-mono text-[10px] uppercase text-ink-light">
                                Câu chuyện &amp; Kỹ thuật (summary)
                              </span>
                              <textarea
                                rows={2}
                                value={art.summary}
                                onChange={(e) =>
                                  mutateSelectedNode((n) => {
                                    if (n.nodeType !== "moodboard") return n;
                                    const next = [...n.artifacts];
                                    next[artIdx] = {
                                      ...art,
                                      summary: e.target.value,
                                    };
                                    return { ...n, artifacts: next };
                                  })
                                }
                                className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-xs leading-relaxed focus:outline-none focus:border-bronze"
                              />
                            </label>

                            {/* Thuộc tính động attributes */}
                            <div className="pt-2 border-t border-hairline space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-[10px] uppercase text-ink-light">
                                  Thuộc tính mở rộng (attributes)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    mutateSelectedNode((n) => {
                                      if (n.nodeType !== "moodboard") return n;
                                      const next = [...n.artifacts];
                                      next[artIdx] = {
                                        ...art,
                                        attributes: [
                                          ...art.attributes,
                                          { label: "Nhãn", value: "Giá trị" },
                                        ],
                                      };
                                      return { ...n, artifacts: next };
                                    })
                                  }
                                  className="font-mono text-[10px] text-bronze hover:underline cursor-pointer"
                                >
                                  + Thêm thuộc tính
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                {art.attributes.map((attr, attrIdx) => (
                                  <div
                                    key={attrIdx}
                                    className="flex items-center gap-2"
                                  >
                                    <input
                                      type="text"
                                      value={attr.label}
                                      onChange={(e) =>
                                        mutateSelectedNode((n) => {
                                          if (n.nodeType !== "moodboard")
                                            return n;
                                          const nextArts = [...n.artifacts];
                                          const nextAttrs = [...art.attributes];
                                          nextAttrs[attrIdx] = {
                                            ...attr,
                                            label: e.target.value,
                                          };
                                          nextArts[artIdx] = {
                                            ...art,
                                            attributes: nextAttrs,
                                          };
                                          return { ...n, artifacts: nextArts };
                                        })
                                      }
                                      className="w-1/3 bg-paper border border-hairline px-2 py-1 text-xs font-mono focus:outline-none focus:border-bronze"
                                    />
                                    <input
                                      type="text"
                                      value={attr.value}
                                      onChange={(e) =>
                                        mutateSelectedNode((n) => {
                                          if (n.nodeType !== "moodboard")
                                            return n;
                                          const nextArts = [...n.artifacts];
                                          const nextAttrs = [...art.attributes];
                                          nextAttrs[attrIdx] = {
                                            ...attr,
                                            value: e.target.value,
                                          };
                                          nextArts[artIdx] = {
                                            ...art,
                                            attributes: nextAttrs,
                                          };
                                          return { ...n, artifacts: nextArts };
                                        })
                                      }
                                      className="flex-1 bg-paper border border-hairline px-2 py-1 text-xs focus:outline-none focus:border-bronze"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        mutateSelectedNode((n) => {
                                          if (n.nodeType !== "moodboard")
                                            return n;
                                          const nextArts = [...n.artifacts];
                                          nextArts[artIdx] = {
                                            ...art,
                                            attributes: art.attributes.filter(
                                              (_, i) => i !== attrIdx,
                                            ),
                                          };
                                          return { ...n, artifacts: nextArts };
                                        })
                                      }
                                      className="p-1 text-ink-light hover:text-red-700 cursor-pointer"
                                      aria-label="Xóa thuộc tính"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </div>
          )}
        </main>
      </div>

      {mediaTarget ? (
        <MediaPickerModal
          key={`${mediaTarget.kind}-${mediaTarget.nodeId}-${mediaTarget.query}`}
          open
          initialQuery={mediaTarget.query}
          onClose={() => setMediaTarget(null)}
          onSelect={handleMediaPicked}
        />
      ) : null}

      {isGenerateOpen ? (
        <GenerateAtlasModal
          open
          existingDomains={entries.map((e) => e.domain)}
          onClose={() => setIsGenerateOpen(false)}
          onGenerated={async (newDomain) => {
            await refreshDomainList();
            setLoadingAtlas(true);
            setSelectedDomain(newDomain);
            setReloadTick((t) => t + 1);
          }}
        />
      ) : null}

      {expandTarget && atlas ? (
        <ExpandNodeModal
          key={`${expandTarget.targetType}-${expandTarget.targetNodeId ?? "root"}`}
          open
          atlas={atlas}
          targetType={expandTarget.targetType}
          targetNodeId={expandTarget.targetNodeId}
          targetTitle={expandTarget.targetTitle}
          onClose={() => setExpandTarget(null)}
          onExpanded={handleExpanded}
        />
      ) : null}

      {deleteTargetDomain ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xác nhận xóa lĩnh vực"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            onClick={() => {
              if (!deleting) setDeleteTargetDomain(null);
            }}
            className="absolute inset-0 bg-ink/75 backdrop-blur-xs"
          />
          <div className="relative w-full max-w-md bg-paper border border-hairline shadow-2xl p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-red-700">
                Thao tác không thể hoàn tác
              </div>
              <h3 className="font-serif text-xl font-bold text-ink">
                Xác nhận xóa lĩnh vực
              </h3>
              <p className="text-xs text-ink-light leading-relaxed">
                Thao tác này sẽ xóa vĩnh viễn tệp{" "}
                <code className="px-1 py-0.5 bg-paper-dark font-mono text-ink">
                  src/content/{deleteTargetDomain}.json
                </code>{" "}
                cùng toàn bộ thời kỳ, cột mốc và bài khảo cứu bên trong.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block font-mono text-[11px] text-ink">
                Nhập chính xác mã{" "}
                <strong className="text-red-700">{deleteTargetDomain}</strong>{" "}
                để xác nhận:
              </label>
              <input
                type="text"
                autoFocus
                disabled={deleting}
                value={deleteConfirmInput}
                onChange={(e) => setDeleteConfirmInput(e.target.value)}
                placeholder={deleteTargetDomain}
                className="w-full bg-paper-canvas border border-hairline px-3 py-2 font-mono text-xs text-ink focus:outline-none focus:border-red-700"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-hairline">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTargetDomain(null)}
                className="px-3.5 py-2 border border-hairline hover:border-ink text-xs font-mono text-ink transition-colors cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={
                  deleting ||
                  deleteConfirmInput.trim() !== deleteTargetDomain
                }
                onClick={handleDeleteDomain}
                className="px-4 py-2 bg-red-700 text-paper hover:bg-red-800 text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {deleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Xóa vĩnh viễn</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
