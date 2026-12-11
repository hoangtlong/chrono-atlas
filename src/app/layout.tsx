import type { Metadata } from "next";
import {
  Be_Vietnam_Pro,
  IBM_Plex_Mono,
  Playfair_Display,
} from "next/font/google";
import { CommandSearchProvider } from "@/components/search/CommandSearchContext";
import { buildGlobalSearchIndex } from "@/lib/content/search-index";
import { resolveSiteUrl } from "@/lib/seo/site-url";
import "./globals.css";

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin", "vietnamese"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
});

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600"],
  style: ["normal", "italic"],
});

const ibmPlexMono = IBM_Plex_Mono({
  variable: "--font-ibm-plex-mono",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  metadataBase: resolveSiteUrl(),
  title: "Chrono Atlas — Dòng Thời Gian Ngữ Nghĩa",
  description:
    "Nền tảng dòng thời gian phóng to theo ngữ nghĩa (Semantic Zoom) đa lĩnh vực.",
  openGraph: {
    siteName: "Chrono Atlas",
    locale: "vi_VN",
    type: "website",
    title: "Chrono Atlas — Dòng Thời Gian Ngữ Nghĩa",
    description:
      "Nền tảng dòng thời gian phóng to theo ngữ nghĩa (Semantic Zoom) đa lĩnh vực.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Chrono Atlas — Dòng Thời Gian Ngữ Nghĩa",
    description:
      "Nền tảng dòng thời gian phóng to theo ngữ nghĩa (Semantic Zoom) đa lĩnh vực.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const searchIndex = buildGlobalSearchIndex();

  return (
    <html
      lang="vi"
      className={`${playfair.variable} ${beVietnam.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-paper text-ink font-sans selection:bg-bronze/20 selection:text-ink">
        <CommandSearchProvider items={searchIndex}>
          {children}
        </CommandSearchProvider>
      </body>
    </html>
  );
}
