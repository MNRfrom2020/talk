import { HardDrive, ShieldCheck, ShieldOff } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { formatBytes, toBengaliDigits } from "@/lib/format";
import type { StorageTotals } from "@/hooks/use-storage-manager";
import type { StorageQuota } from "@/lib/storage-usage";

/**
 * The storage summary card shown at the top of both the files and storage tabs,
 * where the listener comes to read numbers and act on them.
 *
 * Two numbers, deliberately not one:
 *
 *   - the downloads' own total, summed from sizes we measured. Exact, and it
 *     counts nothing but audio.
 *   - the browser's quota figure, which includes the cover cache, the service
 *     worker caches and anything else under this origin.
 *
 * Adding the downloads to the quota usage would produce a total that is
 * internally inconsistent, so the quota is shown as the context the downloads
 * sit in rather than as a share of a bar.
 */

const WARNING_AT = 0.8;
const CRITICAL_AT = 0.95;

/** Filled part of the quota bar, which has to say "nearly full" in colour. */
const barColor = (fraction: number | null): string => {
  if (fraction === null) return "bg-primary";
  if (fraction >= CRITICAL_AT) return "bg-destructive";
  if (fraction >= WARNING_AT) return "bg-amber-500";
  return "bg-primary";
};

interface StorageSummaryProps {
  totals: StorageTotals;
  quota: StorageQuota | null;
  onManageClick?: () => void;
  /** Turns the status row's own button on. Omitted where there is no handler. */
  onRequestPersistence?: () => void;
  /** While the browser is deciding on `persist()`. */
  requesting?: boolean;
}

export function StorageSummary({
  totals,
  quota,
  onManageClick,
  onRequestPersistence,
  requesting = false,
}: StorageSummaryProps) {
  const fraction = quota?.usedFraction ?? null;
  const critical = fraction !== null && fraction >= CRITICAL_AT;
  const warning = fraction !== null && fraction >= WARNING_AT;

  return (
    <section
      aria-label="স্টোরেজ সারাংশ"
      className="rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-headline text-lg font-semibold">
          <HardDrive className="h-5 w-5" aria-hidden="true" />
          স্টোরেজ
        </h2>
        {onManageClick && (
          <Button variant="ghost" size="sm" onClick={onManageClick}>
            বিস্তারিত
          </Button>
        )}
      </div>

      <p className="mt-3 text-2xl font-semibold tabular-nums">
        {formatBytes(totals.downloadBytes)}
        <span className="ml-2 text-sm font-normal text-muted-foreground">
          {toBengaliDigits(totals.fileCount)}টি অডিও
        </span>
      </p>

      {fraction !== null && quota?.quotaBytes ? (
        <div className="mt-4">
          <div className="mb-1.5 flex items-baseline justify-between text-xs text-muted-foreground">
            <span className="tabular-nums">
              {formatBytes(quota.usageBytes)} / {formatBytes(quota.quotaBytes)}
            </span>
            <span className="tabular-nums">{toPercent(fraction)}</span>
          </div>
          <Progress value={fraction * 100} className="h-2" indicatorClassName={barColor(fraction)} />
          <p className="mt-1.5 text-xs text-muted-foreground">
            এটি এই সাইটের সব কিছুর হিসাব — ছবির ক্যাশ ও অন্যান্য ক্যাশও গোনা হয়, শুধু
            অডিও নয়। তাই অডিওর যোগফলের চেয়ে সংখ্যা বেশি দেখাবে।
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          ব্রাউজার এই ডিভাইসে কত জায়গা বরাদ্দ করেছে তা বলছে না।
        </p>
      )}

      {critical && (
        <p className="mt-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
          জায়গা প্রায় শেষ। কিছু ফাইল মুছে ডাউনলোড চালিয়ে নিন।
        </p>
      )}
      {!critical && warning && (
        <p className="mt-3 rounded-md bg-amber-500/10 px-3 py-2 text-sm text-amber-600 dark:text-amber-400">
          জায়গা কমে আসছে। কিছু ফাইল মুছে ফাঁকা করে নিন।
        </p>
      )}

      <PersistenceStatus
        quota={quota}
        onRequest={onRequestPersistence}
        requesting={requesting}
      />
    </section>
  );
}

/**
 * The card's persistence state, as one row.
 *
 * This used to be two: a status line inside the card and, below the card, an
 * amber box repeating the same warning with the only button on the screen — so
 * the listener read the same sentence twice to find one control. The button now
 * lives in the row it belongs to.
 */
function PersistenceStatus({
  quota,
  onRequest,
  requesting = false,
}: {
  quota: StorageQuota | null;
  onRequest?: () => void;
  requesting?: boolean;
}) {
  if (!quota || quota.persisted === "unsupported") return null;

  if (quota.persisted === "granted") {
    return (
      <div className="mt-4 flex items-start gap-2.5 border-t border-border pt-4">
        <ShieldCheck
          className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
          aria-hidden="true"
        />
        <div className="min-w-0 text-sm">
          <p className="font-medium">সুরক্ষিত স্টোরেজ চালু</p>
          <p className="text-muted-foreground">
            ফোনে জায়গা কমে গেলেও ব্রাউজার আপনার ডাউনলোড মুছবে না।
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-amber-500/30 bg-amber-500/[0.06] px-3 py-2.5">
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium">সুরক্ষিত স্টোরেজ বন্ধ</p>
          <p className="text-xs text-muted-foreground">
            জায়গা কমলে ব্রাউজার ফাইল মুছে দিতে পারে
          </p>
        </div>
      </div>
      {onRequest && (
        <Button size="sm" className="h-8 shrink-0" onClick={onRequest} disabled={requesting}>
          {requesting ? "চালু হচ্ছে…" : "চালু করুন"}
        </Button>
      )}
    </div>
  );
}

const toPercent = (fraction: number): string =>
  `${new Intl.NumberFormat("bn-BD", { maximumFractionDigits: 0 }).format(
    Math.round(fraction * 100),
  )}%`;
