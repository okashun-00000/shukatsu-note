import type { Metadata } from 'next';
import './globals.css';
const origin = 'https://shukatsu-note-sokan.kasyr-bzfun178875.chatgpt.site';
const title = 'しゅうかつノート';
const description = '選考、スケジュール、ESをひとつに。あなた専用の就活管理ワークスペース。';
export const metadata: Metadata = {
  metadataBase: new URL(origin),
  title, description,
  icons: { icon: '/favicon.svg?v=20260917', apple: '/apple-touch-icon.png?v=20260917' },
  robots: { index: false, follow: false },
  openGraph: { title, description, type: 'website', locale: 'ja_JP', url: origin, siteName: title, images: [{ url: origin + '/og.png', width: 1730, height: 909, alt: 'しゅうかつノート — 選考・予定・ESを、ひとつに。' }] },
  twitter: { card: 'summary_large_image', title, description, images: [origin + '/og.png'] },
};
export default function RootLayout({children}: {children: React.ReactNode}) { return <html lang="ja"><body>{children}</body></html> }
