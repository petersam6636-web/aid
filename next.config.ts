import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  allowedDevOrigins: [
    "ais-dev-vesqjiocdedlhbdra5wqq5-105479274987.europe-west2.run.app",
    "ais-pre-vesqjiocdedlhbdra5wqq5-105479274987.europe-west2.run.app",
    "ais-dev-42cisybaoxxvjjk5okkq7g-987153894909.europe-west2.run.app",
    "ais-pre-42cisybaoxxvjjk5okkq7g-987153894909.europe-west2.run.app",
    "*.europe-west2.run.app",
    "*.run.app",
  ],
  transpilePackages: ["echarts", "zrender"],
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
