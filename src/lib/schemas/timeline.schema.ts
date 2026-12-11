import { z } from "zod";

/**
 * Bảng màu fallback nghệ thuật trích xuất từ tác phẩm (hex).
 */
export const HexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Màu sắc phải là mã hex 6 ký tự hợp lệ (vd: #9A7B4F).");

/**
 * Thuộc tính động dạng key-value giúp Artifact thích ứng với mọi lĩnh vực
 * (Hội họa: Họa sĩ / Chất liệu / Bảo tàng; Kiến trúc: Kiến trúc sư / Vật liệu / Địa điểm...).
 */
export const ArtifactAttributeSchema = z.object({
  label: z.string().min(1, "Nhãn thuộc tính không được để trống."),
  value: z.string().min(1, "Giá trị thuộc tính không được để trống."),
});

export type ArtifactAttribute = z.infer<typeof ArtifactAttributeSchema>;

/**
 * Thông tin media kèm tỉ lệ khung hình và trọng số thị giác
 * để động cơ Moodboard tính toán kích thước ô khảm & ảnh fallback.
 */
export const MediaSchema = z.object({
  url: z
    .string()
    .refine(
      (val) => val === "" || /^https?:\/\/.+/.test(val) || val.startsWith("/"),
      "URL media phải là đường dẫn hợp lệ (http/https, relative /) hoặc chuỗi rỗng cho fallback.",
    ),
  alt: z.string().min(1, "Mô tả alt của media không được để trống."),
  aspectRatio: z
    .number()
    .positive("aspectRatio (width/height) phải là số dương."),
  visualWeight: z
    .number()
    .int()
    .min(1, "visualWeight tối thiểu là 1.")
    .max(5, "visualWeight tối đa là 5."),
  palette: z.array(HexColorSchema).min(1).max(4).optional(),
  imageSearchQuery: z.string().optional(),
});

export type Media = z.infer<typeof MediaSchema>;

/**
 * Tác phẩm / Hiện vật / Tư liệu ở tầng hiển thị chi tiết (Moodboard & Lightbox).
 */
export const ArtifactSchema = z.object({
  id: z.string().min(1, "Artifact id không được để trống."),
  title: z.string().min(1, "Tiêu đề artifact không được để trống."),
  subtitle: z.string().optional(),
  period: z.string().min(1, "Niên đại của artifact không được để trống."),
  summary: z.string().min(1, "Mô tả / câu chuyện nổi bật không được để trống."),
  media: MediaSchema,
  attributes: z.array(ArtifactAttributeSchema).default([]),
});

export type Artifact = z.infer<typeof ArtifactSchema>;

/**
 * Preset bố cục lưới khảm ngẫu hứng kế thừa từ prototype.
 */
export const MosaicLayoutPresetSchema = z.enum([
  "clusterA",
  "clusterB",
  "clusterC",
]);

export type MosaicLayoutPreset = z.infer<typeof MosaicLayoutPresetSchema>;

export const ReviewStatusSchema = z.enum([
  "ai-draft",
  "ai-verified",
  "manual",
]);

export type ReviewStatus = z.infer<typeof ReviewStatusSchema>;

/**
 * Siêu dữ liệu nguồn tư liệu & phân loại lưu trữ.
 */
export const NodeMetaSchema = z.object({
  source: z.string().min(1, "meta.source là trường bắt buộc để truy xuất nguồn."),
  catalogCode: z.string().optional(),
  license: z.string().optional(),
  tags: z.array(z.string().min(1)).optional(),
  reviewStatus: ReviewStatusSchema.optional(),
  published: z.boolean().optional(),
});

export type NodeMeta = z.infer<typeof NodeMetaSchema>;

/**
 * Schema cơ sở dùng chung cho mọi tầng TimelineNode.
 */
export const TimelineNodeBaseSchema = z.object({
  id: z.string().min(1, "Node id không được để trống."),
  domain: z.string().min(1, "Domain không được để trống."),
  slug: z
    .string()
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug phải ở dạng kebab-case chữ thường (vd: renaissance, van-gogh).",
    ),
  title: z.string().min(1, "Tiêu đề node không được để trống."),
  subtitle: z.string().optional(),
  role: z.string().optional(),
  period: z.string().min(1, "Khoảng thời gian (period) không được để trống."),
  summary: z.string().min(1, "Tóm tắt nội dung (summary) không được để trống."),
  importance: z
    .number()
    .int()
    .min(1, "importance tối thiểu là 1.")
    .max(5, "importance tối đa là 5."),
  coverMedia: MediaSchema.optional(),
  meta: NodeMetaSchema,
});

export type TimelineNodeBase = z.infer<typeof TimelineNodeBaseSchema>;

/**
 * Một mục phân tích trong bài viết khảo cứu Tầng 3 (Editorial Article).
 */
export const EditorialArticleSectionSchema = z.object({
  heading: z.string().min(1, "Tiêu đề mục bài viết không được để trống."),
  content: z.string().min(1, "Nội dung mục bài viết không được để trống."),
});

export type EditorialArticleSection = z.infer<
  typeof EditorialArticleSectionSchema
>;

/**
 * Trích dẫn điểm nhấn (Pull Quote) trong bài viết khảo cứu.
 */
export const EditorialPullQuoteSchema = z.object({
  text: z.string().min(1, "Nội dung trích dẫn không được để trống."),
  attribution: z.string().optional(),
});

export type EditorialPullQuote = z.infer<typeof EditorialPullQuoteSchema>;

/**
 * Bài viết khảo cứu chuyên sâu (tùy chọn) hiển thị bên dưới lưới Moodboard ở Tầng 3.
 */
export const EditorialArticleSchema = z.object({
  lead: z.string().min(1, "Đoạn dẫn nhập (lead) không được để trống."),
  pullQuote: EditorialPullQuoteSchema.optional(),
  sections: z
    .array(EditorialArticleSectionSchema)
    .min(1, "Bài viết cần ít nhất một mục nội dung."),
});

export type EditorialArticle = z.infer<typeof EditorialArticleSchema>;

export interface TimelineBranchNode extends TimelineNodeBase {
  nodeType: "timeline";
  children: TimelineNode[];
  artifacts?: Artifact[];
}

export interface MoodboardLeafNode extends TimelineNodeBase {
  nodeType: "moodboard";
  layoutPreset?: MosaicLayoutPreset;
  artifacts: Artifact[];
  article?: EditorialArticle;
  children?: never[];
}

/**
 * Mô hình đệ quy đa hình cho các nút trên trục thời gian ngữ nghĩa:
 * - "timeline": nhánh chứa các TimelineNode con (lồng nhau nhiều tầng).
 * - "moodboard": tầng lá chứa bộ sưu tập Artifact khảm ngẫu hứng.
 */
export type TimelineNode = TimelineBranchNode | MoodboardLeafNode;

const TimelineBranchSchema = TimelineNodeBaseSchema.extend({
  nodeType: z.literal("timeline"),
  children: z.lazy(() => z.array(TimelineNodeSchema).min(1)),
  artifacts: z.array(ArtifactSchema).optional(),
});

const MoodboardLeafSchema = TimelineNodeBaseSchema.extend({
  nodeType: z.literal("moodboard"),
  layoutPreset: MosaicLayoutPresetSchema.optional(),
  artifacts: z.array(ArtifactSchema).min(1),
  article: EditorialArticleSchema.optional(),
  children: z.array(z.never()).max(0).optional(),
});

export const TimelineNodeSchema: z.ZodType<TimelineNode> = z.discriminatedUnion(
  "nodeType",
  [TimelineBranchSchema, MoodboardLeafSchema],
);

/**
 * Schema cấp lĩnh vực (Domain Atlas) dùng cho mỗi tệp dữ liệu JSON trong src/content/.
 */
export const DomainAtlasSchema = z.object({
  domain: z.string().min(1, "Domain gốc không được để trống."),
  title: z.string().min(1, "Tiêu đề lĩnh vực không được để trống."),
  subtitle: z.string().min(1, "Phụ đề lĩnh vực không được để trống."),
  description: z.string().min(1, "Mô tả tổng quan lĩnh vực không được để trống."),
  meta: NodeMetaSchema,
  nodes: z.array(TimelineNodeSchema).min(1, "Phải có ít nhất một TimelineNode."),
});

export type DomainAtlas = z.infer<typeof DomainAtlasSchema>;

/**
 * Kiểm định dữ liệu DomainAtlas và ném lỗi chi tiết nếu không hợp lệ.
 */
export function parseDomainAtlas(data: unknown): DomainAtlas {
  return DomainAtlasSchema.parse(data);
}

/**
 * Kiểm định an toàn dữ liệu DomainAtlas trả về kết quả safeParse của Zod.
 */
export function safeParseDomainAtlas(data: unknown) {
  return DomainAtlasSchema.safeParse(data);
}
