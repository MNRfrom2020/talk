

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Loader2, Music } from "lucide-react";
import * as React from "react";
import { startMnrIdLogin } from "@/lib/mnr-auth";
import { Separator } from "@/components/ui/separator";

const formSchema = z.object({
  identifier: z.string().min(1, { message: "ইউজারনেম অথবা ইমেইল আবশ্যক।" }),
  password: z.string().min(1, { message: "পাসওয়ার্ড আবশ্যক।" }),
});

export default function LoginPage() {
  const [isClient, setIsClient] = React.useState(false);

  React.useEffect(() => {
    setIsClient(true);
  }, []);

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      identifier: "",
      password: "",
    },
  });

  async function onSubmit(_values: z.infer<typeof formSchema>) {
    // Password login was removed with the PHP backend, but this form still
    // accepted a username/password and then reported success without ever
    // signing anyone in. Send people to the working flow instead.
    startMnrIdLogin();
  }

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
        <CardContent>
          {/* MNR ID SSO Button */}
          <Button
            type="button"
            className="mb-4 w-full justify-start gap-3 bg-primary hover:bg-primary/90"
            onClick={() => { startMnrIdLogin(); }}
          >
            <span className="flex h-5 w-5 items-center justify-center rounded-full overflow-hidden">
              <img src="/mnr.svg" alt="MNR" className="h-full w-full object-contain" />
            </span>
            Continue with MNR ID
          </Button>

          <div className="relative mb-4 flex items-center gap-2">
            <Separator className="flex-1" />
            <span className="text-xs text-muted-foreground">অথবা username দিয়ে</span>
            <Separator className="flex-1" />
          </div>

          {isClient && (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                <FormField
                  control={form.control}
                  name="identifier"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>ইউজারনেম বা ইমেইল</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="username or email"
                          {...field}
                          disabled={form.formState.isSubmitting}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>পাসওয়ার্ড</FormLabel>
                      <FormControl>
                        <Input
                          type="password"
                          placeholder="••••••••"
                          {...field}
                          disabled={form.formState.isSubmitting}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button
                  type="submit"
                  className="w-full hover:scale-105"
                  disabled={form.formState.isSubmitting}
                >
                  {form.formState.isSubmitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      লগইন হচ্ছে...
                    </>
                  ) : (
                    "লগইন করুন"
                  )}
                </Button>
              </form>
            </Form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
