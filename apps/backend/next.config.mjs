// Set by scripts/update.sh on the server; both are unset everywhere else, `next start` included.
// Checks still run in every ordinary `pnpm build`.
const skipBuildChecks = process.env.NEXT_SKIP_BUILD_CHECKS === "true";

/** @type {import('next').NextConfig} */
const nextConfig = {
    reactStrictMode: true,
    distDir: process.env.NEXT_DIST_DIR || ".next",
    eslint: { ignoreDuringBuilds: skipBuildChecks },
    typescript: { ignoreBuildErrors: skipBuildChecks },
    transpilePackages: ["@basket-bot/core"],
    // Suppress webpack cache warnings in development
    webpack: (config, { dev, isServer }) => {
        if (dev && !isServer) {
            config.infrastructureLogging = {
                level: "error",
            };
        }
        return config;
    },
};

export default nextConfig;
