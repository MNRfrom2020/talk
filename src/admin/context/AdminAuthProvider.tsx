 
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "@/context/UserContext";
import { supabase } from "@/lib/supabase";
import type { Admin } from "@admin/lib/types";
import { AdminAuthContext } from "./AdminAuthContext";

export const AdminAuthProvider = ({ children }: { children: ReactNode }) => {
  const { user, loading: userLoading, logout } = useUser();
  const [admin, setAdmin] = useState<Admin | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  // `user` is rebuilt on every UserContext render, so flatten the parts this
  // gate needs into stable values. Without this the effect below re-runs
  // forever and the panel spins on "loading" indefinitely.
  const rolesKey = Array.isArray(user.role) ? user.role.join("|") : (user.role ?? "");
  const isLoggedIn = user.isLoggedIn;
  const uid = user.uid;
  const name = user.name;
  const email = user.email;
  const avatar = user.avatar;
  const username = user.username;

  useEffect(() => {
    if (userLoading) return;

    let cancelled = false;

    const resolveAdmin = async () => {
      // The role in localStorage is self-asserted and forgeable, so it is only
      // used to decide whether to bother checking. Access actually requires a
      // Supabase session that the Edge Function minted after verifying the
      // role with MNR ID on the server.
      const roles = rolesKey ? rolesKey.split("|") : [];
      const maybeAdmin = isLoggedIn && (
        roles.includes("Super Admin") ||
        roles.includes("Super User") ||
        roles.includes("superadmin")
      );

      if (!maybeAdmin) {
        if (cancelled) return;
        setAdmin(null);
        if (window.location.pathname.startsWith("/antro/admin")) {
          navigate("/", { replace: true });
        }
        setLoading(false);
        return;
      }

      const { data } = await supabase.auth.getSession();
      const verified = Boolean(data.session?.access_token);

      if (cancelled) return;

      if (!verified) {
        setAdmin(null);
        if (window.location.pathname.startsWith("/antro/admin")) {
          navigate("/", { replace: true });
        }
        setLoading(false);
        return;
      }

      setAdmin({
        id: uid || "",
        name: name || "",
        email: email || "",
        avatar: avatar || "",
        role: rolesKey.split("|").filter(Boolean).join(", "),
        username: username || ""
      } as Admin);
      setLoading(false);
    };

    resolveAdmin();
    return () => { cancelled = true; };
  }, [isLoggedIn, rolesKey, uid, name, email, avatar, username, userLoading, navigate]);

  const signIn = async () => {
    navigate("/login");
  };

  const signOut = () => {
    setAdmin(null);
    // Clear the server-signed session too, otherwise admin access would
    // survive a sign-out until the token expires.
    void supabase.auth.signOut();
    logout();
    navigate("/");
  };

  if (loading || userLoading) {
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
    loading: loading || userLoading,
  };

  return (
    <AdminAuthContext.Provider value={value}>
      {children}
    </AdminAuthContext.Provider>
  );
};
