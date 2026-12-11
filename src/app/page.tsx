import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Compass, Layers, Lock, Sparkles } from "lucide-react";
import { SearchTriggerButton } from "@/components/search/SearchTriggerButton";
import { ArchivalImage } from "@/components/shared/ArchivalImage";
import { listDomainAtlases } from "@/lib/content/registry";

const UPCOMING_DOMAINS = [
  {
    domain: "architecture",
    code: "ARCH-02",
    title: "Lịch sử Kiến trúc",
    subtitle: "Từ Đền Parthenon, Gothic đến Brutalism & Đương đại",
    period: "500 TCN – Hiện đại",
  },
  {
    domain: "science",
    code: "SCI-03",
    title: "Lịch sử Khoa học",
    subtitle: "Những bước ngoặt từ Cơ học Newton đến Vật lý Lượng tử",
    period: "1543 – Thế kỷ 21",
  },
];

export async function generateMetadata(): Promise<Metadata> {
  const domains = listDomainAtlases();
  const domainNames = domains.map((d) => d.title).slice(0, 4);
  const title = "Chrono Atlas — Bản Đồ Thời Gian Ngữ Nghĩa Đa Lĩnh Vực";
  const description =
    domains.length > 0
      ? `Khám phá ${domains.length} dòng thời gian tương tác theo chiều sâu (${domainNames.join(", ")}) với công nghệ Semantic Zoom 3D và tư liệu khảo cứu.`
      : "Nền tảng dòng thời gian phóng to theo ngữ nghĩa (Semantic Zoom) đa lĩnh vực.";

  const coverCandidate = domains.find((d) => Boolean(d.coverImage?.url));
  const coverUrl = coverCandidate?.coverImage?.url;

  return {
    title,
    description,
    openGraph: {
      type: "website",
      title,
      description,
      images: coverUrl
        ? [
            {
              url: coverUrl,
              alt: coverCandidate?.coverImage?.alt || title,
            },
          ]
        : undefined,
    },
    twitter: {
      card: coverUrl ? "summary_large_image" : "summary",
      title,
      description,
      images: coverUrl ? [coverUrl] : undefined,
    },
  };
}

export default function HomePage() {
  const domains = listDomainAtlases();
  const activeDomainSlugs = new Set(domains.map((d) => d.domain));
  const remainingUpcoming = UPCOMING_DOMAINS.filter(
    (u) => !activeDomainSlugs.has(u.domain),
  );
  const isDev = process.env.NODE_ENV === "development";

  return (
    <main className="min-h-screen flex flex-col justify-between px-6 py-10 sm:px-12 max-w-6xl mx-auto">
      {/* Header tối giản */}
      <header className="flex items-center justify-between border-b border-hairline pb-4">
        <div className="flex items-center gap-3">
          <span className="w-7 h-7 rounded-full border border-ink/80 flex items-center justify-center font-serif italic font-semibold text-xs">
            C
          </span>
          <span className="font-serif font-semibold text-xs tracking-widest uppercase text-ink">
            Chrono Atlas
          </span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <SearchTriggerButton />
          {isDev ? (
            <Link
              href="/studio"
              className="font-mono text-[10px] uppercase tracking-[0.18em] px-2.5 py-1 border border-bronze/50 text-bronze hover:bg-bronze hover:text-paper transition-colors"
            >
              Local Studio
            </Link>
          ) : null}
          <span className="hidden md:inline font-mono text-[10px] uppercase tracking-[0.2em] text-bronze">
            Semantic Zoom Archive
          </span>
        </div>
      </header>

      {/* Giới thiệu & Cổng chọn lĩnh vực */}
      <section className="my-12 sm:my-16 space-y-12">
        <div className="max-w-2xl space-y-4">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-bronze flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Bản đồ Thời gian Đa lĩnh vực</span>
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl font-bold tracking-tight text-ink leading-[1.12]">
            Du hành xuyên thời gian qua từng tầng ngữ nghĩa.
          </h1>
          <p className="text-sm sm:text-base text-ink-light leading-relaxed">
            Chọn một lĩnh vực bên dưới để bước vào trục thời gian vĩ mô, phóng
            sâu qua điểm tụ 3D vào các cột mốc lịch sử và khám phá bảng tư liệu
            khảm ngẫu hứng.
          </p>
        </div>

        {/* Lĩnh vực sẵn sàng */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-ink-light">
            <Compass className="w-3.5 h-3.5 text-bronze" />
            <span>Bộ sưu tập đang mở ({domains.length})</span>
          </div>

          <div
            className={`grid grid-cols-1 gap-6 ${
              domains.length > 1 ? "lg:grid-cols-2" : ""
            }`}
          >
            {domains.map((item) => (
              <Link
                key={item.domain}
                href={`/${item.domain}`}
                className="group bg-paper border border-hairline hover:border-bronze transition-all duration-300 shadow-sm hover:shadow-xl grid grid-cols-1 md:grid-cols-12 overflow-hidden"
              >
                <div className="md:col-span-5 h-56 md:h-auto min-h-[240px] border-b md:border-b-0 md:border-r border-hairline overflow-hidden">
                  <ArchivalImage
                    src={item.coverImage?.url}
                    alt={item.title}
                    subtitle={item.subtitle}
                    palette={item.coverImage?.palette}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
                  />
                </div>

                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] px-2 py-0.5 bg-bronze/15 text-bronze uppercase tracking-widest font-semibold">
                          DOMAIN · {item.domain}
                        </span>
                        {item.reviewStatus === "ai-draft" ? (
                          <span className="font-mono text-[9px] px-2 py-0.5 bg-ink text-paper uppercase tracking-wider">
                            AI DRAFT
                          </span>
                        ) : null}
                      </div>
                      <span className="font-mono text-[10px] text-ink-light uppercase tracking-wider">
                        {item.subtitle}
                      </span>
                    </div>

                    <h2 className="font-serif text-3xl sm:text-4xl font-bold text-ink group-hover:text-bronze transition-colors">
                      {item.title}
                    </h2>
                    <p className="text-sm text-ink-light mt-3 leading-relaxed">
                      {item.description}
                    </p>
                  </div>

                  <div className="pt-5 border-t border-hairline flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-5 font-mono text-[11px] text-ink-light">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-bronze" />
                        <strong className="text-ink">
                          {item.stats.branches}
                        </strong>{" "}
                        thời kỳ
                      </span>
                      <span>
                        <strong className="text-ink">
                          {item.stats.moodboards}
                        </strong>{" "}
                        cột mốc
                      </span>
                      <span>
                        <strong className="text-ink">
                          {item.stats.artifacts}
                        </strong>{" "}
                        tư liệu
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-bronze font-semibold group-hover:translate-x-1 transition-transform">
                      <span>Khám phá trục thời gian</span>
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Lĩnh vực mở rộng tương lai */}
        {remainingUpcoming.length > 0 ? (
          <div className="space-y-4">
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-ink-light">
              Định hướng mở rộng
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {remainingUpcoming.map((upcoming) => (
                <div
                  key={upcoming.code}
                  className="bg-paper-dark/45 border border-hairline/80 p-5 opacity-75 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-ink-light tracking-widest">
                      {upcoming.code} · {upcoming.period}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-ink-light border border-hairline px-2 py-0.5 rounded-full">
                      <Lock className="w-2.5 h-2.5" />
                      <span>Sắp ra mắt</span>
                    </span>
                  </div>
                  <div>
                    <h3 className="font-serif text-xl font-semibold text-ink">
                      {upcoming.title}
                    </h3>
                    <p className="text-xs text-ink-light mt-1 leading-relaxed">
                      {upcoming.subtitle}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* Footer */}
      <footer className="border-t border-hairline pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] font-mono text-ink-light">
        <span>Chrono Atlas · Editorial Semantic Zoom Engine</span>
        <span>Hỗ trợ phím tắt ESC &amp; ← → trong Moodboard</span>
      </footer>
    </main>
  );
}
