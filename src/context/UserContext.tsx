import type React from "react";
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from "react";
import type { User as DbUser } from "@/lib/types";

const GUEST_STORAGE_KEY = "guest_profile";

export interface User extends Partial<DbUser> {
  name: string;
  guest_name?: string;
  avatar: string | null;
  isLoggedIn: boolean;
  isGuest: boolean;
  role?: string | string[];
  playlists_ids?: string[];
  authSource?: "guest" | "session";
  expired_at?: string | null;
  isExpired?: boolean;
}

interface MeResponse {
  id: string;
  email: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  isAdmin: boolean;
  adminRole: string | null;
}

interface UserContextType {
  user: User;
  loading: boolean;
  refreshUser: () => Promise<void>;
  loginAsGuest: (name: string, avatar?: string | null) => void;
  updateUser: (data: { name?: string; avatar?: string | null }) => Promise<void>;
  logout: () => Promise<void>;
  toggleFavoritePlaylist: (playlistId: string) => Promise<void>;
}

const defaultUser: User = {
  name: "Guest",
  avatar: null,
  isLoggedIn: false,
  isGuest: true,
  playlists_ids: [],
};

const UserContext = createContext<UserContextType | undefined>(undefined);

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error("useUser must be used within a UserProvider");
  }
  return context;
};

function adminRoleToLabel(adminRole: string | null): string | undefined {
  if (adminRole === "super_admin") return "Super Admin";
  if (adminRole === "editor") return "Editor";
  return undefined;
}

function mapMeToUser(me: MeResponse): User {
  return {
    uid: me.id,
    name: me.displayName || me.email || "User",
    email: me.email ?? undefined,
    username: me.displayName || me.email || undefined,
    avatar: me.avatarUrl,
    isLoggedIn: true,
    isGuest: false,
    role: adminRoleToLabel(me.adminRole),
    playlists_ids: [],
    authSource: "session",
  };
}

/** Guests are local only. No identity or role is stored here. */
function readGuestProfile(): User | null {
  try {
    const raw = localStorage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: unknown; avatar?: unknown };
    const guestName = typeof parsed.name === "string" ? parsed.name : undefined;
    const avatar = typeof parsed.avatar === "string" ? parsed.avatar : null;
    if (!guestName && !avatar) return null;
    return {
      name: "Guest",
      guest_name: guestName,
      avatar,
      isLoggedIn: true,
      isGuest: true,
      playlists_ids: [],
      authSource: "guest",
    };
  } catch {
    return null;
  }
}

function writeGuestProfile(name: string | undefined, avatar: string | null) {
  try {
    localStorage.setItem(
      GUEST_STORAGE_KEY,
      JSON.stringify({ name: name ?? "", avatar }),
    );
  } catch (error) {
    console.error("Failed to save guest profile", error);
  }
}

export const UserProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User>(defaultUser);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/me", { credentials: "include" });
      if (response.status === 401) {
        setUser(readGuestProfile() ?? defaultUser);
        return;
      }
      if (!response.ok) {
        throw new Error(`GET /api/me failed with status ${response.status}`);
      }
      const me = (await response.json()) as MeResponse;
      if (!me || typeof me.id !== "string" || !me.id) {
        setUser(defaultUser);
        return;
      }
      setUser(mapMeToUser(me));
    } catch (error) {
      console.error("Failed to load the current user", error);
      setUser(readGuestProfile() ?? defaultUser);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const loginAsGuest = useCallback(
    (name: string, avatar?: string | null) => {
      const nextAvatar = avatar === undefined ? user.avatar : avatar;
      const newUserData: User = {
        name: "Guest",
        guest_name: name,
        avatar: nextAvatar,
        isLoggedIn: true,
        isGuest: true,
        playlists_ids: [],
        authSource: "guest",
      };
      writeGuestProfile(name, nextAvatar);
      setUser(newUserData);
    },
    [user.avatar],
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch (error) {
      console.error("Server logout failed", error);
    }
    try {
      localStorage.removeItem(GUEST_STORAGE_KEY);
    } catch (error) {
      console.error("Failed to clear guest profile", error);
    }
    setUser(defaultUser);
  }, []);

  const updateUser = async (data: { name?: string; avatar?: string | null }) => {
    if (!user.isLoggedIn) return;

    if (user.isGuest) {
      loginAsGuest(data.name || user.guest_name || "Guest", data.avatar);
    } else {
      // Signed-in profiles live on MNR ID; only the local view is updated.
      setUser((previous) => ({ ...previous, ...data }));
    }
  };

  const toggleFavoritePlaylist = async (playlistId: string) => {
    // All users: local only, no cloud sync
    const currentFavorites = user.playlists_ids || [];
    const isFavorite = currentFavorites.includes(playlistId);
    const newFavorites = isFavorite
      ? currentFavorites.filter((id) => id !== playlistId)
      : [...currentFavorites, playlistId];

    setUser((prevUser) => ({ ...prevUser, playlists_ids: newFavorites }));
  };

  const value = {
    user: {
      ...user,
      name: user.isGuest ? (user.guest_name || "Guest") : (user.name || "User"),
    },
    loading,
    refreshUser,
    loginAsGuest,
    updateUser,
    logout,
    toggleFavoritePlaylist,
  };

  return (
    <UserContext.Provider value={value}>{children}</UserContext.Provider>
  );
};
