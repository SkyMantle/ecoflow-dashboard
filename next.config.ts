import type { NextConfig } from "next";

const nextConfig: NextConfig = {
	devIndicators: false,
	serverExternalPackages: ['mqtt'],
};

export default nextConfig;
