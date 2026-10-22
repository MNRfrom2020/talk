

import { Link, useLocation } from "react-router-dom";
import { User, Download, Info } from "lucide-react";
import { Button } from "../ui/button";
import { useUser } from "@/context/UserContext";
import { Avatar, AvatarFallback, AvatarImage } from "../ui/avatar";
import { cn } from "@/lib/utils";
import { DisclaimerDialog } from "./DisclaimerDialog";
import { LoginOptionsDialog } from "../auth/LoginOptionsDialog";

function UserAvatar({ className }: { className?: string }) {
  const { user } = useUser();
  return (
    <Avatar className={cn("h-8 w-8", className)}>
      <AvatarImage src={user.avatar ?? undefined} alt={user.name} />
      <AvatarFallback>{user.name?.[0].toUpperCase()}</AvatarFallback>
    </Avatar>
  );
}

export default function MobileHeader() {
  const { user } = useUser();
  const location = useLocation();

  const profileButtonContent = (
     <Button variant="ghost" size="icon" className="rounded-full">
        <UserAvatar />
        <span className="sr-only">Profile</span>
    </Button>
  );
  
  const loginButtonContent = (
     <Button variant="ghost" size="icon" className="rounded-full">
        <User className="h-5 w-5" />
        <span className="sr-only">Login</span>
    </Button>
  );

  return (
    <div
      className="fixed left-0 right-0 top-0 z-40 p-2 md:hidden"
      // Clears the notch and the status bar. Without this the first row of
      // buttons sits under the island on a newer iPhone and cannot be tapped.
      style={{
        paddingTop: "calc(var(--safe-area-top) + 0.5rem)",
        paddingLeft: "calc(var(--safe-area-left) + 0.5rem)",
        paddingRight: "calc(var(--safe-area-right) + 0.5rem)",
      }}
    >
      <header className="flex items-center justify-between rounded-full bg-secondary px-2 py-1">
        <Link to="/"
          className="flex items-center gap-2 rounded-full bg-transparent px-3 py-2"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 192 171.000002"
            preserveAspectRatio="xMidYMid meet"
            className="h-8 w-8"
          >
            <path
              fill="#f41212"
              d="M149.06 94.19 76.86 94.36l14.84 25.57 98.12-.22-68.58-118.16-19.41 11.26 47.23 81.38Z"
            />
            <path
              fill="#009f0b"
              d="m2.14 50.25 68.58 118.16 19.42-11.26-47.23-81.41 72.2-0.16-14.84-25.57-98.12.22Z"
            />
          </svg>
          <h1 className="text-xl font-bold font-headline">{import.meta.env.VITE_APP_HEADER || "Talk"}</h1>
        </Link>
        <div className="flex items-center gap-1 rounded-full bg-transparent p-1">
          <DisclaimerDialog>
             <Button
                variant="ghost"
                size="icon"
                className="rounded-full"
              >
                <Info className="h-5 w-5" />
                <span className="sr-only">Disclaimer</span>
              </Button>
            </DisclaimerDialog>
            <span className="text-muted-foreground">।</span>
           {/* Surprise Me lost this slot to Downloads, which had no way in at
               all. The bottom bar has no room for a sixth item, and it is the
               only place a phone user can reach their downloads. */}
           <Link
             to="/downloads"
             aria-current={location.pathname === "/downloads" ? "page" : undefined}
           >
             <Button
              variant="ghost"
              size="icon"
              className="rounded-full"
            >
              <Download className="h-5 w-5" />
              <span className="sr-only">Downloads</span>
            </Button>
          </Link>
          <span className="text-muted-foreground">।</span>
           {user.isLoggedIn ? (
              <Link to="/profile" >
                {profileButtonContent}
              </Link>
            ) : (
              <LoginOptionsDialog>
                {loginButtonContent}
              </LoginOptionsDialog>
            )}
        </div>
      </header>
    </div>
  );
}
