import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { headers } from 'next/headers'
import { AppMobileNav } from '@/components/app-mobile-nav'
import { AppShell } from '@/components/app-shell'
import { AppSidebar } from '@/components/app-sidebar'
import { Toaster } from '@/components/ui/toast'
import { TITLE_TEMPLATE } from '@/lib/page-title'
import './globals.css'

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] })
const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
}

export const metadata: Metadata = {
  // Every tab reads "<page> | MixInKey"; a layout that sets its own title repeats the template for the pages below it.
  title: { default: 'MixInKey', template: TITLE_TEMPLATE },
  description: 'Plan DJ sets in key: check track compatibility, build setlists, prep gigs and perform.',
  icons: {
    icon: [
      {
        url: '/icon-light-32x32.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.svg',
        type: 'image/svg+xml',
      },
    ],
    apple: '/apple-icon.png',
  },
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const headersList = await headers()
  const initialPathname = headersList.get('x-pathname') ?? '/'

  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} bg-background`}>
      <body className="font-sans antialiased">
        <AppSidebar initialPathname={initialPathname} />
        <AppMobileNav initialPathname={initialPathname} />
        <AppShell>{children}</AppShell>
        <Toaster />
        {/* The analytics script only exists on Vercel; elsewhere (next start, mock-mode QA) it 404s. */}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  )
}
