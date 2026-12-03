import type { MetadataRoute } from 'next';

/** Installable on the salesman's phone ("Add to Home screen"). Opens straight into the app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Bakery Trucks',
    short_name: 'Bakery Truck',
    description: 'Shop deliveries and end-of-day cash for the bakery trucks.',
    start_url: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#fbf4e9',
    theme_color: '#a94d17',
    lang: 'ta',
    icons: [
      { src: '/icons/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
