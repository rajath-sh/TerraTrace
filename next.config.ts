import type { NextConfig } from "next";
import { join } from "node:path";

const nextConfig: NextConfig = {
  ...(process.env.TERRATRACE_AWS_BUILD === "1" ? {
    output: "standalone",
    webpack(config) {
      config.module.rules.push({
        resourceQuery: /^\?worker$/,
        enforce: "pre",
        use: join(process.cwd(), "scripts", "aws-worker-loader.cjs"),
      });
      return config;
    },
  } : {}),
};

export default nextConfig;
