"use client";

import { usePathname } from "next/navigation";
import { AuthGate } from "./AuthGate";
import { Nav } from "./Nav";

const OPEN_PATH = /^\/(teams(\/.*)?|privacy|terms)$/;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  if (process.env.NODE_ENV === "development" && pathname === "/trial") return children;
  if (OPEN_PATH.test(pathname)) return children;
  return (
    <AuthGate>
      <Nav />
      {children}
    </AuthGate>
  );
}