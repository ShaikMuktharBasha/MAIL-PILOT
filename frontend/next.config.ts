import type { NextConfig } from "next";
import { backendOrigin } from "./lib/backend-url";

const backend = backendOrigin();

if (process.env.VERCEL_ENV === "production") {
  let url: URL | undefined;
  try {
    url = new URL(backend);
  } catch {
    // The deployment error below also covers malformed URLs.
  }
  if (
    !url ||
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  ) {
    throw new Error("Set BACKEND_URL to the hosted MailPilot API's HTTPS origin in Vercel.");
  }
}

const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: backend + "/api/:path*" }];
  },
};

export default config;
