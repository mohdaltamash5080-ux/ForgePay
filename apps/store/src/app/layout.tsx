import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/noto-sans-devanagari';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Chai Kart, a ForgePay demo store',
  description: 'A pretend tea shop that shows how a website takes payments with ForgePay.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col">
        <p className="bg-ink px-4 py-2 text-center text-sm text-white">
          <strong className="font-semibold">This is a demo.</strong> Nothing is for sale and no real
          money moves.
        </p>
        {children}
      </body>
    </html>
  );
}
