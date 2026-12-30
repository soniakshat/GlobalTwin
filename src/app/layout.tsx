import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { AmbientBackdrop } from '@/components/AmbientBackdrop';
import { PwaRegistrar } from '@/components/PwaRegistrar';

const inter = Inter({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Global Twin — India vs Global Product & Price Check',
  description:
    'Scan a hang tag, ingredient list, link, or barcode to compare formulation, specs, wages, and tax-adjusted INR price against global markets.',
  applicationName: 'Global Twin',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Global Twin',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#0f766e' },
    { media: '(prefers-color-scheme: dark)', color: '#020617' },
  ],
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('gt_theme_v1')||'auto';var d=t==='dark'||(t==='auto'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');var s=localStorage.getItem('gt_text_scale_v1');if(s==='lg')document.documentElement.classList.add('gt-text-lg');}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="relative min-h-screen overflow-x-hidden font-sans antialiased transition-colors duration-200">
        <a
          href="#main-content"
          className="gt-btn-accent sr-only fixed left-4 top-4 z-50 rounded-xl px-4 py-2.5 text-sm font-bold shadow-lg focus:not-sr-only"
        >
          Skip to main content
        </a>
        <AmbientBackdrop />
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
