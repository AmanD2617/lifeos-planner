function supabaseOrigins(rawUrl) {
  if (!rawUrl) return [];
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return [];
    const origins = [parsed.origin];
    if (parsed.protocol === 'https:') {
      origins.push(`wss://${parsed.host}`);
    } else if (parsed.protocol === 'http:') {
      origins.push(`ws://${parsed.host}`);
    }
    return origins;
  } catch {
    return [];
  }
}

function buildContentSecurityPolicy() {
  const isDev = process.env.NODE_ENV !== 'production';
  const connectSrc = Array.from(
    new Set([
      "'self'",
      'https://*.supabase.co',
      'wss://*.supabase.co',
      ...supabaseOrigins(process.env.NEXT_PUBLIC_SUPABASE_URL),
      'https://accounts.google.com',
      'https://oauth2.googleapis.com',
      'https://www.googleapis.com',
      'https://api.openai.com',
      'https://generativelanguage.googleapis.com',
      'https://api.x.ai',
    ]),
  );

  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isDev ? ["'unsafe-eval'"] : []),
    'https://accounts.google.com/gsi/client',
  ];

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "manifest-src 'self'",
    "worker-src 'self'",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
    `script-src ${scriptSrc.join(' ')}`,
    'frame-src https://accounts.google.com',
    `connect-src ${connectSrc.join(' ')}`,
  ].join('; ');
}

const config = {
  poweredByHeader: false,
  experimental: { cpus: 2 },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: buildContentSecurityPolicy(),
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'no-referrer',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
          },
        ],
      },
    ];
  },
};

export default config;
