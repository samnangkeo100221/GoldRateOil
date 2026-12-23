import type {Metadata, Viewport} from 'next';
import './globals.css';

export const viewport: Viewport = {
  themeColor: '#0D253F',
  width: 'device-width',
  initialScale: 1,
};

export const metadata: Metadata = {
  title: 'សំណាង បូរិន តាមដានទីផ្សារ',
  description:
    'កម្មវិធីតាមដានអត្រាប្តូរប្រាក់ (USD/KHR) តម្លៃមាសអន្តរជាតិ និងក្នុងស្រុក តម្លៃសាំង និងម៉ាស៊ូត ព្រមទាំងការវិភាគ ICT និងបច្ចេកទេសទីផ្សារ',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'សំណាង បូរិន',
  },
  icons: {
    icon: [
      {url: '/icon.svg', type: 'image/svg+xml'},
      {url: '/pwa-192x192.png', sizes: '192x192', type: 'image/png'},
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'សំណាង បូរិន តាមដានទីផ្សារ',
    description:
      'កម្មវិធីតាមដានអត្រាប្តូរប្រាក់ (USD/KHR) តម្លៃមាសអន្តរជាតិ និងក្នុងស្រុក តម្លៃសាំង និងម៉ាស៊ូត ព្រមទាំងការវិភាគ ICT និងបច្ចេកទេសទីផ្សារ',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'សំណាង បូរិន តាមដានទីផ្សារ',
    description:
      'កម្មវិធីតាមដានអត្រាប្តូរប្រាក់ (USD/KHR) តម្លៃមាសអន្តរជាតិ និងក្នុងស្រុក តម្លៃសាំង និងម៉ាស៊ូត ព្រមទាំងការវិភាគ ICT និងបច្ចេកទេសទីផ្សារ',
  },
};

export default function RootLayout({children}: {children: React.ReactNode}) {
  return (
    <html lang="km" className="dark" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Noto+Sans+Khmer:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 min-h-screen antialiased selection:bg-blue-600 selection:text-white transition-colors duration-150"
      >
        {children}
      </body>
    </html>
  );
}
