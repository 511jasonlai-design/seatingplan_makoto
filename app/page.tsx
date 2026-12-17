import { Suspense } from "react";
import { BoardApp } from "@/components/BoardApp";

export default function Page() {
  return (
    <Suspense fallback={<p className="loading">読み込んでいます…</p>}>
      <BoardApp />
    </Suspense>
  );
}
