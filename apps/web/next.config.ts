import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

/** Origin penyimpanan foto publik (sama dengan yang dipakai app/lib/public-image-url.ts). */
function originPenyimpanan(): string[] {
  const nilai = [
    process.env.NEXT_PUBLIC_OBJECT_STORAGE_URL,
    process.env.NEXT_PUBLIC_OBJECT_STORAGE_ENDPOINT,
    process.env.OBJECT_STORAGE_ENDPOINT,
  ];
  return nilai.flatMap((url) => {
    try {
      return url ? [new URL(url).origin] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Semua skrip, API, dan font berasal dari origin sendiri; login Google/HR Group dan DOKU memakai pindah
 * halaman, bukan skrip pihak ketiga. Skrip inline tetap diizinkan karena Next.js menyisipkannya tanpa nonce;
 * skrip dari domain lain, plugin, <base>, dan form ke situs lain tetap diblokir.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  [
    "img-src 'self' data: blob:",
    'https://storage.dailydosepilates.com https://v2.dailydosepilates.com https://dailydosepilates.com',
    'https://*.tile.openstreetmap.org',
    ...new Set(originPenyimpanan()),
  ].join(' '),
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: http://127.0.0.1:* http://localhost:*' : ''}`,
  "media-src 'self' blob:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  ...(dev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const config: NextConfig = {
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  typescript: {
    tsconfigPath: process.env.NEXT_TYPESCRIPT_CONFIG ?? 'tsconfig.json',
  },
  output:
    process.env.DD_PLAYWRIGHT_MOCK === 'true' || process.env.DD_CUSTOMER_FULLSTACK === 'true'
      ? undefined
      : 'standalone',
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'storage.dailydosepilates.com',
      },
      {
        protocol: 'https',
        hostname: 'v2.dailydosepilates.com',
      },
      {
        protocol: 'https',
        hostname: 'dailydosepilates.com',
      },
      // Hanya saat development: di produksi pola ini membuat /_next/image bisa dipakai siapa saja untuk
      // mengirim permintaan ke port mana pun di server sendiri (SSRF).
      ...(!dev
        ? []
        : [
            { protocol: 'http' as const, hostname: 'localhost' },
            { protocol: 'http' as const, hostname: '127.0.0.1' },
          ]),
    ],
  },
  devIndicators: false,
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${process.env.API_BASE_URL ?? 'http://127.0.0.1:32121'}/api/v1/:path*`,
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/guide',
        destination: '/help?role=customer',
        permanent: true,
      },
      {
        source: '/workspace/guide',
        destination: '/help?role=admin',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        // Halaman tidak boleh dibingkai situs lain (clickjacking). Bingkai dari origin sendiri tetap boleh:
        // pratinjau bukti transfer PDF memakai iframe.
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: csp },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        source: '/check-in-pass',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
    ];
  },
};
export default config;
