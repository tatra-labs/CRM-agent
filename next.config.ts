import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  /** Hostnames allowed to request `/_next/*` in dev (Playwright uses `127.0.0.1`; value is hostname-only per Next.js). */
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
