import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import { LocationProvider } from "@/components/LocationProvider";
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
          <AppShell>{children}</AppShell>
        </LocationProvider>
      </body>
    </html>
  );
}
