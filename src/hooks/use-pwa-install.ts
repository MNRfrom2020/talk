import { useCallback, useEffect, useState } from "react";

/**
 * Install the site as an app.
 *
 * The browser only offers this through a one-shot `beforeinstallprompt` event
 * that must be captured while the page is loading, so the decision is stashed
 * here and replayed when the listener is finally ready.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "pwa_install_dismissed_at";
/** Ask again after this long, in case the reason to install was not obvious. */
const REASK_AFTER_MS = 90 * 24 * 60 * 60 * 1000;

export type InstallState = {
  /** The browser will allow an install right now. */
  canInstall: boolean;
  /** Already running as an installed app. */
  isInstalled: boolean;
  /** The listener dismissed this before. */
  isDismissed: boolean;
  /** Only set once the browser has said yes or no. */
  isDeciding: boolean;
  install: () => Promise<"accepted" | "dismissed" | "unavailable">;
  dismiss: () => void;
};

const isStandalone = (): boolean => {
  if (typeof window === "undefined") return false;
  // display-mode is the standard check; the iOS prefixed one is the only
  // signal Safari offers.
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    // iOS Safari does not fire display-mode for home screen apps.
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
};

const wasDismissed = (): boolean => {
  try {
    const at = localStorage.getItem(DISMISS_KEY);
    if (!at) return false;
    // An old dismissal should not silence the prompt forever; a site that
    // changed enough to prompt again deserves a second chance.
    return Date.now() - Number(at) < REASK_AFTER_MS;
  } catch {
    return false;
  }
};

export function usePwaInstall(): InstallState {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(isStandalone);
  const [isDismissed, setIsDismissed] = useState(wasDismissed);
  const [isDeciding, setIsDeciding] = useState(false);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      // Chrome fires this instead of showing its own mini-infobar. Preventing
      // the default is what allows the choice to be made later, in our own UI.
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      // Confirmed by the OS, so this is no longer guesswork.
      setIsInstalled(true);
      setDeferred(null);
      try {
        localStorage.removeItem(DISMISS_KEY);
      } catch {
        // Storage being unavailable is not a reason to fail.
      }
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // A desktop window resized across the threshold can become installable
    // without a reload.
    const media = window.matchMedia?.("(display-mode: standalone)");
    media?.addEventListener?.("change", onInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      media?.removeEventListener?.("change", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return "unavailable";
    setIsDeciding(true);
    try {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      if (outcome === "accepted") setIsInstalled(true);
      // The browser allows exactly one prompt per event; drop it either way.
      setDeferred(null);
      return outcome;
    } catch {
      setDeferred(null);
      return "unavailable";
    } finally {
      setIsDeciding(false);
    }
  }, [deferred]);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Not being able to remember the choice only means it may reappear.
    }
  }, []);

  return {
    // Nothing to offer when it is already installed, already dismissed, or the
    // browser never said it could be installed.
    canInstall: Boolean(deferred) && !isInstalled && !isDismissed,
    isInstalled,
    isDismissed,
    isDeciding,
    install,
    dismiss,
  };
}
