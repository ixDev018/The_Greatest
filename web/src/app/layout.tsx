import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'THE GREATEST — AI Virtual Stylist, 3D Clothe AI & Dual-Marketplace',
  description:
    'Intelligent virtual stylist combining a personal Digital Wardrobe, 3D Mannequin & VTON Try-On, Generative Insights AI, Algorithmic Presets, and Dual-Marketplace.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0A0A0A',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500;1,700&family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600;700&family=Syne:wght@600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-chalk text-obsidian min-h-screen antialiased selection:bg-vermilion selection:text-white font-sans">
        {children}
      </body>
    </html>
  );
}
