import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AlertCircle, Music } from "lucide-react";
import { startMnrIdLogin } from "@/lib/mnr-auth";

const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "আপনি লগইন বাতিল করেছেন। অনুগ্রহ করে আবার চেষ্টা করুন।",
  account_disabled: "এই একাউন্টটি নিষ্ক্রিয় করা হয়েছে।",
  invalid_state: "লগইন সেশন মেয়াদোত্তীর্ণ হয়েছে। আবার চেষ্টা করুন।",
  token_exchange_failed: "MNR ID থেকে লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।",
};

export default function LoginPage() {
  const [searchParams] = useSearchParams();
  const errorCode = searchParams.get("error");
  const errorMessage = errorCode
    ? ERROR_MESSAGES[errorCode] ||
      "লগইন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।"
    : null;

  return (
    <div className="flex min-h-screen items-center justify-center bg-secondary/50 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mb-4 flex items-center justify-center">
            <Music className="h-10 w-10 text-primary" />
          </div>
          <CardTitle className="text-2xl">{import.meta.env.VITE_APP_HEADER || "MNR Talk"}</CardTitle>
          <CardDescription>
            দু:খিত, নতুন একাউন্ট তৈরির কোনো অপশন নেই। অনুগ্রহ করে আপনার গেস্ট একাউন্টই ব্যবহার চালিয়ে যান। জাযাকাল্লাহু খাইরান।
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {errorMessage && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}
          <Button
            type="button"
            className="w-full justify-start gap-3 bg-primary hover:bg-primary/90"
            onClick={() => startMnrIdLogin()}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full overflow-hidden">
              <img src="/mnr.svg" alt="MNR" className="h-full w-full object-contain" />
            </span>
            Continue with MNR ID
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
