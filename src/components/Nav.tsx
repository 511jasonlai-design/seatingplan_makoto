"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "./AuthGate";
import { locations, useLocation } from "./LocationProvider";

const links = [
  { href: "/", label: "配置" },
  { href: "/history", label: "履歴" },
  { href: "/roster", label: "名簿" },
  { href: "/settings", label: "設定" },
  { href: "/print", label: "印刷" },
];

export function Nav() {
  const pathname = usePathname();
  const { id, setId } = useLocation();
  const { username, logout } = useAuth();
  return (
    <header className="nav">
      <div className="nav-inner">
        <Link href="/" className="brand">
          座席配置
        </Link>
        <nav className="nav-links" aria-label="画面">
          {links.map((link) => {
            const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
            return (
              <Link key={link.href} href={link.href} className={active ? "nav-link active" : "nav-link"} aria-current={active ? "page" : undefined}>
                {link.label}
              </Link>
            );
          })}
        </nav>
        <button type="button" className="loc-tab" onClick={() => void logout()}>
          ログアウト（{username}）
        </button>
        <div className="loc-tabs" role="tablist" aria-label="拠点">
          {locations.map((location) => (
            <button
              key={location.id}
              type="button"
              role="tab"
              aria-selected={id === location.id}
              className={id === location.id ? "loc-tab active" : "loc-tab"}
              onClick={() => setId(location.id)}
            >
              {location.name}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
