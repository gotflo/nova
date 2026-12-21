import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  ...(process.env.NEXT_PUBLIC_NOVA_MODE === "private" ? { distDir: "out-private" } : {}),
  devIndicators: false,
  agentRules: false,
  transpilePackages: ["@nova/contracts"],
  poweredByHeader: false,
  webpack(config, { isServer }) {
    if (!isServer) {
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, util: false, path: false };
      config.resolve.alias["onnxruntime-node"] = false;
    }
    return config;
  },
};
export default config;
