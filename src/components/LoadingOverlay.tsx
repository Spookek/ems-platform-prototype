"use client";

import React, { useEffect, useState } from "react";

export default function LoadingOverlay(): React.ReactElement | null {
  const [visible, setVisible] = useState(true);
  const [progress, setProgress] = useState(0);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    let hideTimer: any = null;
    const onStart = () => {
      setVisible(true);
      setClosing(false);
      setProgress(0);
    };
    const onProgress = (e: Event) => {
      const detail = (e as CustomEvent).detail as { loaded?: number; total?: number; ratio?: number } | undefined;
      const r = Math.max(0, Math.min(1, detail?.ratio ?? 0));
      setProgress(r);
    };
    const onDone = () => {
      // Smooth fade out
      setProgress(1);
      setClosing(true);
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setVisible(false), 450);
    };
    window.addEventListener("ems-loading-start", onStart as EventListener);
    window.addEventListener("ems-loading-progress", onProgress as EventListener);
    window.addEventListener("ems-loading-done", onDone as EventListener);
    return () => {
      window.removeEventListener("ems-loading-start", onStart as EventListener);
      window.removeEventListener("ems-loading-progress", onProgress as EventListener);
      window.removeEventListener("ems-loading-done", onDone as EventListener);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  if (!visible) return null;

  const pct = Math.round(progress * 100);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "linear-gradient(180deg, rgba(2,6,23,0.95), rgba(2,6,23,0.92))",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 4000,
        color: "#e5e7eb",
        transition: "opacity 380ms ease",
        opacity: closing ? 0 : 1,
        pointerEvents: "auto",
      }}
    >
      {/* Simple looping spinner */}
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: "999px",
          border: "4px solid rgba(255,255,255,0.15)",
          borderTopColor: "#60a5fa",
          animation: "ems-spin 1s linear infinite",
          marginBottom: 18,
        }}
      />
      <div style={{ fontSize: 14, marginBottom: 8 }}>Loading assets… {pct}%</div>
      <div
        style={{
          width: "min(420px, 80vw)",
          height: 10,
          borderRadius: 999,
          background: "rgba(255,255,255,0.08)",
          overflow: "hidden",
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.06)",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            background: "linear-gradient(90deg, #60a5fa, #34d399)",
            borderRadius: 999,
            transition: "width 220ms ease",
          }}
        />
      </div>
      {/* Inline keyframes for spinner */}
      <style>{`
        @keyframes ems-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
