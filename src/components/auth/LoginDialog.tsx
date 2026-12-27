import { useState, type ReactNode } from "react";
import { startMnrIdLogin } from "@/lib/mnr-auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export function LoginDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);

  const handleLogin = () => {
    setOpen(false);
    startMnrIdLogin();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>লগইন করুন</DialogTitle>
          <DialogDescription>
            দু:খিত, নতুন একাউন্ট তৈরির কোনো অপশন নেই। অনুগ্রহ করে আপনার গেস্ট একাউন্টই ব্যবহার চালিয়ে যান। জাযাকাল্লাহু খাইরান।
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          className="w-full justify-start gap-3 bg-primary hover:bg-primary/90"
          onClick={handleLogin}
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full overflow-hidden">
            <img src="/mnr.svg" alt="MNR" className="h-full w-full object-contain" />
          </span>
          Continue with MNR ID
        </Button>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>
            বাতিল করুন
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
