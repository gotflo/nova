import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  devIndicators: false,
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
