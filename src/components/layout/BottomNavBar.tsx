

import { Link as NextLink } from "react-router-dom";
import { useLocation } from "react-router-dom";
import { Grid, Home, Library, MicVocal, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { SearchDialog } from "../search/SearchDialog";

export default function BottomNavBar() {
  const { pathname } = useLocation();
  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-5 border-t border-border/50 bg-card/80 backdrop-blur-sm md:hidden"
    // Grows by the home-indicator inset instead of being a fixed 64px, so the
    // icons clear the bar on every iPhone while staying 64px on a desktop
    // browser and Android where the inset is zero.
    style={{
      height: "var(--bottom-nav-height)",
      paddingBottom: "var(--safe-area-bottom)",
      paddingLeft: "var(--safe-area-left)",
      paddingRight: "var(--safe-area-right)",
    }}>
      <NavItem
        href="/"
        label="Home"
        icon={Home}
        isActive={pathname === "/"}
      />
      <SearchDialog>
        <button className="flex flex-col items-center justify-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground">
          <Search className="h-6 w-6" />
          <span>Search</span>
        </button>
      </SearchDialog>
      <NavItem
        href="/categories"
        label="Categories"
        icon={Grid}
        isActive={pathname.startsWith("/categories")}
      />
      <NavItem
        href="/artists"
        label="Artists"
        icon={MicVocal}
        isActive={
          pathname.startsWith("/artists") ||
          pathname.startsWith("/platforms")
        }
      />
      <NavItem
        href="/library"
        label="Library"
        icon={Library}
        isActive={pathname === "/library" || pathname.startsWith("/playlists")}
      />
    </div>
  );
}

interface NavItemProps {
  href: string;
  label: string;
  icon: React.ElementType;
  isActive?: boolean;
}

function NavItem({ href, label, icon: Icon, isActive }: NavItemProps) {
  return (
    <NextLink to={href}
      className={cn(
        "flex flex-col items-center justify-center gap-1 text-xs transition-colors",
        isActive
          ? "text-primary"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      <Icon className="h-6 w-6" />
      <span>{label}</span>
    </NextLink>
  );
}
