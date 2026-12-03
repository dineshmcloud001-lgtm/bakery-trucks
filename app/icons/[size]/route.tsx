import { ImageResponse } from 'next/og';

// Home-screen icons, drawn at build time: a plain truck shape on the brand colour
// (no emoji, so the build needs no network). The proxy lets /icons/ through without login.
const SIZES = [192, 512] as const;

export function generateStaticParams() {
  return SIZES.map((s) => ({ size: String(s) }));
}

export async function GET(_req: Request, { params }: RouteContext<'/icons/[size]'>) {
  const n = Number((await params).size);
  const size = SIZES.includes(n as (typeof SIZES)[number]) ? n : 192;
  const u = size / 16; // grid unit; the truck stays inside the maskable safe zone
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#a94d17' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <div style={{ width: 5 * u, height: 3.5 * u, background: '#fbf4e9', borderRadius: u / 3 }} />
            <div style={{ width: 2.6 * u, height: 2.4 * u, marginLeft: u / 4, background: '#fbf4e9', borderRadius: `${u}px ${u / 3}px ${u / 3}px ${u / 3}px` }} />
          </div>
          <div style={{ display: 'flex', marginTop: u / 4, marginLeft: u * 0.8 }}>
            <div style={{ width: 1.6 * u, height: 1.6 * u, borderRadius: u, background: '#3b2414', border: `${u / 4}px solid #fbf4e9` }} />
            <div style={{ width: 1.6 * u, height: 1.6 * u, borderRadius: u, marginLeft: 2.4 * u, background: '#3b2414', border: `${u / 4}px solid #fbf4e9` }} />
          </div>
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
