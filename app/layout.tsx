import type { Metadata, Viewport } from "next";
import { Figtree, Sora } from "next/font/google";
import "./globals.css";

const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  display: "swap",
  weight: ["500", "600", "700"],
});

const figtree = Figtree({
  subsets: ["latin"],
  variable: "--font-figtree",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: { default: "Zurich Job Tracker", template: "%s · Zurich Job Tracker" },
  description:
    "Shared job-search OS for Greater Zurich: curated employers, official careers sources, and profile-based fit scoring.",
  applicationName: "Zurich Job Tracker",
  openGraph: {
    title: "Zurich Job Tracker",
    description:
      "Find newly available senior transformation, operations and governance roles at curated Greater Zurich employers.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Zurich Job Tracker",
    description: "Local-first job tracker for Greater Zurich with deterministic fit scoring.",
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#eef1f6",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sora.variable} ${figtree.variable}`}>
      <body>
        <a href="#main" className="skip-link">
          Skip to main content
        </a>
        <main id="main" className="jobs-wide">
          {children}
        </main>
      </body>
    </html>
  );
}
