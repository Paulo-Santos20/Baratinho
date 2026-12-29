import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/contexts/AuthContext";
import Footer from "@/components/Footer";
import { getSiteUrl, SITE_NAME } from "@/lib/site";

const inter = Inter({ subsets: ["latin"] });
const siteUrl = getSiteUrl();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${SITE_NAME} | As melhores ofertas da internet`,
    template: `%s | ${SITE_NAME}`,
  },
  description: "Garimpamos os maiores descontos e cupons para você.",
  applicationName: SITE_NAME,
  alternates: { canonical: "/" },
  openGraph: {
    title: `${SITE_NAME} | As melhores ofertas da internet`,
    description: "Garimpamos os maiores descontos e cupons para você.",
    url: siteUrl,
    siteName: SITE_NAME,
    locale: "pt_BR",
    type: "website",
    images: [{ url: "https://placehold.co/1200x630/f97316/ffffff?text=Baratinho", width: 1200, height: 630, alt: SITE_NAME }],
  },
  twitter: {
    card: "summary_large_image",
    title: `${SITE_NAME} | As melhores ofertas da internet`,
    description: "Garimpamos os maiores descontos e cupons para você.",
    images: ["https://placehold.co/1200x630/f97316/ffffff?text=Baratinho"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FF4D00",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className={inter.className}>
        <AuthProvider>
          <div className="flex flex-col min-h-screen">
            <div className="flex-grow">{children}</div>
            <Footer />
          </div>
        </AuthProvider>
      </body>
    </html>
  );
}
