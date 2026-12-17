import type { Metadata } from "next";
import { LocationProvider } from "@/components/LocationProvider";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "座席配置",
  description: "日付と時間ごとの座席・作業場所を記録します",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body>
        <LocationProvider>
          <Nav />
          {children}
        </LocationProvider>
      </body>
    </html>
  );
}
