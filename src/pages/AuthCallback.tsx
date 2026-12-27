import { useEffect, useState, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * The server callback completes the OAuth exchange and redirects straight
 * into the app. This page only reports an error passed in the query string.
 */
const ERROR_MESSAGES: Record<string, string> = {
  access_denied: "আপনি লগইন বাতিল করেছেন। অনুগ্রহ করে আবার চেষ্টা করুন।",
  account_disabled: "এই একাউন্টটি নিষ্ক্রিয় করা হয়েছে।",
  invalid_state: "লগইন সেশন মেয়াদোত্তীর্ণ হয়েছে। আবার চেষ্টা করুন।",
  token_exchange_failed: "MNR ID থেকে লগইন সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।",
};

export default function AuthCallback() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) return;
    handled.current = true;

    const errorParam = searchParams.get("error");
    if (errorParam) {
      setError(
        ERROR_MESSAGES[errorParam] ||
          "লগইন করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।",
      );
      return;
    }

    // No error and no client-side exchange: the server owns the callback.
    navigate("/", { replace: true });
  }, [searchParams, navigate]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4 bg-secondary/30">
        <div className="w-full max-w-sm space-y-4">
          <Alert variant="destructive" className="border-2">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>লগইন ব্যর্থ হয়েছে</AlertTitle>
            <AlertDescription className="mt-2">{error}</AlertDescription>
          </Alert>
          <Button
            className="w-full py-6 text-lg hover:scale-[1.02] transition-transform"
            variant="outline"
            onClick={() => navigate("/login", { replace: true })}
          >
            লগইন পেজে ফিরুন
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background">
      <div className="relative">
        <Loader2 className="h-16 w-16 animate-spin text-primary opacity-20" />
        <Loader2 className="absolute inset-0 h-16 w-16 animate-spin text-primary [animation-delay:-0.3s]" />
      </div>
      <div className="text-center space-y-2">
        <p className="text-xl font-medium">MNR ID যাচাই করা হচ্ছে</p>
        <p className="text-sm text-muted-foreground animate-pulse">অনুগ্রহ করে অপেক্ষা করুন...</p>
      </div>
    </div>
  );
}
