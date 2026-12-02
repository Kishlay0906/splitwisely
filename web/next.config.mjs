const internal = process.env.API_INTERNAL_URL || "http://127.0.0.1:4000";
export default {
  poweredByHeader: false,
  devIndicators: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: internal + "/api/:path*" }];
  },
};
