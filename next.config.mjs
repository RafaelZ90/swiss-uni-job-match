/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // pdf-parse / pdfjs-dist resolve pdf.worker.mjs from node_modules; bundling breaks PDF upload.
    serverComponentsExternalPackages: ["pdf-parse", "pdfjs-dist"],
  },
};

export default nextConfig;
