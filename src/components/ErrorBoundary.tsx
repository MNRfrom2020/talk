import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  /** Shown instead of the default screen, e.g. a smaller inline notice. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Keep the error out of the UI, used for a section that can just hide. */
  onError?: (error: Error, info: ErrorInfo) => void;
};

type State = { error: Error | null };

/**
 * React unmounts the whole tree when a render throws, and there is no built-in
 * recovery — the user just gets a blank page. This catches it, explains what
 * happened and offers a way back.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled UI error:", error, info.componentStack);
    this.props.onError?.(error, info);
  }

  reset = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.fallback) return this.props.fallback(error, this.reset);

    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background p-6 text-foreground">
        <div className="max-w-md space-y-4 text-center">
          <h1 className="font-headline text-2xl font-bold tracking-tight">
            একটি সমস্যা হয়েছে
          </h1>
          <p className="text-sm text-muted-foreground">
            অ্যাপটি একটি অপ্রত্যাশিত সমস্যায় থেমে গেছে। আপনার ডেটা নিরাপদ আছে — পেজটি
            আবার চালু করলেই সব ঠিক আছে।
          </p>
          <pre className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-3 text-left text-xs text-muted-foreground">
            {error.message}
          </pre>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={this.reset}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              আবার চেষ্টা করুন
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              পেজ রিফ্রেশ করুন
            </button>
          </div>
        </div>
      </div>
    );
  }
}
