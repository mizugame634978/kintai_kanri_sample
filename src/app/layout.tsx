import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'KintaiCloud | 勤怠管理',
    template: '%s | KintaiCloud',
  },
  description:
    '労働基準法・36 協定に準拠した勤怠管理 SaaS。打刻から集計・申請承認・法令アラートまでを一元管理します。',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
