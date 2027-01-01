import type { NextConfig } from "next";
import { TRAINING_APP } from "./src/lib/links";

const nextConfig: NextConfig = {
  // Entrenos tiene su propia app desde enero de 2027: los enlaces antiguos llevan allí.
  async redirects() {
    return [{ source: "/entrenos/:path*", destination: TRAINING_APP, permanent: false }];
  },
};

export default nextConfig;
