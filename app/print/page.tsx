import { Suspense } from "react";
import { PrintApp } from "@/components/PrintApp";

export default function Page() {
  return (
    <Suspense fallback={<p className="loading">読み込んでいます…</p>}>
      <PrintApp />
    </Suspense>
  );
}
