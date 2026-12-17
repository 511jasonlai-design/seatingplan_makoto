"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="page">
      <h1>画面を表示できません</h1>
      <button type="button" className="btn primary" onClick={reset}>
        やり直す
      </button>
    </div>
  );
}
