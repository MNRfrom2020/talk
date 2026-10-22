import { HardDrive, ShieldCheck, ShieldAlert, ShieldOff } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { formatBytes, toBengaliDigits } from "@/lib/format";
import type { StorageTotals } from "@/hooks/use-storage-manager";
import type { StorageQuota } from "@/lib/storage-usage";

/**
 * The bar at the top of the storage screen.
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

interface StorageSummaryProps {
  totals: StorageTotals;
  quota: StorageQuota | null;
  onManageClick?: () => void;
}

export function StorageSummary({ totals, quota, onManageClick }: StorageSummaryProps) {
  const fraction = quota?.usedFraction ?? null;
  const critical = fraction !== null && fraction >= CRITICAL_AT;
  const warning = fraction !== null && fraction >= WARNING_AT;

  const usedColor = critical
    ? "bg-destructive"
    : warning
      ? "bg-amber-500"
      : "bg-primary";

  return (
    <section
      aria-label="স্টোরেজ সারাংশ"
      className="rounded-lg border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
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
            <span>
              {formatBytes(quota.usageBytes)} / {formatBytes(quota.quotaBytes)}
            </span>
            <span className="tabular-nums">{toPercent(fraction)}</span>
          </div>
          <Progress value={fraction * 100} className="h-2" indicatorClassName={usedColor} />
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

      <PersistenceStatus quota={quota} />
    </section>
  );
}

function PersistenceStatus({ quota }: { quota: StorageQuota | null }) {
  if (!quota || quota.persisted === "unsupported") return null;

  const granted = quota.persisted === "granted";

  return (
    <div className="mt-4 flex items-start gap-2.5 border-t border-border pt-4">
      {granted ? (
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
      ) : (
        <ShieldOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      )}
      <div className="min-w-0 text-sm">
        <p className="font-medium">
          {granted ? "সুরক্ষিত স্টোরেজ চালু" : "সুরক্ষিত স্টোরেজ বন্ধ"}
        </p>
        <p className="text-muted-foreground">
          {granted
            ? "ফোনে জায়গা কমে গেলেও ব্রাউজার আপনার ডাউনলোড মুছবে না।"
            : "জায়গা কমে গেলে ব্রাউজার ডাউনলোড মুছে দিতে পারে। চালু করলে ডাউনলোড নিরাপদ থাকবে।"}
        </p>
      </div>
    </div>
  );
}

/** The screen's own request button, kept beside the status it explains. */
export function PersistenceCard({
  quota,
  onRequest,
  requesting,
}: {
  quota: StorageQuota | null;
  onRequest: () => void;
  requesting: boolean;
}) {
  if (!quota || quota.persisted === "unsupported") return null;
  if (quota.persisted === "granted") return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4">
      <div className="flex items-start gap-2.5 text-sm">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>
          ডাউনলোড হারানোর ঝুঁকি আছে। ব্রাউজারকে বলে দিলে জায়গা কমলেও ডাউনলোড মুছবে না।
        </span>
      </div>
      <Button size="sm" onClick={onRequest} disabled={requesting}>
        {requesting ? "চালু হচ্ছে…" : "সুরক্ষিত স্টোরেজ চালু করুন"}
      </Button>
    </div>
  );
}

const toPercent = (fraction: number): string =>
  `${new Intl.NumberFormat("bn-BD", { maximumFractionDigits: 0 }).format(
    Math.round(fraction * 100),
  )}%`;