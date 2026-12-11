import type {MetadataRoute} from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'សំណាង បូរិន តាមដានទីផ្សារ',
    short_name: 'សំណាង បូរិន',
    description:
      'កម្មវិធីតាមដានអត្រាប្តូរប្រាក់ (USD/KHR) តម្លៃមាសអន្តរជាតិ និងក្នុងស្រុក តម្លៃសាំង និងម៉ាស៊ូត ព្រមទាំងការវិភាគ ICT។',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0B111E',
    theme_color: '#0D253F',
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
