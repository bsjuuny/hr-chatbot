import '@/styles/globals.css';

export const metadata = {
  title: `${process.env.COMPANY_NAME || '회사'} HR 챗봇`,
  description: '인사 규정 및 내규를 쉽게 검색하세요',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
