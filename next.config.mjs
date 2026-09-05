/** @type {import('next').NextConfig} */
const nextConfig = {
  env: {
    NEXT_PUBLIC_COMPANY_NAME: process.env.COMPANY_NAME || process.env.NEXT_PUBLIC_COMPANY_NAME || '회사',
    NEXT_PUBLIC_CHAT_PW_REQUIRED: process.env.NEXT_PUBLIC_CHAT_PW_REQUIRED || 'false',
  },

  // 폐쇄망: 외부 이미지 도메인 없음
  images: { unoptimized: true },

  // 서버 전용 패키지 (브라우저 번들 제외)
  experimental: {
    serverComponentsExternalPackages: ['pg', 'pdf-parse', 'mammoth'],
  },

  // 폐쇄망: 빌드 시 외부 원격 패턴 차단
  eslint: { ignoreDuringBuilds: false },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
};

export default nextConfig;
