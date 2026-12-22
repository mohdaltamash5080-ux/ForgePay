import type { NextConfig } from 'next';

const { API_ORIGIN = 'http://localhost:4000', PROXY_SECRET } = process.env;
// Tells the API that a request came through this site. Visitors never see it.
const api = PROXY_SECRET ? `${API_ORIGIN}/via/${PROXY_SECRET}` : API_ORIGIN;

const config: NextConfig = {
  transpilePackages: ['@forgepay/contracts'],
  poweredByHeader: false,

  // The browser talks only to this site, which passes calls to the API. That
  // keeps the login cookie on one domain. The value is fixed when the site is
  // built, so set API_ORIGIN before "next build".
  async rewrites() {
    return ['internal', 'checkout', 'v1'].map((area) => ({
      source: `/api/${area}/:path*`,
      destination: `${api}/api/${area}/:path*`,
    }));
  },

  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
