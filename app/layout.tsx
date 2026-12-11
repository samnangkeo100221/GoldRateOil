import type {Metadata, Viewport} from 'next';
import {Plus_Jakarta_Sans, Noto_Sans_Khmer, JetBrains_Mono} from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
});

const notoKhmer = Noto_Sans_Khmer({
  subsets: ['khmer'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-khmer',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
});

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
    <html
      lang="km"
      className={`dark ${plusJakarta.variable} ${notoKhmer.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <body
        suppressHydrationWarning
        className="bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 min-h-screen antialiased selection:bg-blue-600 selection:text-white transition-colors duration-150"
      >
        {children}
      </body>
    </html>
  );
}
