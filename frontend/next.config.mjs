export default {
  experimental: { proxyTimeout: 90000 },
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: process.env.API_ORIGIN + "/api/v1/:path*",
      },
    ];
  },
};
