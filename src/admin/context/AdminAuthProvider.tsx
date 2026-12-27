import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "@/context/UserContext";
import type { Admin } from "@admin/lib/types";
import { AdminAuthContext } from "./AdminAuthContext";

interface MeResponse {
  id: string;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
  adminRole: string | null;
}

export const AdminAuthProvider = ({ children }: { children: ReactNode }) => {
  const { logout } = useUser();
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;

    const deny = () => {
      if (cancelled) return;
      setAdmin(null);
      if (window.location.pathname.startsWith("/antro/admin")) {
        navigate("/", { replace: true });
      }
    };

    const resolveAdmin = async () => {
      try {
        const response = await fetch("/api/me", { credentials: "include" });
        if (cancelled) return;

        if (!response.ok) {
          deny();
          return;
        }

        const me = (await response.json()) as MeResponse;
        if (cancelled) return;

        if (!me || me.isAdmin !== true || !me.adminRole) {
          deny();
          return;
        }

        setAdmin({
          id: me.id,
          uid: me.id,
          name: me.displayName ?? "",
          email: me.email ?? "",
          avatar: me.avatarUrl ?? "",
          username: me.displayName ?? me.email ?? "",
          role: me.adminRole,
          adminRole: me.adminRole,
        } as Admin);
      } catch (error) {
        console.error("Failed to verify admin session", error);
        deny();
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void resolveAdmin();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const signIn = async () => {
    navigate("/login");
  };

  const signOut = () => {
    setAdmin(null);
    void logout().then(() => {
      navigate("/");
    });
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  const value = {
    admin,
    signIn,
    setAdmin,
    signOut,
    loading,
  };

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
};
