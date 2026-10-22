import { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { usePwaInstall } from "@/hooks/use-pwa-install";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Offers to install the site as an app.
 *
 * Shown only when the browser has said the app is installable and the listener
 * has not already installed it or dismissed the offer. It appears a short while
 * after load rather than immediately: an install request before the visitor has
 * seen the site is the fastest way to get the prompt ignored.
 *
 * Sits bottom-left because the player owns the bottom of the window, and the
 * notification stack already lives bottom-right.
 */
export default function InstallPrompt() {
  const { canInstall, isInstalled, isDeciding, install, dismiss } = usePwaInstall();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!canInstall) {
      setVisible(false);
      return;
    }
    // Long enough to be useful, short enough not to be in the way.
    const timer = setTimeout(() => setVisible(true), 12_000);
    return () => clearTimeout(timer);
  }, [canInstall]);

  // An install started from somewhere else (the browser's own UI, the home
  // screen) means this has nothing left to offer.
  useEffect(() => {
    if (isInstalled) setVisible(false);
  }, [isInstalled]);

  if (!visible || isInstalled) return null;

  const handleInstall = async () => {
    const outcome = await install();
    setVisible(false);
    // "dismissed" is the browser's own dismiss, which we cannot distinguish
    // from a deliberate choice, so it is remembered as well.
    if (outcome === "dismissed") dismiss();
  };

  return (
    <div
      role="dialog"
      aria-label="অ্যাপ ইনস্টল করুন"
      className={cn(
        "fixed bottom-24 left-4 z-[100] w-[calc(100%-2rem)] max-w-sm md:bottom-6",
        "rounded-lg border border-border bg-card/95 p-3 shadow-lg backdrop-blur",
        "flex items-start gap-3",
      )}
    >
      <Download className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />

      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">অ্যাপটি ইনস্টল করুন</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          ইন্সটল করলে ইন্টারনেট না থাকলেও শোনা যাবে, আর অ্যাপটি আলাদা উইন্ডোতে খুলবে।
        </p>

        <div className="mt-2 flex items-center gap-2">
          <Button size="sm" onClick={handleInstall} disabled={isDeciding}>
            {isDeciding ? "ইনস্টল হচ্ছে…" : "ইনস্টল করুন"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setVisible(false);
              dismiss();
            }}
          >
            পরে
          </Button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          setVisible(false);
          dismiss();
        }}
        aria-label="বন্ধ করুন"
        className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
