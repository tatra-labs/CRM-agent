import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Tatra Assessment",
  description: "CRM normalization, agents, and graph memory demo",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
