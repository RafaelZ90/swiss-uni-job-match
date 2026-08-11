import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Swiss Uni Job Match", template: "%s · Swiss Uni Job Match" },
  description:
    "Self-hosted matcher for Swiss university and UAS academic vacancies: CV upload, title filter, and local fit scoring.",
  applicationName: "Swiss Uni Job Match",
  openGraph: {
    title: "Swiss Uni Job Match",
    description:
      "Aggregate Swiss institutional academic listings, upload your CV, and sort by keyword fit—stored locally.",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Swiss Uni Job Match",
    description: "Local-first Swiss university academic vacancy matcher with CV-based fit scores.",
  },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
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
