# MNR Astory

A Vite + React + TypeScript single-page app for browsing and listening to
audio stories, with offline downloads, playlists and Google Drive backup.

## Stack

- **Vite 8** + React 18 + TypeScript
- **Tailwind CSS** + shadcn/ui
- **Supabase** (Postgres + RLS) for the catalogue
- **Supabase Edge Functions** for the MNR ID OAuth exchange
- **IndexedDB** for playlists, history, progress and offline downloads
- **PWA** via `vite-plugin-pwa`

## Commands

```bash
npm run dev        # dev server on :9002
npm run build      # production build to dist/
npm run preview    # serve the built output
npm run typecheck  # tsc --noEmit
npm run lint       # biome
```

## Layout

| Path | What lives there |
| --- | --- |
| `src/pages/` | routed pages |
| `src/components/` | shared UI, player, podcasts, playlists |
| `src/context/` | user, podcast, playlist and player state |
| `src/lib/` | Supabase client and the IndexedDB layer |
| `src/admin/` | admin panel, served at `/antro/admin` |
| `supabase/` | Edge Functions and SQL migrations |

## How admin access works

1. An admin signs in with MNR ID (OAuth + PKCE).
2. The `mnr-auth` Edge Function exchanges the code **server-side** (it holds
   the client secret) and checks the role against `MNR_ADMIN_ROLES`.
3. Only for an admin role does it mint a Supabase session.
4. The admin panel requires that session, and Row Level Security grants
   writes to `authenticated` — which no other account can obtain, because
   public sign-up is disabled.

`localStorage` holds nothing an attacker can use: the role there is only a
hint, and the panel checks for a server-signed session.

## Configuration

Copy `.env.example` to `.env.local` and fill it in. Never put a secret in a
`VITE_`-prefixed variable — those are inlined into the browser bundle. The
OAuth client secret belongs to the Edge Function as a Supabase secret:

```bash
supabase secrets set MNR_CLIENT_SECRET=...
```

## Deploying

`npm run build` emits a static SPA to `dist/`. Serve it behind Apache (or
any static host) with the included `.htaccess`, which adds the SPA fallback
and the security headers. `VITE_MNR_REDIRECT_URI` must be an **https** URL on
the deployed origin and registered with MNR ID.
