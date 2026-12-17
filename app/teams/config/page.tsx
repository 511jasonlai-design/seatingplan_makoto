"use client";

import { useEffect, useState } from "react";

const APP_URL = "https://zaseki-hyo.apps.grok.bot";

export default function TeamsConfigPage() {
  const [message, setMessage] = useState("Teams に接続しています…");

  useEffect(() => {
    let cancel = false;
    const timer = setTimeout(() => {
      if (!cancel) setMessage("この画面は Microsoft Teams のタブ追加から開いてください。");
    }, 4000);
    void (async () => {
      try {
        const { app, pages } = await import("@microsoft/teams-js");
        await app.initialize();
        pages.config.registerOnSaveHandler((saveEvent) => {
          void pages.config
            .setConfig({
              suggestedDisplayName: "座席配置",
              entityId: "seating",
              contentUrl: APP_URL,
              websiteUrl: APP_URL,
            })
            .then(() => saveEvent.notifySuccess())
            .catch(() => saveEvent.notifyFailure("設定できませんでした"));
        });
        await pages.config.setValidityState(true);
        if (!cancel) setMessage("保存を押すと、このチャネルに座席配置を追加します。");
        clearTimeout(timer);
      } catch {
        if (!cancel) setMessage("この画面は Microsoft Teams のタブ追加から開いてください。");
      }
    })();
    return () => {
      cancel = true;
      clearTimeout(timer);
    };
  }, []);

  return (
    <main className="auth-wrap">
      <section className="auth-card">
        <h1>座席配置</h1>
        <p>{message}</p>
      </section>
    </main>
  );
}