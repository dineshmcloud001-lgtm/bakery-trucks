import type { Metadata, Viewport } from 'next';
import { Hind_Madurai } from 'next/font/google';
import './globals.css';

// One font for Tamil and Latin (as in the prototype).
const hind = Hind_Madurai({
  weight: ['400', '500', '600', '700'],
  subsets: ['latin', 'tamil'],
  variable: '--font-hind',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Bakery Trucks',
  description: 'Daily bakery truck loads, shop deliveries and end-of-day cash.',
  applicationName: 'Bakery Trucks',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#a94d17',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="ta" className={hind.variable}>
      <body>
        {/* SPEC-v2 §5c: on every screen, does not change with the language toggle */}
        <div className="bless">ஸ்ரீ ராஜாசுவாமி துணை</div>
        {children}
      </body>
    </html>
  );
}
