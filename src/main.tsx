import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

import { registerSW } from "virtual:pwa-register";
import { pruneStaleImageCaches } from "./lib/image-cache";

/**
 * Show an update prompt instead of reloading behind the user's back. The
 * previous `autoUpdate` setup called window.location.reload() as soon as a
 * deploy landed, which interrupted playback and threw away the queue.
 */
const updateServiceWorker = registerSW({
  immediate: true,
  onNeedRefresh() {
    const apply = () => {
      void updateServiceWorker(true).then(() => {
        window.location.reload();
      });
    };

    // Don't interrupt someone who is listening.
    const audio = document.querySelector("audio");
    if (audio && !audio.paused) {
      const banner = document.createElement("div");
      banner.setAttribute("role", "status");
      Object.assign(banner.style, {
        position: "fixed",
        left: "50%",
        bottom: "96px",
        transform: "translateX(-50%)",
        zIndex: "9999",
        display: "flex",
        gap: "12px",
        alignItems: "center",
        padding: "10px 14px",
        borderRadius: "10px",
        background: "#1f1f1f",
        color: "#f5f5f5",
        fontSize: "14px",
        boxShadow: "0 8px 24px rgba(0,0,0,.35)",
      } satisfies Partial<CSSStyleDeclaration>);

      const text = document.createElement("span");
      text.textContent = "নতুন আপডেট পাওয়া গেছে";
      const later = document.createElement("button");
      later.textContent = "পরে";
      later.style.cssText = "background:none;border:0;color:#a78bfa;cursor:pointer;font:inherit";
      later.onclick = () => banner.remove();

      const now = document.createElement("button");
      now.textContent = "এখনই";
      now.style.cssText = "background:#a78bfa;border:0;color:#111;cursor:pointer;font:inherit;padding:4px 10px;border-radius:6px";
      now.onclick = () => { banner.remove(); apply(); };

      banner.append(text, later, now);
      document.body.appendChild(banner);
      return;
    }

    if (window.confirm("নতুন আপডেট পাওয়া গেছে। এখনই আপডেট করবেন?")) {
      apply();
    }
  },
});

// Best-effort, once per load, and deliberately not awaited: nothing on screen
// depends on it, and a slow or unavailable CacheStorage must not delay render.
void pruneStaleImageCaches();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* Outermost boundary: without it any render error blanks the page. */}
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);
