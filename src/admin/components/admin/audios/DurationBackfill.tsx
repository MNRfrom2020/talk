import { useState } from "react";
import { Button } from "@admin/components/ui/button";
import { Progress } from "@admin/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@admin/components/ui/alert";
import {
  backfillDurations,
  getPodcastsMissingDuration,
} from "@admin/lib/data";
import { useToast } from "@admin/hooks/use-toast";

/**
 * One-time tool: read every episode's length and store it in the database.
 *
 * The length lives in the audio file's own metadata, so this only asks each
 * file for its header — a couple of kilobytes — and nothing is ever played.
 * Once stored, every card can show "৩২:১৫" without opening the file again.
 *
 * Safe to run more than once: it only picks up episodes with no duration, and
 * it saves as it goes, so an interrupted run keeps whatever it had done.
 */
export default function DurationBackfill() {
  const { toast } = useToast();
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState<string | null>(null);

  const start = async () => {
    setRunning(true);
    setDone(0);
    setTotal(0);
    setCurrent(null);

    try {
      const pending = await getPodcastsMissingDuration();
      setTotal(pending.length);

      if (pending.length === 0) {
        toast({
          title: "Nothing to do",
          description: "প্রতিটি অডিওর সময়ই আগে থেকেই সেভ আছে।",
        });
        return;
      }

      const result = await backfillDurations(pending, (completed, _total, episode) => {
        setDone(completed);
        setCurrent(episode.title);
      });

      toast({
        title: "সময় সেভ সম্পন্ন",
        description: `${result.saved}টি সেভ হয়েছে, ${result.failed}টি পাওয়া যায়নি।`,
      });
    } catch (error) {
      console.error("Duration backfill failed:", error);
      toast({
        variant: "destructive",
        title: "সময় সেভ করা যায়নি",
        description: error instanceof Error ? error.message : "অজানা সমস্যা।",
      });
    } finally {
      setRunning(false);
      setCurrent(null);
    }
  };

  const percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <Alert>
      <AlertTitle>অডিওর সময় সেভ করুন</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          প্রতিটি অডিওর দৈর্ঘ্য তার ফাইলের metadata থেকে পড়া হয় — কোনো অডিও বাজানো
          হয় না, শুধু প্রথম কয়েক কিলোবাইট নেওয়া হয়। একবার সেভ হলে প্রতিটি কার্ডে
          সময় দেখা যাবে।
        </p>

        {running ? (
          <div className="space-y-2">
            <Progress value={percent} className="h-2" />
            <p className="text-xs text-muted-foreground">
              {done} / {total} সম্পন্ন{current ? ` — ${current}` : ""}
            </p>
          </div>
        ) : (
          <Button size="sm" variant="outline" onClick={start}>
            যেসবের সময় নেই, সেগুলোর সময় সেভ করুন
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}