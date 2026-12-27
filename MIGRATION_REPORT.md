# Supabase → Neon Migration ও Security Audit Report

- **প্রস্তুতির তারিখ:** 2026-12-26
- **বিশ্লেষণের জায়গা:** `/home/jinnat/Projects/talk` (repository/source; deployed build নয়)
- **পদ্ধতি:** read-only source/config/docs inspection। কোনো build, test, install, deploy বা data change চালানো হয়নি। Neon-এর current documentation web-এ 2026-12-26 তারিখে যাচাই করা হয়েছে।
- **গোপনীয়তা:** কোনো env value, linked-project metadata value, token, secret বা public MNR client ID-এর value এই report-এ নেই। শুধু key-এর নাম ও presence উল্লেখ করা হয়েছে।

**Evidence label:**

- `[VERIFIED]` — repository-র file/line বা 2026-12-26-এ accessed Neon documentation থেকে সরাসরি যাচাই করা তথ্য।
- `[ASSUMPTION]` — repository-র বাইরের state বা external service-এর আচরণের ওপর নির্ভরশীল; এখনো যাচাই করা হয়নি, তাই migration-এর আগে অবশ্যই নিশ্চিত করতে হবে।

---

## 1. Executive Summary / সারসংক্ষেপ

- `[VERIFIED]` Active app হলো root-এর Vite + React SPA (`package.json:5-7,38,49-53`)। এটি Supabase-কে তিনভাবে ব্যবহার করে: (১) MNR ID OAuth code বিনিময়ের জন্য `mnr-auth` Edge Function, (২) Supabase Auth session, এবং (৩) public catalogue ও admin লেখার জন্য সরাসরি Supabase REST/PostgREST query। (`src/lib/supabase.ts:1-30`, `src/lib/api-client.ts:8,94-151,166-336`, `src/admin/lib/actions.ts:1-2,104-141`)

- `[VERIFIED]` Active app-এ Supabase Storage, RPC বা Realtime-এর কোনো call নেই; audio/cover মূলত external URL হিসেবে DB-তে থাকে। Admin form-এ `cover_art`, `audio_url`, alternate mirrors URL input হিসেবে আছে। (`src/admin/components/admin/audios/AudioForm.tsx:316-389`, `src/lib/media-sources.ts:39-48,87-105`, `src/lib/audio-prefetch.ts:37-48`; repo-wide search-এ `storage.from`, `.rpc(`, `.channel(` পাওয়া যায়নি)

- `[VERIFIED]` User-এর favourites, playlists, listening history ও progress প্রধানত browser-এর IndexedDB/localStorage-এ থাকে; cloud sync-এর পুরনো stubগুলো মূলত local-only placeholder/empty response দেয়। Profile/identity/role localStorage-এ base64 আকারে রাখা হয়। (`src/lib/api-client.ts:157-161,449-488`, `src/context/UserContext.tsx:68-77,311-320`)

- `[VERIFIED]` Admin security-এর সবচেয়ে বড় ঝুঁকি হলো database authorization। Migration-এ সাতটি table-এ `authenticated` role-কে `INSERT/UPDATE/DELETE` দেওয়া আছে এবং RLS policy হলো `USING (true) WITH CHECK (true)`; অর্থাৎ যেকোনো valid Supabase `authenticated` session ওই tableগুলোতে সব row পরিবর্তন করতে পারে। Migration comment-এ "public signup disabled in the Supabase dashboard" ধরে নেওয়া হয়েছে, কিন্তু repo-তে সেই setting-এর কোনো প্রমাণ নেই। (`supabase/migrations/20260101000000_admin_write_policies.sql:15-18,23-47`, `supabase/config.toml:1-5`)

- `[VERIFIED]` Admin UI-এর gate কেবল client-side: localStorage-এ role hint থাকলে এবং **যেকোনো** Supabase access token থাকলে admin ধরে নেওয়া হয়। কোনো server-side admin role/allowlist claim যাচাই হয় না, token-এর admin identity যাচাই হয় না, এবং admin routes-এর জন্য আলাদা route guard component নেই। Admin pages সরাসরি protected API-এর বদলে Supabase-এ direct query করে। (`src/admin/context/AdminAuthProvider.tsx:31-76`, `src/lib/mnr-auth.ts:222-226`, `src/admin/App.tsx:23-35`, `src/admin/pages/admin/dashboard/DashboardLayout.tsx:47-136`, `src/admin/lib/actions.ts:1-2,104-141`)

- `[VERIFIED]` MNR ID-কে Neon-এর managed auth-এর সঙ্গে সরাসরি যুক্ত করা যাবে না: Neon Auth/Managed Better Auth শুধু Google, GitHub, Vercel, Microsoft, Apple ও Discord support করে; generic OAuth/OIDC provider support করে না। Neon Data API-ও শুধু JWT/JWKS এবং Postgres `GRANT`/RLS-এর ওপর চলে; MNR ID যদি JWT/JWKS ও `role`/`sub` claim না দেয়, তাহলে direct browser Data API integration সম্ভব নয়। (Neon docs, 2026-12-26: [Auth OAuth setup](https://neon.com/docs/auth/guides/setup-oauth), [Data API access control](https://neon.com/docs/data-api/access-control), [Data API custom providers](https://neon.com/docs/data-api/custom-authentication-providers))

- `[VERIFIED]` তাই migration কোনো "Supabase URL বদলে Neon URL বসানো" কাজ নয়। Supabase Auth, Edge Function-এর session-minting, RLS/GRANT এবং admin authorization নতুন করে design করতে হবে।

- `[VERIFIED]` বর্তমান MNR bridge-ও production-grade admin authorization নয়: এটি MNR token response থেকে পাওয়া role string-এর ওপর ভরসা করে (`super user`/`super admin` default), email দিয়ে existing Supabase user খুঁজে বা তৈরি করে session mint করে, এবং raw MNR token payload ও `hashed_token` browser-কে ফেরত দেয়। MNR role বদলালে বা revoke করলে পুরনো Supabase session/refresh token সঙ্গে সঙ্গে বাতিল হওয়ার কোনো mechanism নেই। (`supabase/functions/mnr-auth/index.ts:19-20,43-51,76-92,135-217,224-281`, `src/lib/mnr-auth.ts:193-219`, `src/admin/context/AdminAuthProvider.tsx:53-75`)

- `[VERIFIED]` আরও দুটি গুরুতর repository risk আছে: tracked legacy `homeuser/studio` app-এ admin/user password plaintext হিসেবে তুলনা ও লেখা হয় (anon Supabase client দিয়ে), এবং root-এ একটি untracked `doc_*.env.local` file আছে যার key-এর নামের মধ্যে `DATABASE_URL` ও `DATABASE_URL_UNPOOLED` আছে; file-টি `.gitignore`-এ নেই এবং deployed Apache-এর `.htaccess` deny rule-ও শুধু `.env` prefix ধরে, `doc_*.env.local` ধরে না। (`homeuser/studio/src/context/AdminAuthContext.tsx:58-75`, `homeuser/studio/src/context/UserContext.tsx:132-163`, `homeuser/studio/src/lib/actions.ts:383-385`, `.gitignore:56-59`, `public/.htaccess:14-18,36-44`)

- `[ASSUMPTION]` উপরের repo risk-গুলোর প্রকৃত production impact নির্ভর করে: Supabase dashboard-এ public signup/anonymous signup চালু আছে কি না; admin ছাড়া অন্য কোনো valid Supabase session তৈরি হতে পারে কি না; legacy `homeuser/studio` কোথাও deploy করা আছে কি না; Apache-এর document root `public/` কি না; এবং root-এর env file কখনো web-accessible বা committed হয়েছে কি না। এগুলোর উত্তর Section 9-এর প্রশ্নগুলোর মাধ্যমে নিতে হবে।

### সুপারিশকৃত target architecture (সংক্ষেপে)

- `[VERIFIED]` MNR ID-কেই একমাত্র identity provider (IdP) রাখুন। Supabase Auth-এর বদলে **server-side MNR OAuth bridge** বানান, যা Neon Functions-এ চলবে। Browser শুধু authorization code পাবে; client secret, code exchange, token validation ও session creation server-side হবে।
- `[VERIFIED]` Admin list/role-কে **server-side DB table**-এ রাখুন (MNR `issuer` + `sub`, role, expiry, active flag)। প্রতিটি admin request-এ session ও role server-side যাচাই করুন। localStorage role, client route guard বা "কোনো token আছে কি না" — এগুলোকে authorization হিসেবে ব্যবহার করবেন না।
- `[VERIFIED]` Session-এর জন্য `HttpOnly; Secure; SameSite` cookie + server-side session table/rotation ব্যবহার করুন; logout-এ server session revoke করুন। Admin লেখাগুলো Neon Function-এর transactional endpoint-এ নিয়ে যান; browser থেকে admin table-এ direct write বন্ধ করুন।
- `[VERIFIED]` Public catalogue read-এর জন্য হয় read-only server endpoint, নাহয় সীমিত scope-এর Data API/RLS ব্যবহার করুন। Admin write-এর জন্য Data API-র ওপর ভরসা না করে server-side Function ব্যবহার করা নিরাপদ, কারণ Data API-র নিজস্ব permission layer নেই এবং custom JWT revoke হলেও expiry পর্যন্ত valid থাকে। (Neon docs, 2026-12-26: [Data API overview](https://neon.com/docs/data-api/overview), [custom providers](https://neon.com/docs/data-api/custom-authentication-providers))
- `[VERIFIED]` Neon Postgres-এ `public` schema/data আনুন `pg_dump`/`pg_restore` দিয়ে, তবে Supabase-এর `auth`/`storage` system schema বা তার roles/permissions copy করবেন না; GRANT, RLS, roles ও functions নতুন করে লিখুন। (Neon docs, 2026-12-26: [Migrate from Supabase](https://neon.com/docs/import/migrate-from-supabase))
- `[VERIFIED]` Audio streaming-এর জন্য Neon Object Storage-কে default ঘর হিসেবে ধরা উচিত নয়: এর CDN নেই, single region, এবং Free plan-এ 5 GB/month egress Postgres, Object Storage ও Functions-এর মধ্যে shared। বর্তমান external media URLs/CDN রাখা বা আলাদা media host ব্যবহার করা সাধারণত ভালো; তবু DB-তে পুরনো Supabase Storage URL আছে কি না যাচাই করতে হবে। (Neon docs, 2026-12-26: [Object Storage overview](https://neon.com/docs/storage/overview), [Plans](https://neon.com/docs/introduction/plans))

**সিদ্ধান্ত:** migration শুরু করার আগে P0 হিসেবে admin authorization, RLS, session/logout, legacy plaintext auth, env-file containment এবং legal/metadata cleanup ঠিক করতে হবে। এরপর Supabase dashboard ও MNR ID-এর external facts যাচাই করে staged cutover করা যাবে।

---

## 2. Scope, Method ও সীমাবদ্ধতা

### 2.1 যা যাচাই করা হয়েছে `[VERIFIED]`

- Root-এর Vite/React app-এর config, routing, auth, admin CRUD, API client, local storage/IndexedDB, media handling, PWA ও Apache config।
- `supabase/functions/mnr-auth/index.ts`, `supabase/migrations/20260101000000_admin_write_policies.sql`, `supabase/config.toml`, `supabase/.temp/`-এর tracked metadata file-এর key নাম (values withheld)।
- `homeuser/studio/`-এর tracked legacy Next.js auth/user code।
- Environment file-গুলোর শুধু key-এর নাম/presence; কোনো value পড়া বা report-এ লেখা হয়নি।
- 2026-12-26 তারিখে Neon-এর Supabase migration guide, Data API, Auth/OAuth, RLS, Functions, Object Storage ও Plans/Pricing documentation।

### 2.2 যা যাচাই করা হয়নি `[ASSUMPTION]`

- Supabase production project-এর আসল schema (column, constraint, default, index, trigger, function, extension), grants, RLS-এর live অবস্থা, `auth` setting, Storage bucket/object, deployed Edge Function-এর version/secret, pg_cron/webhook এবং legacy table-এর অস্তিত্ব।
- MNR ID server-এর আসল endpoint contract: `/api/oauth/token`-এর content-type/fields, token response-এর exact shape, `role`/`expired_at`/JWT format, JWKS/userinfo/introspection-এর উপস্থিতি, redirect URI, PKCE/`response_type` বাধ্যতামূলক কি না, client secret rotation ও account linking policy।
- Production deployment-এর document root ও hosting path, `dist/`-এর actual build output (repo-তে `dist/` নেই), deployed `homeuser/studio` বা root env file reachable কি না, এবং browser-এ আসল `VITE_*` value কী।
- প্রকৃত user data/audio URL কোন host-এ point করে (Supabase Storage, archive.org, GitHub, jsDelivr, অন্যান্য CDN) এবং কত data/egress ব্যবহৃত হয়।

---

## 3. বর্তমান Architecture

### 3.1 Active flow `[VERIFIED]`

```text
Browser (Vite React SPA + React Router, root app)
  ├─ /login বা LoginDialog
  │    └─ startMnrIdLogin() → id.mnr.bd/auth/authorize
  │         (state localStorage; PKCE verifier sessionStorage; response_type নেই)
  ├─ /auth/callback
  │    └─ supabase.functions.invoke("mnr-auth", { code, code_verifier? })
  │         └─ Supabase Edge Function
  │              ├─ POST https://id.mnr.bd/api/oauth/token (client_secret server-side)
  │              ├─ token response-এর profile/role পড়া
  │              ├─ admin role হলে Supabase Admin API:
  │              │    generate_link(magiclink) → প্রয়োজনে admin/user create
  │              │    raw tokenJson + supabase_admin.hashed_token browser-কে return
  │              └─ non-admin হলেও raw tokenJson return
  ├─ Public pages
  │    └─ Supabase JS → PostgREST (podcasts/categories/artists/playlists + join tables)
  ├─ /antro/admin/*
  │    ├─ AdminAuthProvider (localStorage role hint + যেকোনো Supabase session)
  │    └─ admin CRUD → সরাসরি Supabase insert/update/delete/select
  └─ Local features
       ├─ IndexedDB/localStorage: favourites, playlists, history, progress, profile
       └─ Google Drive appdata backup (localStorage + IndexedDB snapshot)
```

Evidence: `src/lib/mnr-auth.ts:96-128,158-219`, `supabase/functions/mnr-auth/index.ts:126-285`, `src/lib/supabase.ts:1-30`, `src/lib/api-client.ts:94-151,166-447`, `src/admin/lib/actions.ts:89-529`, `src/lib/google-drive-backup.ts:10-27,301-365`, `src/App.tsx:93-109`.

### 3.2 Route ও authorization boundary `[VERIFIED]`

- Public ও admin route একই SPA-তে; `/antro/admin/*` lazy-loaded AdminApp-এ যায়। (`src/App.tsx:18-29,106`)
- AdminApp-এ `AdminAuthProvider` সম্পূর্ণ route tree-কে wrap করে, কিন্তু `Routes`/`DashboardLayout`-এর ভেতরে কোনো `ProtectedRoute` নেই; `DashboardLayout` সরাসরি sidebar ও `<Outlet />` render করে। (`src/admin/App.tsx:15-42`, `src/admin/pages/admin/dashboard/DashboardLayout.tsx:47-136`)
- `AdminAuthProvider` role hint না পেলে বা Supabase session না পেলে `/`-এ redirect করে; session থাকলে localStorage-এর identity ব্যবহার করে `admin` object বানায়। এই effect-ই একমাত্র UI gate; admin page/CRUD module-এ `useAdminAuth` ব্যবহার করে আলাদা server authorization নেই (repo search-এ admin pages-এ `useAdminAuth` consumer পাওয়া যায়নি)। (`src/admin/context/AdminAuthProvider.tsx:26-80`, `src/admin/context/AdminAuthContext.tsx:1-24`)

### 3.3 Deployment ও repository গঠন `[VERIFIED]`

- Production Apache-এর জন্য deploy হয় `public/.htaccess` (comment-এ স্পষ্ট: root `.htaccess` deploy হয় না)। এতে security headers, CSP, `.env`-prefix deny, কিছু config filename deny এবং SPA fallback আছে। (`public/.htaccess:14-18,19-56`)
- Root `.htaccess`-এ `.git`, `homeuser`, `supabase`, `.idx`, `.vscode` block আছে, কিন্তু সেটি deployed copy নয়। (`.htaccess:56-62`, `public/.htaccess:14-18`)
- Vite dev proxy `/api` → `localhost:8000` এবং `/mnr-api` → `id.mnr.bd`; PWA service worker local build assets ও remote image cache করে; `/api/` ও `/rest/` navigation fallback থেকে বাদ। (`vite.config.ts:92-199,208-222`)
- `supabase/config.toml`-এ শুধু edge runtime config আছে; repo-তে active production schema-এর সম্পূর্ণ DDL নেই—শুধু policy migration file দেখে schema অনুমান করা যাবে না। (`supabase/config.toml:1-5`, `supabase/migrations/20260101000000_admin_write_policies.sql:1-102`)
- `homeuser/studio/` একটি tracked legacy Next.js app (`homeuser/studio/package.json:2-15`), root build script-এর অংশ নয় (`package.json:5-7`), কিন্তু আলাদাভাবে deploy করা হলে সেটি active threat। `docs/blueprint.md:1-17` পুরনো PodLink brief; `apphosting.yaml:1-6` Firebase App Hosting config; `run_migration.sh:23-50` পুরনো DB migration script, যার referenced `database_migration.sql` repo-তে নেই।

---

## 4. Dependency ও Neon Capability Matrix

> এই matrix-এর repo-প্রমাণ ও Neon documentation তথ্য `[VERIFIED]`; replacement/implication কলামের সুপারিশগুলো design decision এবং ভবিষ্যৎ external state-নির্ভর অংশ `[ASSUMPTION]` হিসেবে চিহ্নিত।

### 4.1 বর্তমান dependency ও migration mapping

| বর্তমান component / dependency | প্রমাণ (file:line) | বর্তমান কাজ | Neon-এ replacement / সিদ্ধান্ত |
|---|---|---|---|
| Root Vite + React SPA + React Router + PWA | `package.json:5-13,38,49-69`; `vite.config.ts:56-200`; `src/App.tsx:85-118` | Static SPA, lazy routes, PWA caching | Static hosting/CDN-এ রাখা যায়; শুধু API/auth/storage layer বদলাবে। PWA caching-এ authenticated API যেন না ঢোকে তা test করতে হবে। |
| `@supabase/supabase-js` | `package.json:38`; `src/lib/supabase.ts:1-30` | Auth, `functions.invoke`, direct PostgREST query | Cutover-এর পর dependency ও `VITE_SUPABASE_*` env বাদ দিন। Browser-এ শুধু নতুন app API/read-only endpoint-এর client থাকবে। |
| Supabase Auth session | `src/lib/mnr-auth.ts:193-219`; `src/admin/context/AdminAuthProvider.tsx:53-75,86-93`; `src/context/UserContext.tsx:79-86`; `src/lib/supabase.ts:27-30` | Admin magiclink verifyOtp; session browser storage-এ; Profile logout-এ revoke হয় না | Neon Auth সরাসরি MNR ID-র জন্য উপযুক্ত নয় (generic OIDC নেই)। Server-side MNR bridge + app-owned session (opaque session ID, DB-তে hash, HttpOnly cookie) ব্যবহার করুন। |
| MNR ID OAuth | `src/lib/mnr-auth.ts:96-128,158-177`; `supabase/functions/mnr-auth/index.ts:135-217` | MNR authorization code → token → profile/role | MNR ID-কেই IdP রাখুন। Code exchange ও token verification server-side করুন; user identity `(iss, sub)`-এ রাখুন, email-কে primary key বানাবেন না। |
| Supabase Edge Function `mnr-auth` | `supabase/functions/mnr-auth/index.ts:1-285` | Raw MNR token response browser-কে দেওয়া; admin হলে Supabase Admin API দিয়ে magiclink/session mint | Neon Function-এ `auth-mnr` (start/callback/logout/session) বানান। Public URL-এ handler-level auth/CSRF/Origin validation লাগবে; raw provider token browser-কে দেবেন না। |
| Supabase Postgres + PostgREST | `src/lib/api-client.ts:8,166-447`; `src/lib/data.ts:14-48,134-173`; `src/admin/lib/data.ts:107-127,203-280`; `src/admin/lib/actions.ts:1-2,104-529` | Catalogue public read; admin direct write | Neon Postgres + least-privilege DB roles। Admin write-এর জন্য transactional server endpoint; public read-এর জন্য read-only endpoint অথবা সীমিত Data API + RLS। |
| Supabase RLS/GRANT migration | `supabase/migrations/20260101000000_admin_write_policies.sql:23-60` | `authenticated`-কে ৭ table-এ write; anon-কে read | নতুন schema-তে GRANT/RLS পুনর্লিখন; admin authorization কেবল RLS claim/allowlist-এর ওপর ছাড়বেন না; direct `authenticated` write grant দেবেন না। |
| User profile/role localStorage | `src/context/UserContext.tsx:68-86,107-135,256-298`; `src/pages/Profile.tsx:219-258`; `src/admin/context/AdminAuthProvider.tsx:36-41` | UI identity, role hint, favourites sync flag | Local UI preference ছাড়া identity/admin role local storage-এ রাখবেন না। Server session থেকে `/api/me` এনে non-sensitive profile UI-তে দেখান। |
| Google Drive backup | `src/lib/google-drive-backup.ts:10-27,168-183,301-365`; `src/pages/Profile.tsx:60-66,634-636` | `drive.appdata`-তে localStorage + IndexedDB backup | Auth-এর অংশ নয়; optional feature হিসেবে রাখলে auth/session key সম্পূর্ণ বাদ দিন এবং migration-এর সময় feature disable/flag করুন। |
| Env/config/CLI metadata | `.env.example:1-23`; `supabase/.temp/cli-latest:1`; `supabase/.temp/linked-project.json:1`; `run_migration.sh:23-50`; `apphosting.yaml:1-6` | Supabase URL/key, MNR public client ID, untracked root env-এ DB key নাম, tracked project metadata | Neon project/branch env এবং write-only Functions secrets ব্যবহার করুন। Supabase temp metadata git থেকে বাদ দিন; `doc_*.env.local` সরান/ignore করুন; stale scripts/config archive করুন। |
| Legacy `homeuser/studio` | `homeuser/studio/package.json:2-15`; `homeuser/studio/src/context/AdminAuthContext.tsx:58-75`; `homeuser/studio/src/context/UserContext.tsx:132-163` | Legacy Next.js prototype; plaintext admin/user password + anon Supabase query | Decommission করুন; repo/deployment থেকে সরান। এর `admins`/`users` password data migration করবেন না। |
| Apache `.htaccess` + CSP | `public/.htaccess:14-56`; `.htaccess:56-62`; `index.html:24` | Deployed headers/CSP/SPA fallback; root deny rules deploy হয় না | Deployed copy-তেই env/dotfile/git deny ও CSP রাখুন; নতুন API origin (বা same-origin proxy) অনুযায়ী `connect-src` আপডেট করুন। Root-only rule-এর ওপর ভরসা করবেন না। |
| External media URLs | `src/admin/components/admin/audios/AudioForm.tsx:316-389`; `src/lib/media-sources.ts:39-48,87-105`; `src/lib/audio-prefetch.ts:37-48` | Audio/cover URL-based delivery; active Storage call নেই | External CDN/media host রাখা যায়; পুরনো Supabase Storage URL থাকলে সেগুলো migrate/rewrite করতে হবে। Audio streaming Neon Object Storage-এ না নেওয়া পর্যন্ত plan করুন। |

### 4.2 যাচাইকৃত Neon capability ও limit (2026-12-26)

| বিষয় | যাচাইকৃত তথ্য | এই project-এর implication |
|---|---|---|
| Supabase থেকে data migration | `pg_dump -Fc --schema=public` ব্যবহার করা যায়; `pg_restore`-এ `--no-owner --no-acl` দরকার; pooled connection এড়াতে হবে; Auth/Storage আলাদা service, তাদের system table dump করে Neon-এ চালানো যাবে না; row count/verify করতে হবে; বড়/কম downtime দরকার হলে logical replication বিবেচনা করা যায়। ([Neon: Migrate from Supabase](https://neon.com/docs/import/migrate-from-supabase)) | Catalogue data আনতে হবে, কিন্তু Supabase Auth user/password/session বা Storage object portability নেই। Cutover-এর আগে schema ও data reconciliation লাগবে। |
| Neon Auth / Managed Better Auth | `neon_auth` schema-তে branch-scoped session/user; social provider মাত্র Google, GitHub, Vercel, Microsoft, Apple, Discord; generic OAuth/OIDC support নেই; callback URI `{NEON_AUTH_BASE_URL}/callback/{provider}`; branch-specific credential/trusted domain লাগে। ([Auth overview](https://neon.com/docs/auth/overview), [OAuth setup](https://neon.com/docs/auth/guides/setup-oauth)) | MNR ID সরাসরি Neon Auth-এ add করা যাবে না। Neon Auth চালু না করে MNR-এর জন্য নিজস্ব server bridge বানানোই সরাসরি পথ; অন্যথায় MNR বা Neon Auth—একটি বেছে নিতে হবে, দুটো overlay করলে identity split হবে। |
| Neon Data API | PostgREST-compatible HTTP; request JWT/JWKS validate করে; আলাদা permission layer নেই—সবকিছু Postgres GRANT + RLS; JWT-এর `role` claim DB role ঠিক করে (`authenticated`, `anonymous`, বা custom role); no token → 401; `auth.user_id()` `sub` claim দেয়; custom provider-কে `role`/`sub` (ও দরকারে `aud`) দিতে হবে; revoke/sign-out-এর পরও JWT expiry পর্যন্ত valid থাকে; RLS disabled হলে authenticated সব row দেখে; CORS default `*`, restrict করা দরকার। ([Overview](https://neon.com/docs/data-api/overview), [Access control](https://neon.com/docs/data-api/access-control), [Custom providers](https://neon.com/docs/data-api/custom-authentication-providers), [Manage](https://neon.com/docs/data-api/manage)) | Admin write-এর জন্য Direct Data API ব্যবহার সুপারিশ করি না; Public read-only catalogue-তে সীমিত `SELECT` + published-row RLS + restricted CORS হতে পারে। MNR JWKS/claims compatibility যাচাই না হলে browser Data API-ই ব্যবহার করবেন না। |
| Neon Functions | Long-running request/response; Node.js 24 বা Python 3.14; public HTTPS URL, platform gate নেই—handler-এ auth করতে হবে; browser call হলে CORS allowlist দরকার; 15 min TTFB/heartbeat/`waitUntil`; account-wide default 100 concurrent; 2048 MiB fixed memory; ZIP 256 MiB/1 GiB extracted; env max 1000 var/32 KiB; secrets write-only (`--env`/`neon.ts`), config var read-back করা যায়; `DATABASE_URL` inject হয় `neondb_owner` হিসেবে, override করে least-privilege role ব্যবহার করা উচিত; deploy-এর পর পুরনো version প্রায় ১ মিনিট request serve করতে পারে; Functions ৪টি region-এ available; static hosting/job queue নয়। ([Functions overview](https://neon.com/docs/compute/functions/overview), [Authentication](https://neon.com/docs/compute/functions/authentication), [Environment variables](https://neon.com/docs/compute/functions/environment-variables), [Deploy](https://neon.com/docs/compute/functions/deploy), [Runtime limits](https://neon.com/docs/compute/functions/reference/runtime-limits)) | Auth bridge, admin API ও transactional writes-এর জন্য উপযুক্ত। Functions-এর URL public, তাই rate limit/CSRF/Origin/session check সব handler-এই লাগবে। Free plan-এর 5-min scale-to-zero cold start এবং deploy propagation delay test করতে হবে। |
| Neon Object Storage | S3-compatible subset; branch-এর সঙ্গে copy-on-write; ৪টি region; single region, CDN নেই—global low latency-র জন্য নিজের CDN লাগবে; single upload 5 GiB, multipart 10 GiB; `GetObject` `Range` support করে; bucket `private` বা `public_read`; credential branch-scoped `storage:read`/`storage:write`, per-user/per-object policy নেই, তাই credential server-side রাখতে হবে; presigned URL সময়সীমাবদ্ধ (documented up to 7 days—তবে policy অনুযায়ী minimum করুন); Neon-created bucket-এর CORS default `*`, S3-created bucket-এ CORS নেই; Free-এ 5 GB/project, paid $0.023/GB-month; egress shared। ([Overview](https://neon.com/docs/storage/overview), [Buckets](https://neon.com/docs/storage/buckets), [Objects](https://neon.com/docs/storage/objects), [Authentication](https://neon.com/docs/storage/authentication), [S3 compatibility](https://neon.com/docs/storage/s3-compatibility)) | Audio streaming-এর জন্য অনুপযুক্ত default; দরকার হলে private/admin upload-এ সীমিত ব্যবহার করুন। `public_read` bucket-এর URL সরাসরি browser-এ দিলেও CORS `*` restrict করতে হবে। Credential কখনো `VITE_*`-এ দেবেন না। |
| Plans, egress ও regions | Free: 100 projects, 10 branches/project, 100 CU-hours/project/month, 1 GB Postgres/project (account-wide 20 GB), 5 GB egress/project/month (Postgres + Object Storage + Functions shared), scale-to-zero 5 min (disable করা যায় না), 6h instant-restore history (up to 1 GB changes), 1 manual snapshot, 5 GB Object Storage/project, Functions 10 active/400 waiting Capacity-Hours + 1M invocations/project/month। Launch/Scale: 500 GB egress/project অন্তর্ভুক্ত, তারপর $0.09/GB; Postgres storage $0.35/GB-month; extra branch $1.50/branch-month; Functions paid rates active/waiting + $0.60/M invocations। Functions/Object Storage `aws-us-east-2`, `aws-us-east-1`, `aws-eu-central-1`, `aws-ap-southeast-1`-এ available। ([Plans](https://neon.com/docs/introduction/plans), [Pricing](https://neon.com/pricing)) | Free plan কেবল staging/small pilot-এর জন্য; audio egress 5 GB-তে দ্রুত শেষ হবে এবং project suspend/HTTP 402 হতে পারে। Production-এর জন্য Launch/Scale, egress budget, region latency (Bangladesh থেকে Singapore সম্ভবত নিকটতম, তবে measure করতে হবে) ও cold-start budget নির্ধারণ করতে হবে। |

---

## 5. Security Findings — Severity অনুযায়ী

> প্রতিটি finding-এর শেষে দুর্বলতার প্রভাব ও remediation দেওয়া আছে। কোনো finding-ই "Supabase বদলালেই ঠিক হবে" এমন নয়; নিচের P0 item-গুলো Neon-এ যাওয়ার আগে বা সঙ্গে সঙ্গে ঠিক করতে হবে।

### CRIT-01 — সাতটি table-এ `authenticated`-এর unbounded write RLS `[VERIFIED]`

- **প্রমাণ:** `podcasts`, `categories`, `artists`, `playlists`, `podcast_artists`, `podcast_categories`, `admin_playlist_items`-এ `authenticated` role-কে `INSERT, UPDATE, DELETE` grant দেওয়া হয়েছে এবং প্রতিটিতে `FOR ALL TO authenticated USING (true) WITH CHECK (true)` policy তৈরি হয়। (`supabase/migrations/20260101000000_admin_write_policies.sql:23-47`) একই migration-এ `anon`-কে সব row-এর `SELECT` দেওয়া হয়েছে। (`:51-60`) email-ভিত্তিক admin restriction-এর কোড comment-এ আছে, কিন্তু কার্যকর করা হয়নি। (`:63-96`)
- **কেন গুরুতর:** যেকোনো valid Supabase `authenticated` JWT (admin, non-admin বা পুরনো session) সরাসরি PostgREST-এ সব catalogue row পড়তে, বদলাতে বা মুছে ফেলতে পারে। Application-level UI gate এখানে কোনো সুরক্ষা দেয় না।
- **`[ASSUMPTION]`:** migration comment বলছে public signup dashboard-এ disabled, তাই "শুধু admin-ই authenticated role পায়" (`supabase/migrations/20260101000000_admin_write_policies.sql:15-18`)। কিন্তু repo-তে থাকা `supabase/config.toml`-এ শুধু edge runtime config আছে (`supabase/config.toml:1-5`), তাই dashboard setting যাচাই না করা পর্যন্ত এই দাবি প্রমাণিত নয়। Signup/anonymous auth বা অন্য কোনো Supabase user চালু থাকলে exploit সরাসরি সম্ভব।
- **Remediation:** `authenticated` role-এর direct write grant বাতিল করুন; RLS fail-closed করুন (`ENABLE` + `FORCE ROW LEVEL SECURITY` এবং policy শুধু নির্দিষ্ট admin role/claim/row predicate-এ সীমিত); admin write server-side transactional API-তে সরান; Neon-এ এই `USING (true)` policy হুবহু copy করবেন না।

### CRIT-02 — Admin authorization কেবল localStorage hint + "যেকোনো Supabase token" `[VERIFIED]`

- **প্রমাণ:** Admin UI-তে ঢোকা/না ঢোকার সিদ্ধান্ত localStorage-এর role string (`Super Admin`, `Super User`, `superadmin`) এবং `supabase.auth.getSession()`-এর যেকোনো `access_token`-এর উপস্থিতির ওপর নির্ভর করে। (`src/admin/context/AdminAuthProvider.tsx:31-76`) helper `hasVerifiedAdminSession()`-ও শুধু যেকোনো access token থাকলেই `true` দেয়। (`src/lib/mnr-auth.ts:222-226`) কোডে token-এর admin role, admin allowlist, issuer/audience বা expiry যাচাই করা হয় না। Admin route tree-এ কোনো server-verified route guard নেই; `DashboardLayout` সরাসরি `<Outlet />` render করে। (`src/admin/App.tsx:23-35`, `src/admin/pages/admin/dashboard/DashboardLayout.tsx:47-136`)
- **কেন গুরুতর:** Edge Function প্রথমবার MNR role দেখে session mint করে, কিন্তু তারপর সেই session-এর সঙ্গে admin identity/role বাঁধা থাকে না। MNR-এ role বাতিল হলেও পুরনো Supabase session/refresh token valid থাকলে admin access চলতে পারে; কোনো valid Supabase session (signup চালু থাকলে যেকোনো user, বা চুরি হওয়া admin session) admin UI ও broad RLS-এর কারণে সব write করতে পারে। `[VERIFIED]` code path; `[ASSUMPTION]` অন্য কোনো Supabase auth identity/session আছে কি না এবং token TTL/refresh configuration কী।
- **Remediation:** প্রতিটি admin API call-এ server-side session decode/verify করে `(iss, sub)` অনুযায়ী DB admin table/role/expiry চেক করুন। UI guard শুধু UX-এর জন্য রাখুন; RLS/admin API-কেই একমাত্র enforcement বানান। localStorage role hint সম্পূর্ণ বাদ দিন।

### CRIT-03 — Tracked legacy app-এ plaintext admin/user password ও anon client `[VERIFIED কোড; deployment ASSUMPTION]`

- **প্রমাণ:** `homeuser/studio`-এর admin login `admins` table থেকে `password` column select করে public anon Supabase client দিয়ে এবং `data.password !== password` তুলনা করে; সফল হলে পুরো admin object localStorage-এ রাখে। (`homeuser/studio/src/context/AdminAuthContext.tsx:31-45,58-75`) User login একইভাবে `users` table থেকে `pass` এনে সরাসরি তুলনা করে এবং `pass` বাদে বাকি user data localStorage-এ রাখে। (`homeuser/studio/src/context/UserContext.tsx:132-163`) password update-এ `pass` plaintext লিখে রাখা হয়; comment-এও স্বীকার করা হয়েছে "you'd hash this password"। (`homeuser/studio/src/lib/actions.ts:383-385`) Supabase client `NEXT_PUBLIC_SUPABASE_*` ও anon key দিয়ে তৈরি। (`homeuser/studio/src/lib/supabase.ts:1-17`)
- **কেন গুরুতর:** যদি legacy app বা তার `admins`/`users` table কোনোভাবে external-এ reachable হয় এবং table RLS/grant anon read দেয়, তাহলে admin/user password সরাসরি leak বা forgery সম্ভব। Deployed `public/.htaccess`-এ `homeuser` block নেই; শুধু deploy-না-হওয়া root `.htaccess`-এ `homeuser` block আছে। (`public/.htaccess:14-18,36-44`; `.htaccess:56-62`)
- **`[ASSUMPTION]`:** Legacy app আসলেই কোথাও deploy করা আছে কি না, live DB-তে `admins`/`users` table ও plaintext data আছে কি না, এবং তাদের RLS/grant কী—এসব dashboard ছাড়া যাচাই করা যায়নি।
- **Remediation:** Legacy app deploy থেকে সরান ও repo থেকে archive/delete করুন। Live DB-তে থাকলে `admins`/`users` table purge করুন এবং ওই password-গুলো ব্যবহার হওয়া সব জায়গায় rotate/reset করুন। Neon-এ এই table/password কখনো migrate করবেন না।

### CRIT-04 — Root env file gitignore ও deployed Apache deny rule-এর বাইরে; server DB credential key presence `[VERIFIED presence; ASSUMPTION exposure]`

- **প্রমাণ:** Root-এ untracked `doc_2026-11-15_18-37-44.env.local` file আছে। তার key-এর নামের মধ্যে `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_MNR_ID_URL`, `VITE_MNR_CLIENT_ID`, `VITE_MNR_REDIRECT_URI`, `VITE_GOOGLE_CLIENT_ID` এবং **`DATABASE_URL`, `DATABASE_URL_UNPOOLED`** আছে; value এই report-এ দেখা হয়নি/লেখা হয়নি। `.gitignore:56-59` শুধু `.env*` basename ignore করে; `doc_*.env.local` এর সঙ্গে মেলে না (git check-ignore-ও কোনো match দেয়নি), তাই accidental commit হতে পারে। Deployed ওয়েব copy `public/.htaccess`-এ env deny rule শুধু `^\.env` prefix ধরে; `doc_*.env.local` এই pattern-এ পড়ে না, আর `public/.htaccess`-এর filename deny list-এও সেটি নেই। (`public/.htaccess:14-18,36-44`)
- **কেন গুরুতর:** File-এর নাম ও key নাম থেকে সন্দেহ হয় এতে server-side DB connection string থাকতে পারে। Value বৈধ হলে এবং file commit/webroot-এ গেলে database credential leak হতে পারে। বর্তমানে `.env.local`-এর server variable Vite client bundle-এ যায় না (শুধু `VITE_*` inline হয়; `.env.example:12-15` সতর্ক করে), কিন্তু static server-এ file directly serve হলে Vite bundle ছাড়াই leak হবে।
- **`[ASSUMPTION]`:** Apache-এর document root শুধু `public/`/`dist/` কি না, file কখনো repo history-তে গেছে কি না, file-এর value আসলেই valid কি না এবং কোন provider-এর—এগুলো যাচাই করা হয়নি। Root `.htaccess` deployed না হলে deployed rules-এর ওপর ভরসা করা যাবে না (`public/.htaccess:14-18`)। Untracked env key list-এ `MNR_CLIENT_SECRET` বা Supabase `service_role` key নাম ছিল না; Edge Function-এর secret হিসেবে সেগুলো আলাদা থাকে (`supabase/functions/mnr-auth/index.ts:11-16,138-141`)।
- **Remediation:** File-টি নিরাপদ secret store-এ সরান; কখনো webroot/build-এ না রাখুন; `.gitignore`-এ `*.env`, `*.env.local`, `doc_*.env*`, `supabase/.temp/` যোগ করুন; deployed `.htaccess`/server config-এ সব dotfile, `*.env*`, `doc_*`, `.git`, `supabase`, `homeuser`, backup/dump file deny করুন। Commit/deploy কোথাও হয়ে থাকলে `DATABASE_URL*` password ও সংশ্লিষ্ট সব credential rotate করুন।

### HIGH-01 — MNR raw token response ও session credential browser-কে return; logs-এ PII `[VERIFIED]`

- **প্রমাণ:** Edge Function `readProfile` token response থেকে profile বের করে (`supabase/functions/mnr-auth/index.ts:71-92,200-201`) এবং non-admin হলেও `{ ...tokenJson, user: profile }` হিসেবে **পুরো raw token JSON** browser-কে ফেরত দেয়; admin হলে সঙ্গে `supabase_admin.hashed_token` ও email দেয়। (`:213-217,278-281`) non-admin user-ও এই response পায়, যদিও তার Supabase session দরকার নেই। Profile log-এ id, email, role, isAdmin ও top-level keys লেখা হয়; admin session mint-এ email log হয়; token exchange/error response-এর প্রথম কয়েকশ character log হতে পারে। (`:119,192,203-209,260,276`)
- **কেন গুরুতর:** MNR token response-এ access/refresh/id token থাকলে তা SPA JavaScript-এর হাতে চলে আসে—XSS, malicious browser extension বা third-party script সেগুলো চুরি করতে পারে। `hashed_token` admin Supabase session প্রতিষ্ঠার credential; সেটি browser-এ পাঠানো মানে credential-টি browser boundary-তে exposed। PII log admin email/id server log-এর access scope বাড়ায়।
- **`[ASSUMPTION]`:** MNR token endpoint response-এ ঠিক কোন কোন field (refresh token, ID token, expiry) আছে তা external contract ছাড়া জানা যায় না; তাই "কতগুলো sensitive field leak হচ্ছে" তার exact scope অনিশ্চিত, তবে code যে পুরো response অবিকৃতভাবে return করে তা নিশ্চিত।
- **Remediation:** Browser-এ শুধু whitelisted non-sensitive user view (`id`, `name`, `avatar`, `role` display) return করুন; কোনো provider token বা Supabase magiclink credential browser-এ দেবেন না। Session HttpOnly cookie-তে set করুন। Log থেকে email/id/token/error body বাদ দিন; শুধু request-id ও status রাখুন।

### HIGH-02 — Email-ভিত্তিক account linking; MNR email verification ধরে নেওয়া `[VERIFIED কোড; ASSUMPTION MNR আচরণ]`

- **প্রমাণ:** Admin session তৈরির আগে Edge Function `profile.email` দিয়ে `generate_link` (magiclink) খোঁজে; link না পেলে `admin/users`-এ `email_confirm: true` দিয়ে user তৈরি করে আবার magiclink mint করে। কোডের comment-এও স্বীকার করা হয়েছে একই email অন্য user (যেমন Google-signup) ধরে রাখলে conflict হয়। (`supabase/functions/mnr-auth/index.ts:224-270`) কোথাও MNR-এর `email_verified` যাচাই বা `(issuer, subject)` uniqueness check নেই; `readProfile` শুধু string `id`/email/role তুলে নেয়। (`:71-92`)
- **কেন গুরুতর:** MNR email unverified/changeable হলে বা একই email-এ আগে থেকে অন্য Supabase identity থাকলে identity confusion/account takeover সম্ভব—বিশেষ করে admin session mint হওয়ার পথে। Email-কে account primary key বানালে email পরিবর্তন/Linking-এ ভুল ব্যক্তিকে admin session চলে যেতে পারে।
- **`[ASSUMPTION]`:** MNR email uniqueness, verification status, email change policy এবং বর্তমান Supabase project-এ আর কোনো auth provider/user আছে কি না—এসব external যাচাই ছাড়া অজানা।
- **Remediation:** `app_users` table-এ `(issuer, subject)` unique key ব্যবহার করুন; email শুধু display/contact metadata রাখুন। Auto-link বা `email_confirm: true` বন্ধ করুন; admin role আলাদা server-side allowlist table-এ দিন। বিদ্যমান admin account দরকার হলে one-time manual mapping করুন।

### HIGH-03 — Role/expiry contract অসঙ্গত এবং MNR role/expiry যাচাই দুর্বল `[VERIFIED কোড; ASSUMPTION MNR claim]`

- **প্রমাণ:** Edge Function default admin role `super user,super admin` (case-insensitive) এবং `isAdminRole` শুধু token response-এর role string/array দেখে। (`supabase/functions/mnr-auth/index.ts:19-20,43-51,203-217`) Client gate `Super Admin`, `Super User`, `superadmin` গ্রহণ করে (`src/admin/context/AdminAuthProvider.tsx:36-41`); profile role sync list `super user, subscriber, contributor` (`src/context/UserContext.tsx:108-112`); expiry শুধু `subscriber`/`contributor`-এর জন্য দেখা হয় এবং শুধু `isExpired` flag সেট করে, role/session revoke করে না। (`:107-135,151-153`) Admin gate `isExpired` চেক করে না। Edge Function `expired_at` profile-এ রাখে (`supabase/functions/mnr-auth/index.ts:90-92`) কিন্তু তাকে কোথাও enforce করে না। HTTPS token endpoint থেকে পাওয়া response-কে কোড sign/issuer/audience/expiry যাচাই ছাড়া বিশ্বাস করে; MNR JWT হলে তার claim validation আলাদা করে নেই।
- **কেন গুরুতর:** Role spelling/case mismatch-এ valid admin আটকে যেতে পারে বা unintended role গ্রহণ হতে পারে; expired role-এর user পুরনো Supabase session ধরে রেখে admin access পেতে পারে। MNR-এর role claim semantics ভুল হলে authorization ভিত্তিহীন হয়ে যায়।
- **`[ASSUMPTION]`:** MNR আসলে কোন role value দেয়, `expired_at` কি access/role expiry না subscription expiry, role কোথায় enforce হয় এবং token response-এর format কী—এগুলো external যাচাই ছাড়া নিশ্চিত নয়।
- **Remediation:** MNR role-কে শুধু প্রাথমিক identity/eligibility signal হিসেবে ব্যবহার করুন; canonical role ও expiry server-side DB allowlist-এ রাখুন। প্রতিটি admin request-এ expiry ও status চেক করুন; expired হলে session revoke করুন। Role vocabulary একটাই canonical list-এ আনুন এবং MNR-এর token response/JWT contract লিখিতভাবে verify করুন।

### HIGH-04 — Logout/revocation gap: Profile logout Supabase session বাতিল করে না `[VERIFIED client path; ASSUMPTION session lifetime]`

- **প্রমাণ:** `UserContext.logout()` শুধু localStorage থেকে `user_profile` মুছে দেয় ও state reset করে। (`src/context/UserContext.tsx:79-86`) Profile page-এর Logout button শুধু এই `logout()`-ই ডাকে; `supabase.auth.signOut()` ডাকে না। (`src/pages/Profile.tsx:251-258`) শুধু AdminAuthProvider-এর `signOut()` Supabase signOut ডাকে। (`src/admin/context/AdminAuthProvider.tsx:86-93`) Supabase client default storage config ছাড়াই তৈরি; (`src/lib/supabase.ts:27-30`) admin session Edge Function-এর magiclink hash থেকে `verifyOtp` দিয়ে তৈরি হয়। (`src/lib/mnr-auth.ts:195-216`, `supabase/functions/mnr-auth/index.ts:97-124,278-281`)
- **কেন গুরুতর:** Admin যদি normal Profile logout ব্যবহার করে, browser-এ Supabase refresh token/session থেকে যায়; admin role hint localStorage থেকে মুছলেও attacker/local XSS বা ভুল করে role hint ফিরিয়ে দিলে session আবার admin access দিতে পারে। MNR-এ admin role বাতিল করলে সেটিও এই session-কে invalidate করে না।
- **`[ASSUMPTION]`:** Access token lifespan, refresh token expiry ও server-side Revoke/Logout-all settings Supabase dashboard-এ কী আছে তা অজানা; সাধারণত Supabase client refresh token ব্যবহার করে session চালু রাখে, তাই duration verify করতে হবে।
- **Remediation:** একটাই server logout endpoint ব্যবহার করুন—cookie ও user session row revoke, refresh token family বাতিল; client-এ শুধু local state clear করবেন না। MNR role পরিবর্তন হলে ওই user-এর সব session server-side revoke করার admin flow দিন; admin session TTL ছোট রাখুন।

### HIGH-05 — Admin mutation-গুলো non-transactional; reorder/delete-এ data loss `[VERIFIED]`

- **প্রমাণ:**
  - `createPodcast`: আগে `podcasts` insert, তারপর আলাদা call-এ artist/category join insert; join fail করলে parent podcast orphan থেকে যায়, rollback নেই। (`src/admin/lib/actions.ts:104-141`)
  - `updatePodcast`: parent update-এর পর artist/category join rows delete করে নতুন করে insert; insert fail হলে পুরনো link হারিয়ে যায়। (`:176-222`)
  - `deletePodcast`: parent delete-এর পর child join delete-গুলোর error উপেক্ষা করে। (`:232-243`) `deletePlaylist`/`deleteArtist`/`deleteCategory`-ও একই ধরনের; (`:357-370,436-450,516-529`)
  - `savePlaylist`: parent update/insert-এর পর `admin_playlist_items` delete করে reinsert; rollback নেই। (`:285-327`)
  - `reorderPlaylist`: আগে সব playlist item delete করে, তারপর insert-এ `.select("id")` চায়—অথচ কোডের comment অনুযায়ী join table-এ `id` column নেই। (`:37-41,337-355`) ফলে delete সফল হয়ে insert fail করলে playlist খালি হয়ে যেতে পারে।
- **কেন গুরুতর:** Admin-এর সাধারণ edit/reorder-এ catalogue/playlist data আংশিক নষ্ট বা হারাতে পারে; attacker ছাড়াই availability/integrity risk। Neon-এ এই client-side multi-call pattern copy করলে একই সমস্যা থাকবে।
- **Remediation:** প্রতিটি multi-table operation একটাই server transaction বা Postgres function-এ করুন; join replace-এ `INSERT ... ON CONFLICT`/delete+insert একই transaction-এ রাখুন; return row count/constraint error যাচাই করুন; `id` column অনুমান না করে actual schema যাচাই করুন। Admin audit log ও idempotency key যোগ করুন।

### HIGH-06 — Google Drive backup সব localStorage snapshot করে; session/credential leak ও destructive restore `[VERIFIED কোড; ASSUMPTION runtime keys]`

- **প্রমাণ:** Backup-এর exclude list-এ মাত্র `BACKUP_SETTINGS_KEY`, `user_profile`, `mnr_oauth_state` আছে। (`src/lib/google-drive-backup.ts:18-27`) `getBackupPayload` সব `localStorage` key/value backup করে (exclude ছাড়া) এবং সঙ্গে IndexedDB audio data নেয়। (`:301-326`) `replaceLocalAppData` exclude-না-করা **সব** localStorage key মুছে ফেলে এবং backup-এর সব key/value আবার লেখে; comment বলছে "only keys we know are safe" কিন্তু বাস্তবে কোনো allowlist নেই। (`:347-365`) Supabase client default persistent session localStorage-এ রাখে (`src/lib/supabase.ts:27-30`), আর backup feature `subscriber`/`contributor` role-এ দেখানো হয়। (`src/pages/Profile.tsx:55-66,634-636`) Google access token `sessionStorage`-এ রাখা হয়। (`src/lib/google-drive-backup.ts:10,168-183`)
- **কেন গুরুতর:** Default session storage ব্যবহার করলে backup JSON-এ Supabase access/refresh token চলে যেতে পারে, যা Google Drive-এ (যদিও `drive.appdata` scope) সংরক্ষিত হয় এবং XSS/browser compromise-এ সহজে চুরি হয়; malicious/stale backup restore করলে পুরনো session key ফিরে আসতে পারে বা app-এর অন্যান্য key মুছে যেতে পারে। Comment-এর "never identity blob" দাবি code-এর actual behaviour-এর সঙ্গে মেলে না।
- **`[ASSUMPTION]`:** Backup চালানোর সময় localStorage-এ ঠিক কোন keys থাকে (বিশেষত migrated auth system-এ) এবং admin-এর combined role (`subscriber`/`contributor` + admin) থাকলে সে backup access পায় কি না—runtime test/role data ছাড়া নিশ্চিত নয়।
- **Remediation:** Backup-এ explicit allowlist ব্যবহার করুন (শুধু app preference/audio metadata), সব `sb-*`/session/auth/security key সবসময় exclude করুন; restore-এ schema validation ও allowlist ছাড়া কিছু লিখবেন না; backup feature hardening না হওয়া পর্যন্ত migration-এর সময় disable রাখুন। Auth token কখনো localStorage-এ না রেখে HttpOnly cookie-তে নিন।

### MED-01 — OAuth flow-এ `response_type` নেই, state localStorage-এ, PKCE optional `[VERIFIED কোড; ASSUMPTION MNR contract]`

- **প্রমাণ:** `startMnrIdLogin()` authorize URL-এ `client_id`, `redirect_uri`, `state`, `code_challenge`, `code_challenge_method` পাঠায়, কিন্তু `response_type=code` পাঠায় না। (`src/lib/mnr-auth.ts:120-128`) Comment-এ state `sessionStorage`-এ রাখার কথা থাকলেও আসলে `localStorage`-এ রাখা হয়; PKCE verifier `sessionStorage`-এ থাকে। (`:95-99,111-117`) Edge Function-এ `code_verifier` ঐচ্ছিক—না থাকলে PKCE ছাড়াই code exchange request পাঠায়। (`supabase/functions/mnr-auth/index.ts:166-175`) `redirect_uri` request-এর `Origin` header থেকে তৈরি হয় (allowlist-এর মধ্যে); default allowlist-এ `http://localhost:9002` আছে। (`:19,34-41,61-69,157-164`)
- **কেন গুরুতর:** OAuth 2.0 authorize request-এ `response_type` না থাকলে MNR server error দিতে পারে বা implicit/ভিন্ন flow ধরে নিতে পারে; localStorage state XSS-এ পঠনযোগ্য এবং একাধিক tab-এ overwrite হতে পারে; PKCE optional হলে authorization code interception-এর ঝুঁকি বাড়ে। Origin allowlist browser-এর বাইরে (non-browser client) spoof করা যায়; redirect URI exact-match server-side config হওয়া উচিত।
- **`[ASSUMPTION]`:** MNR authorize endpoint কি `response_type=code` বাধ্যতামূলক করে, PKCE ছাড়া code exchange accepted করে কি না, allowed redirect URI-তে localhost আছে কি না এবং Origin-header ভিত্তিক redirect নির্ভরযোগ্য কি না—এসব MNR server documentation/dashboard যাচাই ছাড়া অজানা।
- **Remediation:** `response_type=code` অবশ্যই পাঠান; OAuth start/callback server-side করুন—state ও verifier HttpOnly transaction cookie/DB row-তে server-side bind করুন; PKCE বাধ্যতামূলক করুন; production-এ localhost allowlist বাদ দিন; redirect URI fixed server config থেকে নিন।

### MED-02 — Callback error handling ও admin session failure "fail-open" আচরণ `[VERIFIED]`

- **প্রমাণ:** `AuthCallback` শুধু `error=access_denied` আলাদা করে হ্যান্ডল করে; অন্য `error`/`error_description` উপেক্ষা করে এবং শুধু `code`/`state` না থাকলে generic error দেখায়। (`src/pages/AuthCallback.tsx:20-37`) `exchangeCodeForUser`-এ admin `verifyOtp` fail করলে শুধু `console.error` করে এবং তারপরও `mnrUser` return করে; user local state-এ logged-in হয়ে যায়। (`src/lib/mnr-auth.ts:193-219`) Production build-এ `VITE_MNR_REDIRECT_URI` localhost হলে শুধু console.error হয়, login flow বন্ধ/স্পষ্ট error দেখায় না। (`:14-22`) Callback catch-এ raw error console-এ log হয়। (`src/pages/AuthCallback.tsx:45-47`)
- **কেন গুরুতর:** Admin session প্রতিষ্ঠা ব্যর্থ হলেও user "logged in" অনুভব করে; redirect URI ভুল configuration শুধু log-এ থাকে, user-এর কাছে অস্পষ্ট ব্যর্থতা হয়; নির্দিষ্ট OAuth error message হারিয়ে যায় বলে troubleshooting কঠিন হয়।
- **Remediation:** সব standard OAuth error parameter (`error`, `error_description`, `error_uri`) নিরাপদ plain-language message-এ map করুন; admin session failure-কে hard failure করুন বা explicit non-admin mode-এ নামান; redirect/config ভুল production build-time assert করুন; log-এ token/code/raw error body রাখবেন না।

### MED-03 — মৃত password form ও no-op `saveUser`—ভুয়া "saved" feedback `[VERIFIED]`

- **প্রমাণ:** `LoginPage`-এ username/email ও password field required, কিন্তু submit করলে value উপেক্ষা করে শুধু `startMnrIdLogin()` চালায়; form UI তখনও render হয়। (`src/pages/Login.tsx:28-53,86-140`) `LoginDialog`-এও একই dead password form। (`src/components/auth/LoginDialog.tsx:29-51,69-94`) Profile-এর schema-তে `pass` field minimum 6 characters সহ আছে এবং default/reset-এ `pass: ""` বসে। (`src/pages/Profile.tsx:73-82,124-134,181-190`) Submit-এ `saveUser` (import alias `updateUserInDb`) ডাকে, কিন্তু `saveUser` কিছুই করে না, শুধু local-storage message return করে। (`src/pages/Profile.tsx:43,219-237`; `src/lib/actions.ts:2-10`)
- **কেন গুরুতর:** User ভাবে password/profile server-এ save হচ্ছে বা password পরিবর্তন হচ্ছে; বাস্তবে password field collection unnecessary, এবং cloud-sync-এর ভুল প্রত্যাশা তৈরি হয়। Admin security-এর প্রসঙ্গে dead auth UI confusion বাড়ায় এবং পুরনো password habit টিকে থাকে।
- **Remediation:** সব password/credential UI ও validation বাদ দিন (MNR ID-ই একমাত্র login); Profile-এ "password change" থাকলে MNR ID-তে redirect/link দিন; `saveUser` no-op বাদ দিয়ে honest local-only message দিন বা server profile sync বানান।

### MED-04 — Scheduled/unpublished podcast একাধিক read path-এ leak হতে পারে `[VERIFIED কোড; ASSUMPTION data]`

- **প্রমাণ:** `apiClient._podcastsList()` শুধু `created_at <= now` filter দেয়; (`src/lib/api-client.ts:166-178`) কিন্তু `_podcastsGet()`-এ কোনো future/published filter নেই। (`:278-286`) Category/artist/playlist-এর embedded podcast query-গুলোতেও future filter নেই। (`:362-404,427-447`) `src/lib/data.ts`-এর `getPodcasts`/`getPaginatedPodcasts` এবং `src/admin/lib/data.ts`-এর query-গুলোতেও filter নেই। (`src/lib/data.ts:14-48,134-173`; `src/admin/lib/data.ts:107-127,203-226`) `anon_read` RLS সব row-এ `using (true)`। (`supabase/migrations/20260101000000_admin_write_policies.sql:51-60`)
- **কেন গুরুতর:** যদি future `created_at` দিয়েই scheduling/unpublished বোঝানো হয়, তাহলে direct ID, category/artist/playlist query বা API endpoint দিয়ে scheduled content প্রকাশের আগেই পড়া যাবে। Current filtering client-side এবং অসামঞ্জস্যপূর্ণ, তাই RLS/API-তে security boundary নেই।
- **`[ASSUMPTION]`:** Live DB-তে future-dated বা draft/unpublished row আছে কি না এবং "unpublished"-এর authoritative definition কী (created_at, আলাদা status column, নাকি অন্য কিছু)—dashboard/schema ছাড়া নিশ্চিত নয়। `admin_read`/service query-এর জন্য admin-কে সব দেখানো দরকার হতে পারে।
- **Remediation:** Server-side একটাই predictable published predicate/view তৈরি করুন (যেমন `is_published` বা `published_at`); public read query/RLS সব path-এ সেটাই ব্যবহার করুন; admin API আলাদা scope-এ সব row দেখুক; direct anon table access বন্ধ করে read-only view/API দিন।

### MED-05 — Profile/role localStorage-এ base64; expiry শুধু flag, admin access-এ প্রযোজ্য নয় `[VERIFIED]`

- **প্রমাণ:** `user_profile` JSON-কে base64 (`btoa`) করে localStorage-এ রাখা হয়—এটি encryption নয়; (`src/context/UserContext.tsx:13,68-77`) MNR login-এ name/email/role/expiry সহ profile local storage-এ লেখা হয়। (`:256-292`) `hasAllowedSyncRole` list `super user, subscriber, contributor`; (`:107-112`) expiry check শুধু `subscriber`/`contributor` role-এ চলে এবং শুধু `isExpired` flag সেট করে; admin gate এই flag দেখে না। (`:114-135,151-153`; `src/admin/context/AdminAuthProvider.tsx:36-41`)
- **কেন গুরুতর:** localStorage user-controlled; role/display identity tampering সহজ, base64 দেখে "protected" মনে হওয়া বিপজ্জনক ধারণা তৈরি করে। Server-side authorization না থাকলে expired/non-admin user UI-তে admin দেখাতে পারে। (Database-layer প্রমাণ CRIT-01/02-তে আলাদা।)
- **Remediation:** localStorage-এ শুধু non-sensitive UI preference রাখুন; identity/role/expiry প্রতিবার server `/api/me` বা session থেকে নিন; base64 কে security control হিসেবে কখনো ব্যবহার করবেন না; role পরিবর্তন/expiry-তে client cache purge করুন।

### MED-06 — Deployment/CSP/PWA configuration migration-এ break বা gap তৈরি করতে পারে `[VERIFIED config; ASSUMPTION deployment]`

- **প্রমাণ:** Deployed copy হলো `public/.htaccess` (comment-এ স্পষ্ট root `.htaccess` deploy হয় না)। (`public/.htaccess:14-18`) এর CSP-এর `connect-src`-এ বর্তমান `https://*.supabase.co`, `wss://*.supabase.co`, MNR, Google, archive/GitHub/jsDelivr আছে, কিন্তু ভবিষ্যতের Neon API/Function origin বা `stream.mnr.world` নেই। (`public/.htaccess:32`; `index.html:24`-এ `stream.mnr.world` preconnect আছে) PWA service worker local build asset ও cross-origin image cache করে; navigation fallback denylist `/api/`, `/rest/`। (`vite.config.ts:92-199`, বিশেষত `:107,133-196`) Root `.htaccess`-এর `.git`/`homeuser`/`supabase` deny deployed copy-তে নেই। (`public/.htaccess:41-44`; `.htaccess:56-62`) CSP-তে `img-src https:` বিস্তৃত এবং `style-src 'unsafe-inline'` আছে। (`public/.htaccess:32`)
- **কেন গুরুতর:** নতুন Neon Function URL/API path CSP allowlist-এ না থাকলে production-এ সব API call block হবে; বিপরীতে origin না বুঝে broad wildcard যোগ করলে attack surface বাড়বে। নতুন API path `/api/` না হলে service worker navigation rule/paths conflict করতে পারে। Root-only `.htaccess` rule-এর ওপর ভরসা করলে deployment path ভুল হলে `.git`/env/legacy path expose হতে পারে।
- **`[ASSUMPTION]`:** Actual Apache document root, `.htaccess` effective status, reverse proxy/CDN (Cloudflare?) configuration এবং deployed build-এর `VITE_*` value repo থেকে যাচাই করা যায় না।
- **Remediation:** API same-origin path (যেমন `/api/*` reverse proxy) হলে CSP `connect-src 'self'` + exact auth domain; সরাসরি cross-origin Function হলে exact Function origin ও CORS credentials policy দিন। `stream.mnr.world` দরকার হলে exact host CSP-তে দিন। Deployed `.htaccess`/web server config-এ dotfile/env/legacy block যোগ করুন; build output ও server header curl দিয়ে test করুন।

### MED-07 — Admin write-এ server-side schema validation ও audit trail অনুপস্থিত `[VERIFIED কোড; ASSUMPTION DB triggers]`

- **প্রমাণ:** Admin CRUD-এর validation শুধু client-side zod schema-তে; (`src/admin/lib/actions.ts:66-80,252-259,372-378,452-459`) writes সরাসরি browser থেকে Supabase-এ যায় এবং repo-তে কোনো audit-log insert/table/trigger নেই। (`:104-141,285-327,399-425,516-529`)
- **কেন গুরুতর:** Compromised admin session বা client bypass করে malformed/unauthorized URL, অতি-বড় data, invalid relation পাঠাতে পারে; কে কী পরিবর্তন করেছে তার trace না থাকলে incident response কঠিন। DB constraints/triggers থাকলে কিছু validation হতে পারে, কিন্তু সেগুলো repo-তে দৃশ্যমান নয়।
- **`[ASSUMPTION]`:** Live DB-তে check constraint, trigger, audit schema বা logs আছে কি না অনিশ্চিত; repo-তে থাকা migration সম্পূর্ণ schema নয়।
- **Remediation:** Server-side Function-এ পুনরায় schema validation, authorization ও row-level scope যাচাই করুন; প্রতিটি mutation-এ actor, action, target, before/after summary, request-id সহ append-only audit log লিখুন; sensitive field/URL host validation server-side করুন।

### LOW-01 — Tracked project metadata ও stale config/script `[VERIFIED]`

- **প্রমাণ:** `supabase/.temp/linked-project.json` git-tracked; এর key হলো `ref`, `name`, `organization_id`, `organization_slug` (value withheld)। `supabase/.temp/cli-latest`-ও tracked। (`supabase/.temp/cli-latest:1`, `supabase/.temp/linked-project.json:1`) `docs/blueprint.md:1-17` পুরনো PodLink brief; `apphosting.yaml:1-6` Firebase App Hosting config; `run_migration.sh:23-50` `.env.local` থেকে `DB_*` লোড করে এবং repo-তে নেই এমন `database_migration.sql` খোঁজে।
- **প্রভাব:** Project metadata information disclosure (credential নয়, তবে project fingerprint); stale docs/config migration-এ ভুল নির্দেশনা ও accidental deploy risk বাড়ায়।
- **Remediation:** `supabase/.temp/` untrack ও gitignore করুন; অভ্যন্তরীণ project metadata report/commit-এ না রাখুন; অপ্রয়োজনীয় stale script/config/docs archive/delete করুন এবং migration guide একটাই authoritative রাখুন।

### LOW-02 — Media URL policy ও external host hygiene `[VERIFIED]`

- **প্রমাণ:** Audio URL-এ `http:` ও `https:` দুটোই গ্রহণযোগ্য; (`src/lib/media-sources.ts:39-48`) cover-এ `data:image/` allowed; (`:63-66`) alternate URL whitespace/comma-তে split হয়; (`:31-37`) admin form-এ arbitrary URL text input। (`src/admin/components/admin/audios/AudioForm.tsx:316-389`) Prefetch cross-origin whitelist-এ `supabase.co` ও বেশ কিছু storage/CDN host আছে এবং 256 KB Range request পাঠায়। (`src/lib/audio-prefetch.ts:21,37-48,54-75`)
- **প্রভাব:** HTTPS page-এ HTTP audio mixed-content/broken playback হতে পারে; arbitrary external host privacy/tracking/broken availability এবং migration-এর পর পুরনো Supabase host-এর ওপর অপ্রয়োজনীয় dependency থেকে যায়। Direct browser fetch হওয়ায় server-side SSRF নেই, তবে untrusted content link risk আছে।
- **Remediation:** Production-এ শুধু `https:` ও প্রয়োজনীয় host allowlist; cover `data:image/` size/type সীমিত করুন; DB-তে সব media URL inventory করে বর্তমান host ও ভবিষ্যৎ host migration map করুন; admin form-এ host/policy validation দিন।

### LOW-03 — Repository-তে সম্পূর্ণ schema/DDL নেই; migration reproduce করা যাবে না `[VERIFIED]`

- **প্রমাণ:** `supabase/config.toml:1-5`-এ শুধু edge runtime config; `supabase/migrations/`-এ পরিদর্শিত ফাইলটি শুধু admin write/anon read policy-র DDL, table/column/constraint/index/extension-এর সম্পূর্ণ definition নয়। (`supabase/migrations/20260101000000_admin_write_policies.sql:1-102`) `run_migration.sh:40-44` যে `database_migration.sql` চায় সেটি repo-তে নেই।
- **প্রভাব:** Neon migration-এর schema, RLS, grants, defaults ও constraints live database থেকে reverse-engineer করতে হবে; কিছু বাদ পড়লে data loss বা security regression ঘটতে পারে।
- **Remediation:** Supabase dashboard/DB থেকে schema dump ও `pg_dump --schema-only` নিন; repository-তে versioned migrations (Neon-এর জন্য নতুন baseline) রাখুন; Neon branch-এ restore script reproduce করে test করুন।

---

## 6. Login Bugs ও Auth Flow-এর নির্দিষ্ট ত্রুটি

নিচের তালিকা active app-এর login/auth সংক্রান্ত bug ও design ভুলগুলোকে আলাদাভাবে সাজায়; এগুলোর গভীর বিশ্লেষণ Section 5-এ আছে।

| # | Login bug / উপসর্গ | প্রমাণ (file:line) | সংশোধন |
|---|---|---|---|
| L-01 | Username/password form দেখায় ও required validation চালায়, কিন্তু credential উপেক্ষা করে MNR login-এ পাঠায় | `src/pages/Login.tsx:28-53,86-140`; `src/components/auth/LoginDialog.tsx:29-51,69-94` `[VERIFIED]` | Password field/form মুছে দিন; শুধু "Continue with MNR ID" দিন। |
| L-02 | Profile-এ password field ও validation আছে, submit `saveUser` no-op ডাকে—কিছু save হয় না | `src/pages/Profile.tsx:43,73-82,219-237`; `src/lib/actions.ts:7-10` `[VERIFIED]` | Password field বাদ দিন; MNR ID profile link দিন; no-op save প্রতিস্থাপন/সরান। |
| L-03 | MNR authorize URL-এ `response_type=code` নেই | `src/lib/mnr-auth.ts:120-128` `[VERIFIED]` (MNR requirement `[ASSUMPTION]`) | Param যোগ করুন এবং server-side OAuth flow-এ সরান। |
| L-04 | State `sessionStorage`-এর বদলে `localStorage`-এ; comment ও code অসঙ্গত | `src/lib/mnr-auth.ts:95-99,111-112,163-168` `[VERIFIED]` | Server-issued HttpOnly cookie/DB transaction-এ state bind করুন। |
| L-05 | PKCE verifier পাঠানো optional; Edge Function verifier ছাড়াও exchange করে | `src/lib/mnr-auth.ts:172-177`; `supabase/functions/mnr-auth/index.ts:166-175` `[VERIFIED]` | PKCE বাধ্যতামূলক; verifier না থাকলে reject করুন। |
| L-06 | Callback `access_denied` ছাড়া অন্য OAuth error/`error_description` দেখায় না | `src/pages/AuthCallback.tsx:20-37` `[VERIFIED]` | সব OAuth error map করুন; নিরাপদ user-facing message দেখান। |
| L-07 | Admin Supabase session তৈরি ব্যর্থ হলেও user local state-এ logged-in থেকে যায় | `src/lib/mnr-auth.ts:193-219` `[VERIFIED]` | Admin session failure-এ fail closed/explicit non-admin state দিন। |
| L-08 | Production-এ redirect URI localhost হলে শুধু console.error; login silently fail করে | `src/lib/mnr-auth.ts:14-22` `[VERIFIED]` | Production build-time config check ও স্পষ্ট error/daya block দিন। |
| L-09 | Admin role list mismatch: Edge default `super user,super admin`; client `superadmin`; sync list ভিন্ন | `supabase/functions/mnr-auth/index.ts:20,43-51`; `src/admin/context/AdminAuthProvider.tsx:36-41`; `src/context/UserContext.tsx:107-112` `[VERIFIED]` | একটাই canonical server-side role table/vocabulary ব্যবহার করুন। |
| L-10 | MNR `expired_at` profile-এ আসে কিন্তু admin session/access-এ enforce হয় না | `supabase/functions/mnr-auth/index.ts:90-92,203-217`; `src/context/UserContext.tsx:114-135` `[VERIFIED]` | Server-side per-request expiry check ও expiry-তে session revoke। |
| L-11 | Profile Logout শুধু localStorage clears; Supabase session/refresh token রয়ে যায় | `src/pages/Profile.tsx:251-258`; `src/context/UserContext.tsx:79-86` `[VERIFIED]` | Server logout API + cookie/session/refresh revoke। |
| L-12 | Missing MNR config-এ `console.error`-এ URL/client ID/redirect URI print করে (public হলেও unnecessary) এবং `alert` দেয় | `src/lib/mnr-auth.ts:101-108` `[VERIFIED]` | Value print না করে generic message/show config error দিন। |
| L-13 | Token exchange JSON body ও profile token response shape ধরে নেওয়া; MNR-এর `/api/oauth/token`/claims contract repo-তে documented নয় | `supabase/functions/mnr-auth/index.ts:3-16,71-92,168-181` `[ASSUMPTION]` external MNR contract | MNR-এর authoritative OAuth/OIDC metadata ও token sample যাচাই করে contract test লিখুন। |

---

## 7. Neon Replacement Plan

### 7.1 Target architecture ও সিদ্ধান্তের সারসংক্ষেপ

**মূল নীতি:** MNR ID-ই একমাত্র identity provider থাকবে; browser কখনো MNR token, Supabase/Auth token বা admin role-এর authoritative copy পাবে না। সব sensitive credential server-side থাকবে এবং প্রতিটি admin request server-side authorize হবে। Database layer হবে defense-in-depth, একমাত্র authorization boundary নয়।

```text
Browser (existing Vite React SPA, static hosting + CDN)
  │
  ├─ GET  /api/auth/mnr/start      ─┐
  ├─ GET  /api/auth/mnr/callback    │  same-origin reverse proxy (Apache/Edge/CDN)
  ├─ POST /api/auth/logout          ├──────────────► Neon Functions (Node.js)
  ├─ GET  /api/me                   │                  ├─ auth-mnr: OAuth code exchange server-side
  ├─ *    /api/admin/*              │                  ├─ session + admin membership check
  └─ GET  /api/public/* (optional) ─┘                  ├─ admin-api: transactional CRUD + audit
                                                        └─ public-api: published catalogue read
                                                             │  least-privilege DB role
                                                             ▼
                                                       Neon Postgres
                                                       ├─ public catalogue tables
                                                       ├─ app_users / user_identities
                                                       ├─ admin_memberships / admin_audit_log
                                                       └─ app_sessions
  External media hosts / CDN ◄──── audio & cover URLs (migration-এ যাচাই করে রাখা)
```

- `[VERIFIED]` MNR ID-কে Neon Auth/Managed Better Auth-এ generic OAuth/OIDC provider হিসেবে যোগ করা যাবে না; Neon Auth শুধু Google, GitHub, Vercel, Microsoft, Apple ও Discord support করে। তাই plan-এ Neon Auth বাদ দিয়ে MNR-এর জন্য নিজস্ব server-side OAuth bridge রাখা হয়েছে। (Neon docs, 2026-12-26: [Auth OAuth setup](https://neon.com/docs/auth/guides/setup-oauth))
- `[VERIFIED]` Neon Data API-তে আলাদা permission layer নেই;057 তার JWT/JWKS validation আর Postgres `GRANT`/RLS-ই সব authorization। Custom provider-এর revoke করা JWT-ও expiry পর্যন্ত valid থাকে। তাই admin writes Data API দিয়ে করানো হবে না। (Neon docs, 2026-12-26: [Data API overview](https://neon.com/docs/data-api/overview), [custom providers](https://neon.com/docs/data-api/custom-authentication-providers))
- `[VERIFIED]` Neon Functions public HTTPS URL দেয় এবং platform-level gate নেই; handler-কেই caller authentication, CSRF/Origin validation ও CORS allowlist সামলাতে হবে। (Neon docs, 2026-12-26: [Functions authentication](https://neon.com/docs/compute/functions/authentication))
- `[VERIFIED]` Neon Functions-এ `DATABASE_URL` inject হয় `neondb_owner` হিসেবে, যদি আলাদা connection role override না করা হয়; তাই runtime-এ least-privilege role-এর আলাদা connection variable ব্যবহার করা হবে। (Neon docs, 2026-12-26: [Functions environment variables](https://neon.com/docs/compute/functions/environment-variables))
- `[ASSUMPTION]` Public catalogue read-এর traffic ও cold-start সহনশীলতা এখনো পরিমাপ করা হয়নি। সেই কারণে Section 5-এর recommendation অনুযায়ী প্রথমে server-side read API রাখা হবে; পরিমাপে সুবিধা প্রমাণ হলে শুধু public read-এর জন্য restricted Neon Data API বিবেচনা করা যাবে।

### 7.2 MNR OAuth bridge ও session design

**সুপারিশকৃত flow (server-side code exchange, opaque session cookie):**

1. `GET /api/auth/mnr/start?return_to=/...`:
   - `return_to` শুধু same-origin path allowlist-এ সীমাবদ্ধ; external URL/open redirect reject।
   - Server random `state` ও PKCE `code_verifier` তৈরি করে short-lived `oauth_transactions` row/HttpOnly cookie-তে binding করে; `nonce` দরকার হলে রাখে।
   - Redirect target-এ `response_type=code`, `client_id`, fixed registered `redirect_uri`, `scope`, `state`, `code_challenge`, `code_challenge_method=S256` থাকে।
   - `[VERIFIED]` বর্তমান client code-এ `response_type` নেই, state `localStorage`-এ এবং PKCE optional; নতুন server flow এই তিনটি ঘাটতি বন্ধ করবে। (`src/lib/mnr-auth.ts:95-128,172-177`, `supabase/functions/mnr-auth/index.ts:166-175`)

2. `GET /api/auth/mnr/callback?code=...&state=...`:
   - Server `state` একবার consume করে, TTL যাচাই করে এবং transaction cookie-র সঙ্গে match করে; mismatch/replay হলে `400`।
   - Server-to-server POST করে MNR token endpoint-এ fixed `redirect_uri`, `client_id`, client secret ও `code_verifier` পাঠায়। `[VERIFIED]` বর্তমান Edge Function `https://id.mnr.bd/api/oauth/token`-এ direct POST করে; এটাই server-side থাকবে। (`supabase/functions/mnr-auth/index.ts:177-181`)
   - Response-এর token/claims server-side validate করা হবে: issuer, audience, `exp`, `nonce` (প্রযোজ্য হলে), signature (JWKS থাকলে) এবং authorization code binding। `[ASSUMPTION]` MNR আসলে JWT/JWKS/id_token/userinfo/introspection কোনটি দেয় এবং `/api/oauth/token`-এর exact content-type/fields কী—এটি Section 9-এর প্রশ্নে যাচাই করতে হবে।
   - `[VERIFIED]` `readProfile` MNR token response-এ top-level `id`, `name`, `email`, `role`, `expired_at` ধরে নেয়; এই field-গুলো contract test দিয়ে নিশ্চিত না হওয়া পর্যন্ত production-এ অনুমান করা যাবে না। (`supabase/functions/mnr-auth/index.ts:71-92`)

3. Identity mapping ও session creation:
   - Primary key হবে stable `(issuer, subject)`; email শুধু display/contact metadata, কখনো account linking বা admin authorization-এর key নয়।
   - Server `app_users`-এ upsert করে; নতুন `sub` auto-link করবেন না। Existing local user data mapping দরকার হলে admin-reviewed mapping table ব্যবহার করুন।
   - Server-side opaque session token (উচ্চ entropy random) তৈরি করে; database-এ শুধু তার hash (যেমন SHA-256) রাখে। Cookie: `Secure; HttpOnly; SameSite=Lax; Path=/` (production-এ `__Host-` prefix সম্ভব); admin-এর ক্ষেত্রে ছোট TTL।
   - `[VERIFIED]` বর্তমান path-এ browser `supabase_admin.hashed_token` পায় এবং `verifyOtp` দিয়ে নিজেই session তৈরি করে; নতুন path-এ browser-কে কোনো token/hashed credential দেওয়া হবে না। (`supabase/functions/mnr-auth/index.ts:276-281`, `src/lib/mnr-auth.ts:193-219`)
   - Login session fixation এড়াতে callback-এ নতুন session ID ইস্যু করুন; state-changing request-এ অতিরিক্ত CSRF token + Origin/Referer allowlist যাচাই করুন।

4. Per-request authorization:
   - Cookie token hash → active, unexpired `app_sessions` row → active `app_users` → `/api/me` returns non-sensitive profile only।
   - Admin endpoint-এ অতিরিক্তভাবে `admin_memberships` row (`active = true`, `expires_at` ভবিষ্যতে, role অনুমোদিত) চেক করুন; প্রতি request-এ MNR role string-এর ওপর ভরসা করবেন না।
   - `[ASSUMPTION]` MNR-এর role/expiry live-এ কীভাবে বদলায় এবং app কীভাবে তা জানবে (introspection/webhook/periodic sync) অনিশ্চিত। যতক্ষণ একটি trusted revocation signal না আছে, local admin offboarding অবিলম্বে DB flag পরিবর্তন করবে এবং MNR-side role-কে শুধু প্রাথমিক eligibility/deny signal হিসেবে ব্যবহার করবে।
   - Admin membership expiry-তে session revoke করুন; sensitive action-এর আগে re-auth বা step-up (MNR-side MFA থাকলে) বিবেচনা করুন।

5. Logout ও revocation:
   - `POST /api/auth/logout` server session row revoke করে, refresh/rotation family থাকলে সব বাতিল করে, cookie clear করে (Max-Age=0) এবং `204`/redirect দেয়।
   - `[VERIFIED]` বর্তমানে Profile logout শুধু localStorage clears, কিন্তু Supabase session থাকে; এই gap নতুন design-এ অবশ্যই বন্ধ করতে হবে। (`src/context/UserContext.tsx:79-86`, `src/pages/Profile.tsx:251-258`)
   - Admin deactivate/role downgrade করলে ওই user-এর সব `app_sessions` revoke করুন; "logout all devices" endpoint দিন।

**সুপারিশকৃত minimum schema (DDL নয়, design sketch):**

| Table | Purpose / required constraints |
|---|---|
| `app_users` | `id uuid primary key`, `issuer text`, `subject text`, `email text null`, `email_verified boolean default false`, `display_name text`, `status text`, `created_at`, `updated_at`, `unique(issuer, subject)` |
| `user_identities` (ঐচ্ছিক) | Future provider/add-on identity linking-এর জন্য `(issuer, subject)` composite unique; email unique নয় |
| `admin_memberships` | `user_id references app_users`, `role` check constraint (`super_admin`, `editor` ইত্যাদি canonical list), `active boolean`, `expires_at timestamptz null`, `granted_by`, `created_at`, `revoked_at`, partial unique index active row-এর জন্য |
| `app_sessions` | `token_hash bytea primary key`, `user_id`, `created_at`, `last_seen_at`, `expires_at`, `revoked_at`, `revoked_reason`, `ip_hash`/`user_agent_hash` ঐচ্ছিক (PII minimize) |
| `oauth_transactions` | `state_hash primary key`, `code_verifier` (server-only, short TTL; encryption-at-rest বিবেচনা), `nonce`, `return_to`, `created_at`, `expires_at`, `consumed_at` |
| `admin_audit_log` | `id bigserial`, `actor_user_id`, `action`, `target_table`, `target_id`, `before_summary jsonb`, `after_summary jsonb`, `request_id`, `created_at`; append-only grant |

**নিরাপত্তা নিয়ম:** `oauth_transactions`, session secret, `code_verifier` ও MNR token কখনো browser localStorage/sessionStorage বা service worker cache-এ রাখবেন না। Password field, password hashing, password reset, email magic-link—সব বাদ যাবে, কারণ active app-এ password auth নেই; MNR ID-ই credential-এর মালিক। (`src/pages/Login.tsx:28-53`, `src/components/auth/LoginDialog.tsx:29-51`, `src/pages/Profile.tsx:73-82`)

### 7.3 Admin authorization, Data API ও database least privilege

**স্তরভিত্তিক নিয়ন্ত্রণ:**

1. **Application layer:** প্রতিটি `/api/admin/*` endpoint-এ session, active user, active admin membership, role permission ও CSRF/Origin যাচাই; request body server-side schema validation (zod/JSON schema); error response-এ internal detail নয়।
2. **Transaction layer:** Admin mutations Neon Function থেকে SQL transaction-এ execute হবে—parent + join rows + audit একই transaction; ব্যর্থ হলে সম্পূর্ণ rollback। `[VERIFIED]` বর্তমান client-side multi-call writes rollback ছাড়া চলে এবং reorder/delete bugs আছে; এগুলো নতুন API-তে পুনরাবৃত্তি করা যাবে না। (`src/admin/lib/actions.ts:104-243,285-355,436-450,516-529`)
3. **Database layer:** Runtime role হবে non-owner least-privilege; `REVOKE` from `PUBLIC`; `ENABLE` + `FORCE ROW LEVEL SECURITY`; direct `authenticated`/`anon` Supabase role নেই। Table owner/migration role শুধু deployment/migration-এ ব্যবহৃত হবে, runtime DB URL-এ কখনো নয়।
4. **Public read:** আলাদা `app_public_reader` role শুধু published catalogue view/column SELECT করতে পারবে; admin table, user table, session table, audit log-এ কোনো grant থাকবে না। `security_invoker` view অথবা RLS-সহ base table—যেটাই নেওয়া হোক, effective permission execute করে test করতে হবে।

**প্রস্তাবিত database roles:**

| Role | Allowed | Forbidden |
|---|---|---|
| `neondb_owner` / migration role | DDL, migrations, backups | Runtime Function connection |
| `app_auth_runtime` | `app_users`, `user_identities`, `app_sessions`, `oauth_transactions`-এ সীমিত SELECT/INSERT/UPDATE (transactional helper) | Catalogue admin writes, audit manipulation |
| `app_admin_runtime` | Catalogue CRUD + audit append, শুধু Function server-side authz-এর পর | User/session tables-এর unrestricted access, DDL, superuser |
| `app_public_reader` | শুধু published catalogue view/read RPC | কোনো write, unpublished row, admin/user/audit table |
| Data API role (যদি চালু করা হয়) | শুধু নির্দিষ্ট public read view/table-এ SELECT | Admin CRUD, auth tables, Storage credentials |

- `[VERIFIED]` Neon Data API-তে JWT-এর `role` claim DB role select করে, `auth.user_id()` `sub` claim থেকে আসে; missing token `401`, RLS-owned authorization ছাড়া কিছুই সুরক্ষিত নয়; default CORS `*` restrict করা দরকার। (Neon docs, 2026-12-26: [Data API access control](https://neon.com/docs/data-api/access-control), [Manage](https://neon.com/docs/data-api/manage))
- `[VERIFIED]` Data API branch/database-ভিত্তিক enable করা যায় এবং schema cache refresh লাগে; এটি IP Allow/Private Networking-এর সঙ্গে support করে না। (Neon docs, 2026-12-26: [Data API manage](https://neon.com/docs/data-api/manage))
- **সিদ্ধান্ত:** Admin CRUD কখনো direct Data API-তে যাবে না। Public catalogue-র জন্য প্রথমে `/api/public/*` server endpoint; পরে যদি Data API নেওয়া হয়, তবে শুধু dedicated read-only role, restricted CORS, published-only predicate/view এবং আলাদা staging test-এর পর।

**`authenticated` RLS-এর বদলে যা করবেন না:** Supabase migration-এর `TO authenticated USING (true) WITH CHECK (true)` policy Neon-এ কপি করবেন না। Neon-এ Supabase-এর `authenticated`/`anon` role বা `auth.uid()` default-এ থাকে না; Neon-এর claim/role মডেল আলাদা। (`supabase/migrations/20260101000000_admin_write_policies.sql:23-60`)

### 7.4 Data migration strategy

- `[VERIFIED]` Neon-এর official Supabase guide `pg_dump -Fc --schema=public` এবং `pg_restore --no-owner --no-acl` ব্যবহার করতে বলে, pooled connection এড়াতে বলে, এবং Auth/Storage-কে আলাদা service হিসেবে দেখতে বলে; near-zero downtime দরকার হলে logical replication-এর পথ আছে। (Neon docs, 2026-12-26: [Migrate from Supabase](https://neon.com/docs/import/migrate-from-supabase))
- **Phase 1 — Schema discovery:** Live Supabase থেকে `public` schema-এর table, column, type, default, identity/sequence, PK/FK, unique/check constraint, index, view, materialized view, trigger, function/procedure, extension, grant ও RLS policy export করুন। `[VERIFIED]` repo-তে শুধু একটি policy migration আছে; সম্পূর্ণ schema নেই। (`supabase/migrations/20260101000000_admin_write_policies.sql:1-102`, `supabase/config.toml:1-5`)
- **Phase 2 — Compatibility cleanup:** `public`-এর কোনো object `auth.users`, `auth.uid()`, `storage.*`, `anon`, `authenticated`, Supabase-specific extensions/functions ব্যবহার করলে তা চিহ্নিত করুন। `pg_dump --schema=public` নিলেও FK/view/function dependency restore-এ fail করতে পারে; restore-এর আগে নতুন role/helper বা design-এ প্রতিস্থাপন করুন। এটা `[ASSUMPTION]` যে live schema-তে এমন dependency আছে কি না; schema inventory-ই এর উত্তর দেবে।
- **Phase 3 — Dry run:** একটি Neon staging/preview branch-এ dump restore করুন; `--no-owner --no-acl` ব্যবহার করুন। Restore-এর পর নতুন DDL baseline (least-privilege grants + RLS + new auth/audit tables) প্রয়োগ করুন। Row count, PK/FK orphan check, sequence current value, index/constraint presence এবং critical query result compare করুন।
- **Phase 4 — Auth/user mapping:** Supabase `auth.users` বা password hash/session কখনো Neon-এ migrate করবেন না। MNR `(issuer, sub)` থেকে `app_users` তৈরি করুন; পুরনো DB-তে user-owned data (যেমন favourites/playlists/history) থাকলে email-ভিত্তিক নয়, verified identity mapping দিয়ে owner user ID মেলান। `[ASSUMPTION]` live DB-তে এমন user-owned cloud data কতটা আছে তা অজানা।
- **Phase 5 — Cutover window:** Admin writes কম হওয়ায় [ASSUMPTION], প্রথমে ছোট read-only/maintenance window-তে final dump → restore → verify → switch করার সুপারিশ। যদি zero-downtime বাধ্যতামূলক হয়, logical replication/sync design আলাদা project plan দরকার; শুধু dump/restore দিয়ে double-write ছাড়া zero-loss নিশ্চিত করা যাবে না।
- **Phase 6 — Reproducibility:** নতুন repository-তে `migrations/` baseline রাখুন (Neon branch-এ প্রয়োগযোগ্য), dump/restore runbook ও checksum script রাখুন; stale `run_migration.sh`/`docs/blueprint.md`-এর ওপর ভরসা করবেন না। (`run_migration.sh:40-44`, `docs/blueprint.md:1-17`)

### 7.5 Media, Storage ও Google Drive backup

- `[VERIFIED]` Active app-এ audio/cover DB-তে URL হিসেবে থাকে এবং `storage.from(...)` কল পাওয়া যায়নি; audio/cover admin form-এ URL text input। (`src/admin/components/admin/audios/AudioForm.tsx:316-389`, `src/lib/media-sources.ts:39-48,87-105`)
- **Media inventory:** Deployment-এর আগে DB-র সব audio URL, mirror URL ও cover URL scan করে host অনুযায়ী তালিকা করুন। কোনো URL `*.supabase.co/storage/...` হলে Supabase project delete করার আগেই object download/transfer করতে হবে; নাহলে playback ভেঙে যাবে। `[ASSUMPTION]` কতগুলো URL Supabase Storage-এ point করে তা live data ছাড়া জানা যাবে না।
- **প্রস্তাবিত media strategy:**

| Option | উপযুক্ততা | সতর্কতা |
|---|---|---|
| বিদ্যমান external host/CDN রাখা | সবচেয়ে কম ঝুঁকি, যদি host নির্ভরযোগ্য ও legal rights স্পষ্ট হয় | URL host inventory, CSP, prefetch allowlist, availability ও privacy যাচাই করুন |
| আলাদা object storage + CDN (R2/S3/CloudFront ইত্যাদি) | Public audio streaming ও global latency-র জন্য উপযুক্ত | খরচ, egress, signed URL policy আলাদা করে নির্ধারণ করুন |
| Neon Object Storage | Admin upload/private file বা ছোট সীমিত use case-এর জন্য বিবেচ্য | `[VERIFIED]` Single-region, built-in CDN নেই; global low latency-র জন্য নিজের CDN লাগবে; Free-এ 5 GB/project এবং egress Postgres/Functions-এর সঙ্গে shared; credential branch-wide (`storage:read`/`storage:write`), per-user/per-object policy নেই; Neon-created bucket-এর default CORS `*`। ([Object Storage overview](https://neon.com/docs/storage/overview), [Authentication](https://neon.com/docs/storage/authentication), [Buckets](https://neon.com/docs/storage/buckets), [Plans](https://neon.com/docs/introduction/plans)) |
| Supabase Storage-এ থাকা | Migration-এর source হিসেবে শুধু সাময়িক | Decommission-এর পর ব্যবহারযোগ্য নয়; `[VERIFIED]` active codebase-এ Storage call নেই, তাই এটিকে target ধরার দরকার নেই |

- **Neon Object Storage ব্যবহার করলে:** Bucket `private` রাখুন, browser-কে কখনো storage credential দেবেন না; server-side Neon Function থেকে short-lived presigned URL তৈরি করুন, exact `Content-Type`/size/expiry সীমিত করুন, CORS restrict করুন। Public audio-র জন্য bucket `public_read` করলেও CORS `*` কমানো এবং CDN সামনে রাখা দরকার। `[VERIFIED]` presigned URL/policy, Range support ও S3-compatible subset রয়েছে; credential branch-scoped এবং server-side রাখতে হবে। (Neon docs, 2026-12-26: [Objects](https://neon.com/docs/storage/objects), [S3 compatibility](https://neon.com/docs/storage/s3-compatibility))
- **CSP/prefetch/PWA:** নতুন media host বা Neon Function origin হলে deployed `public/.htaccess:32`-এর `connect-src`/`img-src`/`media-src` এবং `src/lib/audio-prefetch.ts:37-48`-এর host allowlist আপডেট করুন। `index.html:24`-এর `stream.mnr.world` preconnect সত্যিই ব্যবহৃত হলে CSP-তে সেটি যোগ করুন, নাহলে বাদ দিন। Service worker-এর navigation fallback `/api/` ও `/rest/` বাদ রাখে (`vite.config.ts:107`); নতুন API path `/api/` হলে সেটি বজায় থাকবে, কিন্তু API response কখনো cache করা যাবে না।
- **Google Drive backup:** Feature রাখলে allowlist-based backup/restore করুন—শুধু নির্দিষ্ট preference/local media metadata key, সব `sb-*`/session/auth/CSRF/role key সম্পূর্ণ বাদ; restore-এ schema/type validate করে allowlist ছাড়া কিছু লিখবেন না বা বিদ্যমান preference মুছবেন না। `[VERIFIED]` বর্তমান code সব localStorage (কিছু key ছাড়া) backup করে এবং restore-এ প্রায় সব key মুছে ফেলে; token `sessionStorage`-এ রাখে। (`src/lib/google-drive-backup.ts:18-27,168-183,301-365`, `src/pages/Profile.tsx:60-66,634-636`)
- **Migration-কালীন সিদ্ধান্ত:** Backup feature cutover-এর সময় temporary flag দিয়ে বন্ধ রাখা এবং auth migration শেষে hardened version চালু করা নিরাপদ। `[ASSUMPTION]` কে কে এই feature ব্যবহার করে এবং তাদের backup compatibility প্রয়োজন কি না তা product owner-কে জিজ্ঞেস করতে হবে।

### 7.6 Client, env থেকে secrets এবং deployment configuration

**Frontend refactor checklist:**

- `@supabase/supabase-js` dependency ও `src/lib/supabase.ts` সরান; সব query নতুন `/api/public/*` বা `/api/admin/*` client-এ migrate করুন। (`package.json:38`, `src/lib/supabase.ts:1-30`)
- `src/lib/mnr-auth.ts`-এর browser-side PKCE/state/localStorage flow সরিয়ে server `/api/auth/mnr/start`-এ redirect করুন; `AuthCallback` শুধু server callback-এর result দেখাবে, token exchange করবে না। (`src/lib/mnr-auth.ts:96-219`, `src/pages/AuthCallback.tsx:20-47`)
- `UserContext` থেকে base64-encoded profile/role/localStorage identity সরান; `/api/me` server session থেকে non-sensitive display profile আনুন এবং UI state হিসেবে রাখুন। (`src/context/UserContext.tsx:13,68-86,107-135,256-298`)
- Password field/form, dead `saveUser` path, misleading "saved in local storage" message সরান; Profile-এ MNR ID account link দিন। (`src/pages/Login.tsx:28-53,86-140`, `src/components/auth/LoginDialog.tsx:29-51,69-94`, `src/pages/Profile.tsx:43,73-82,219-237`, `src/lib/actions.ts:2-10`)
- Admin route guard শুধু UX redirect থাকবে; প্রতিটি admin API call-এর `401/403` response-এ UI access বন্ধ করবে। `useAdminAuth`/localStorage hint-কে আর কোনো authorization decision-এ ব্যবহার করবেন না। (`src/admin/context/AdminAuthProvider.tsx:31-76`, `src/admin/App.tsx:23-35`)
- `api-client.ts`-এর inconsistent unpublished filter ও stub local-only favorites/playlists সরিয়ে server API contract-এর সঙ্গে মেলান। (`src/lib/api-client.ts:157-178,278-286,449-488`)
- Service worker/old cache purge strategy ঠিক করুন যাতে পুরনো build-এর cached assets/token-bearing HTML না থাকে; build versioning/update flow test করুন। (`vite.config.ts:92-199`)

**Env/secrets migration matrix (শুধু key নাম; কোনো value নয়):**

| Key / secret | কোথায় থাকবে | Migration action |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Client build | Cutover-এর পর সম্পূর্ণ বাদ; নতুন build-এ আর নেই |
| `VITE_MNR_ID_URL`, `VITE_MNR_CLIENT_ID`, `VITE_MNR_REDIRECT_URI` | বর্তমান client build / untracked env | Server-side OAuth start/callback-এর পর client-এ দরকার নেই; value report/commit-এ নয় |
| `VITE_GOOGLE_CLIENT_ID` | Client / untracked env | Backup feature রাখলে শুধু তখনই; public client ID হলেও value commit/report-এ নয় |
| `VITE_API_URL` | Untracked env | Same-origin `/api` হলে বাদ বা empty; cross-origin হলে শুধু base URL, কোনো secret নেই |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Untracked local env-এ key আছে; server-side DB connection | Local file safe store-এ সরান; Neon runtime-এ least-privilege app role-এর আলাদা connection variable দিন; owner/unpooled URL শুধু migration/backup tool-এ |
| `MNR_CLIENT_SECRET` | Neon Function secret (server-only) | Raw MNR token response/log কখনো leak করবে না; rotate procedure লিখে রাখুন; Edge Function-এর পুরনো secret cutover-এর পর revoke |
| `APP_ORIGIN`, `ALLOWED_ORIGINS`, `MNR_ISSUER`, `MNR_TOKEN_ENDPOINT`, `MNR_JWKS_URL` (যদি থাকে) | Neon Function env/config | Exact value পরিচালনা দল নির্ধারণ করবে; wildcard origin নয় |
| Session/encryption key (প্রয়োজনে) | Neon Function secret | Opaque random session token hash করলে মূলত DB lookup; `code_verifier`/external token encrypt করতে দরকার হলে আলাদা key rotation plan |
| Supabase service role/JWT secret/DB password | বর্তমান server-side only | Cutover ও rollback window শেষে revoke/rotate; কখনো `VITE_*` নয় বা repo-তে নয় |

- `[VERIFIED]` Neon Function secrets write-only হিসেবে deploy করা যায় (`--env`/`neon.ts`); env/config আলাদা রাখুন এবং deployment artifact-এ secret hardcode করবেন না। (Neon docs, 2026-12-26: [Functions environment variables](https://neon.com/docs/compute/functions/environment-variables), [Deploy](https://neon.com/docs/compute/functions/deploy))
- `[VERIFIED]` `.env.example:12-15` নিজেই সতর্ক করে যে `VITE_*` client bundle-এ inline হয়; তবু root-এর untracked `doc_*.env.local` file `.gitignore` (`:56-59`) ও deployed Apache `.htaccess` (`public/.htaccess:36-44`) দুই জায়গার pattern-এর বাইরে। Migration-এর অংশ হিসেবে ignore/deny pattern ও secret custody ঠিক করতে হবে।
- **Preferred deployment topology:** Static SPA + same-origin `/api/*` reverse proxy (Apache/CDN/edge) → Neon Function. Same-origin হলে cookie `SameSite=Lax` সহজ, CSRF surface কম, CSP `connect-src 'self'` সম্ভব। `[ASSUMPTION]` বর্তমান hosting/CDN reverse proxy অনুমোদন করে কি না তা hosting team-কে যাচাই করতে হবে; না করলে direct Function URL + `SameSite=None; Secure` + exact CORS allowlist + credentials policy লাগবে।
- **CSP/header target:** Production `connect-src`-এ শুধু same-origin API (ও দরকার হলে exact Neon Function origin) এবং অনুমোদিত third-party (Google Drive, media host); পুরনো `*.supabase.co`/`wss://*.supabase.co` cutover-এর পর বাদ। `img-src https:`-এর মতো broad directive যতটা সম্ভব সংকুচিত করুন। `[VERIFIED]` বর্তমান deployed CSP-তে পুরনো Supabase origin আছে এবং ভবিষ্যৎ Neon origin নেই। (`public/.htaccess:32`)
- **Deployed deny rules:** `public/.htaccess`-এ `.git`, `supabase/`, `homeuser/`, `*.env*`, `doc_*.env*`, backup/dump/sql file, OS/editor metadata deny যোগ করুন; root `.htaccess:56-62`-এর ওপর ভরসা করবেন না, কারণ deployed copy সেটি নয় (`public/.htaccess:14-18`)। SPA fallback যেন `.php`/config/secret path serve না করে।

### 7.7 Cutover, rollback, monitoring ও decommission

**Go/No-Go শর্ত (সবগুলো পূরণ না হলে production cutover নয়):**

- [ ] Section 5-এর P0 finding-গুলো বন্ধ: broad write RLS, client-only admin auth, legacy plaintext auth, env exposure path, raw token/log PII।
- [ ] Section 8-এর external প্রশ্নগুলোর critical উত্তর পাওয়া: Supabase live schema/RLS/Auth/Storage, MNR token/JWKS contract, deployment docroot, admin list।
- [ ] Staging-এ MNR login → session → admin write → logout → revoke flow এবং public read end-to-end pass; rollback rehearsal সফল।
- [ ] Data reconciliation pass; media URL inventory-তে কোনো অসমাধানকৃত Supabase Storage URL নেই; CSP/service worker/CDN config test pass।
- [ ] Neon plan/region/budget, backup/PITR/snapshot, rate/concurrency limits এবং monitoring/alerts অনুমোদিত।

**Cutover runbook (সুপারিশকৃত):**

1. **T-24h:** Final dry run; staging freeze-এ final dump restore rehearsal; on-call, rollback owner ও maintenance communication নির্ধারণ; Supabase backup/snapshot ও media export সংরক্ষণ।
2. **T0 (maintenance window):** Old app-এ admin writes বন্ধ/read-only mode; final `pg_dump` নিন; Neon production branch-এ restore + new migrations/roles/seed চালান; row count/checksum/constraint test pass করুন। MNR-এর production redirect URI নতুন callback-এ switch/register করুন (পুরনো URI cutover-এর আগে সরাবেন না যতক্ষণ rollback দরকার)।
3. **T0+:** Static deployment/CDN config switch করুন (new API base, CSP, `.htaccess`); health check (`/api/health` database ping) ও MNR login smoke test চালান; admin APIs চালু করুন শুধু smoke test pass-এর পর।
4. **T0+15–30m:** Read-only public traffic চালু রাখুন; admin writes frozen রাখুন যতক্ষণ MNR login/session/logout/admin CRUD/audit test pass না করে। এই সময়ে failure হলে rollback-এ কোনো new write হারানোর ঝুঁকি নেই।
5. **Point of no return:** প্রথম নতুন admin write accept করার পর rollback করলে নতুন DB-র writes reconciliation/backup restore লাগবে; এই সীমা স্পষ্টভাবে document ও approve করুন।
6. **T+7–30 দিন:** Old Supabase project ও পুরনো static artifact rollback-এর জন্য freeze/read-only রাখুন ( নতুন লগইন/session old system-এ যাবে না); logs/alerts monitor করুন। Rollback window শেষে final archive backup নিয়ে credentials revoke/rotate, Edge Function/Storage delete, Supabase project pause/delete, DNS/secret cleanup করুন।

**Rollback নীতি:**

- Cutover-এর আগে old build artifact + old API config reversible রাখুন; old Supabase DB-তে writes না হলে rollback straightforward: traffic/config old app-এ ফেরান।
- New DB-তে write গ্রহণ করার পর old app-এ ফিরলে সেই writes হারাবে; তাই হয় rollback-এ frozen window-র মধ্যে সীমাবদ্ধ রাখুন, নাহয় new DB backup থেকে recovery/reconciliation plan আলাদা অনুমোদন করুন।
- MNR redirect URI/allowlist দুটি (old+new) সাময়িক রাখার প্রয়োজন হতে পারে; rollback window শেষে old URI সরান। `[ASSUMPTION]` MNR একাধিক redirect URI allow করে কি না—Section 9-এ যাচাই করতে হবে।

**Monitoring ও capacity (Neon constraints prospective):**

- Auth Funnel: start→callback success rate, invalid state/replay count, token exchange failure, MNR error codes (PII/token ছাড়া log)।
- API: 4xx/5xx, latency, DB pool/connection errors, transaction rollback, audit write failure।
- Capacity: `[VERIFIED]` Functions default account-level concurrency 100, invocation/TTFB limit 15 min, fixed 2048 MiB memory; Free plan-এ 5-min scale-to-zero এবং 100 CU-hours/project/month; egress 5 GB/project/month shared। Launch/Scale-এ 500 GB/project egress অন্তর্ভুক্ত ও তারপর $0.09/GB। Alert দিন: concurrency limit-এর 70%, egress 70/90%, invocation quota, Function error spike, cold-start latency। (Neon docs, 2026-12-26: [Runtime limits](https://neon.com/docs/compute/functions/reference/runtime-limits), [Plans](https://neon.com/docs/introduction/plans), [Pricing](https://neon.com/pricing))
- Region: Functions/Object Storage available region সীমিত (`aws-us-east-2`, `aws-us-east-1`, `aws-eu-central-1`, `aws-ap-southeast-1`); Bangladesh-এর user-দের জন্য Singapore latency measure করে select করুন। `[ASSUMPTION]` actual user distribution ও p95 latency এখনো অজানা।
- Deploy safety: `[VERIFIED]` deploy-এর পর পুরনো Function version প্রায় ১ মিনিট request serve করতে পারে; schema/API incompatible deploy-এ backward-compatible expansion/contraction ব্যবহার করুন। (Neon docs, 2026-12-26: [Functions deploy](https://neon.com/docs/compute/functions/deploy))
- Backup: Neon branch/instant restore ও snapshot policy plan করুন; Free plan-এ history/snapshot সীমিত, paid plan-এ retention/branch restore capability যাচাই করুন; restore drill staging-এ test করুন। `[ASSUMPTION]` business-এর RPO/RTO এখনো নির্ধারিত নয়।

### 7.8 গৃহীত ও প্রত্যাখ্যাত alternatives

| Alternative | সিদ্ধান্ত | কারণ |
|---|---|---|
| MNR ID → সরাসরি Neon Auth OAuth provider | **প্রত্যাখ্যাত** | `[VERIFIED]` Neon Auth generic OIDC/OAuth provider support করে না; শুধু নির্দিষ্ট social providers। (Neon Auth OAuth docs, 2026-12-26) |
| Browser থেকে Neon Data API-তে admin write | **প্রত্যাখ্যাত** | `[VERIFIED]` Data API-র আলাদা permission layer নেই; custom JWT revoke-এর পরও expiry পর্যন্ত valid; admin authorization server-side business logic/audit/transaction দরকার। |
| MNR JWT-কে সরাসরি DB role permission হিসেবে ব্যবহার | **শর্তসাপেক্ষে প্রত্যাখ্যাত** | MNR `role`/`sub`/`aud`/JWKS contract যাচাই না হলে এবং short-lived revocation strategy না থাকলে নয়; তবুও admin writes-এর জন্য Function layer রাখুন। |
| Supabase `auth`/`storage` schema ও RLS হুবহু copy | **প্রত্যাখ্যাত** | Supabase-specific roles/functions/services Neon-এ নেই; broad policies insecure; Storage objects/tokens portable নয়। |
| Neon Object Storage-কে default audio CDN বানানো | **প্রত্যাখ্যাত** | `[VERIFIED]` Built-in CDN নেই, single region, shared egress; audio streaming-এর জন্য external CDN বা dedicated object storage+CDN বেশি উপযুক্ত। |
| Legacy `homeuser/studio` auth/data migration | **প্রত্যাখ্যাত** | Plaintext passwords ও anon Supabase query security debt; শুধু legacy deploy remove/purge/rotate। |
| Client-side role/localStorage authorization | **প্রত্যাখ্যাত** | Tamperable; সব authorization server-side enforce হবে। |

---

## 8. Phased Migration Checklist (প্রতিটি ধাপে একটি Concrete Test)

> নিচের checklist-এর কোনো কাজ এখনো করা হয়নি; এটি approval-এর পর execute করার proposal। প্রতিটি ধাপের "Test" একটি নির্দিষ্ট pass/fail gate; production-এ destructive test চালানোর আগে staging/preview branch-এ চালান। `$...` placeholder গুলো secret manager/environment থেকে নিন, report/commit/console-এ value print করবেন না।

### Phase 0 — P0 Containment ও Baseline (production cutover-এর অনেক আগে)

#### Step 1 — বর্তমান Supabase-এ admin write ও signup containment

**কাজ:** Supabase dashboard-এ public email/password signup, anonymous signup ও অপ্রয়োজনীয় auth provider বন্ধ করুন; existing `auth.users`/identities audit করে শুধু অনুমোদিত admin রাখুন এবং অন্যান্য session revoke করুন। `authenticated` role-এর broad write policy/GRANT সরিয়ে explicit admin UID/role allowlist-ভিত্তিক policy বা temporary read-only mode চালু করুন; `[VERIFIED]` বর্তমান migration-এ `USING (true)/WITH CHECK (true)` ও anon full read আছে। (`supabase/migrations/20260101000000_admin_write_policies.sql:23-60`) Admin app সাময়িকভাবে write না পারলেও security প্রথমে; Neon admin API ready হলে cutover পর্যন্ত controlled process নির্ধারণ করুন।

**Test (single gate):** Supabase SQL editor-এ read-only query চালিয়ে confirm করুন broad write policy সংখ্যা শূন্য:

```sql
select count(*) as broad_write_policies
from pg_policies
where schemaname = 'public'
  and cmd in ('ALL','INSERT','UPDATE','DELETE')
  and (qual = 'true' or with_check = 'true');
-- expected: 0
```

#### Step 2 — Legacy, env file ও public exposure containment

**কাজ:** Live deployment থেকে `homeuser/studio` ও পুরনো build সরান; untracked `doc_*.env.local` নিরাপদ secret store-এ সরান (webroot/repo-র বাইরে), `.gitignore`-এ `*.env`, `*.env.local`, `doc_*.env*`, `supabase/.temp/` যোগ করুন; deployed `public/.htaccess`/web server config-এ dotfile, `.git`, `supabase`, `homeuser`, `*.env*`, `doc_*` deny করুন। File বা credential কোথাও leak হয়ে থাকলে `DATABASE_URL*`/DB password ও সংশ্লিষ্ট key rotate করুন। `[VERIFIED]` deployed copy `public/.htaccess` root `.htaccess`-এর deny rule পায় না এবং শুধু `^\.env` ধরে। (`public/.htaccess:14-18,36-44`, `.htaccess:56-62`, `.gitignore:56-59`)

**Test (single gate):** Production host-এ একক probe script চালিয়ে ensure করুন sensitive path কখনো `200` নয়:

```bash
for p in /.git/config /supabase/config.toml /homeuser/studio/ /doc_2026-11-15_18-37-44.env.local; do
  code=$(curl -sS -o /dev/null -w '%{http_code}' "https://${PROD_HOST}${p}")
  case "$code" in 403|404) ;; *) echo "FAIL $p -> $code"; exit 1;; esac
done
echo "PASS"
```

#### Step 3 — MNR ID contract ও staging redirect যাচাই

**কাজ:** MNR ID টিমের সঙ্গে লিখিতভাবে confirm করুন: authorize endpoint, `response_type=code`, PKCE S256 বাধ্যতামূলক কি না, client authentication method, token response schema, `sub`/`iss`/`aud`/`role`/`expired_at` semantics, id_token/JWKS/userinfo/introspection availability, exact redirect URI, multiple redirect URI support, secret rotation, rate limit। Staging-এ exact callback URI নিবন্ধন করুন এবং একবারের authorization code-এর server-side exchange spike চালান। `[VERIFIED]` বর্তমান code authorize URL-এ `response_type` পাঠায় না এবং token response-এর field অনুমান করে। (`src/lib/mnr-auth.ts:120-128`, `supabase/functions/mnr-auth/index.ts:71-92,166-181`)

**Test (single gate):** Staging-এ একই authorization code দুবার server-side exchange করুন; প্রথমটি সফল হয়ে প্রত্যাশিত `sub`/`iss`/role/expiry field দেয় এবং দ্বিতীয়টি `400 invalid_grant`-জাতীয় error দেয় (PKCE verifier ছাড়া exchange-ও reject হয়)।

### Phase 1 — Neon Foundation ও Data

#### Step 4 — Live schema/data inventory ও baseline dump

**কাজ:** Supabase থেকে `public` schema-র full schema-only ও data dump নিন (`pg_dump -Fc --schema=public`, pooled connection নয়); extension, trigger, function, view, policy, storage bucket/object, Edge Function secret নামের তালিকা ও media URL host inventory তৈরি করুন; active admin ও MNR `sub` mapping খসড়া করুন; dump/backup encrypted storage-এ রাখুন। `[VERIFIED]` repo-তে active schema-র সম্পূর্ণ DDL নেই। (`supabase/config.toml:1-5`, `supabase/migrations/20260101000000_admin_write_policies.sql:1-102`)

**Test (single gate):** Dump archive-এ `public` base table-এর data entry সংখ্যা live DB-র table সংখ্যার সমান:

```bash
src=$(psql "$SUPABASE_DB_URL" -Atc \
  "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")
dmp=$(pg_restore -l baseline.dump | grep -c ' TABLE DATA public ')
test "$src" -eq "$dmp" && echo "PASS tables=$src"
```

#### Step 5 — Neon project, branch, region, plan ও secrets setup

**কাজ:** Production/staging/preview branch model, region (Singapore latency test-সহ), plan (production-এ Free নয়; egress/compute estimate), backup/snapshot policy, budget alert ও on-call access নির্ধারণ করুন। Neon Function secrets write-only-ভাবে set করুন; `DATABASE_URL`-এর default `neondb_owner` connection runtime-এ ব্যবহার না করে least-privilege role-এর variable তৈরি করুন। `[VERIFIED]` Free plan-এ 5 GB/project/month shared egress, 5-min scale-to-zero, 100 CU-hours; Functions default 100 concurrent invocation; `DATABASE_URL` default owner হিসেবে inject হয়। (Neon docs, 2026-12-26: [Plans](https://neon.com/docs/introduction/plans), [Pricing](https://neon.com/pricing), [Functions env](https://neon.com/docs/compute/functions/environment-variables), [Runtime limits](https://neon.com/docs/compute/functions/reference/runtime-limits))

**Test (single gate):** Staging parent branch-এ marker table তৈরি করে তারপর child branch তৈরি করুন; child-এ একটি marker insert করে parent-এ marker absent এবং child-এ present—দুই condition একই query pair-এ confirm করুন:

```bash
# (১) child branch তৈরির আগে staging parent-এ:
psql "$NEON_PARENT_URL" -v ON_ERROR_STOP=1 -c "create table if not exists public._migration_marker(id int);"
# (২) child branch তৈরির পর:
psql "$NEON_BRANCH_URL" -Atc "insert into public._migration_marker values (1);"
test "$(psql "$NEON_PARENT_URL" -Atc 'select count(*) from public._migration_marker')" = "0"
test "$(psql "$NEON_BRANCH_URL" -Atc 'select count(*) from public._migration_marker')" = "1" && echo "PASS"
```

#### Step 6 — Schema compatibility cleanup ও staging restore

**কাজ:** Supabase-specific `auth.*`/`storage.*` reference, `anon`/`authenticated` role grant/policy, extension dependency চিহ্নিত করে নতুন baseline DDL-এ প্রতিস্থাপন করুন। Staging Neon branch-এ `pg_restore --no-owner --no-acl` চালান; তারপর নতুন auth/session/admin/audit table ও migration baseline প্রয়োগ করুন। `[VERIFIED]` Neon guide `--no-owner --no-acl` ও `--schema=public` recommends করে এবং Auth/Storage আলাদা service হিসেবে রাখে। (Neon docs, 2026-12-26: [Migrate from Supabase](https://neon.com/docs/import/migrate-from-supabase))

**Test (single gate):** Restore-এর পর প্রতিটি `public` base table-এর row count live source-এর সঙ্গে মিলে যাক—একটি checksum query-র দুই output তুলনা করুন:

```bash
q="select md5(string_agg(table_name||':'||row_count, ',' order by table_name))
   from (select table_name, (xpath('/row/c/text()', query_to_xml(
     format('select count(*) as c from public.%I', table_name), false, true, '')))[1]::text::bigint as row_count
     from information_schema.tables
     where table_schema='public' and table_type='BASE TABLE') s;"
src=$(psql "$SUPABASE_DB_URL" -Atc "$q")
dst=$(psql "$NEON_STAGING_URL" -Atc "$q")
test "$src" = "$dst" && echo "PASS $dst"
```

#### Step 7 — Least-privilege roles, GRANT ও RLS প্রয়োগ

**কাজ:** `app_auth_runtime`, `app_admin_runtime`, `app_public_reader` roles তৈরি করুন; `PUBLIC` থেকে unnecessary privilege revoke করুন; table owner শুধু migration role রাখুন; runtime role-এ `ENABLE` + `FORCE ROW LEVEL SECURITY`; admin/user/session/audit table-এ public grant শূন্য করুন; published content-এর জন্য server-side predicate/view নির্ধারণ করুন। `app_admin_runtime`-এর policy explicit server-set actor context/role permission-এ সীমিত হবে—কোনো `USING (true)` নয়। `[VERIFIED]` Neon Data API-র authorization পুরোপুরি Postgres GRANT/RLS-নির্ভর, আর Functions-এর default DB URL owner হিসেবে inject হতে পারে। (Neon docs, 2026-12-26: [Data API access control](https://neon.com/docs/data-api/access-control), [Functions env](https://neon.com/docs/compute/functions/environment-variables))

**Test (single gate):** Privilege introspection query-তে public reader-এর কোনো write privilege বা audit/user table SELECT privilege নেই:

```sql
select has_table_privilege('app_public_reader','public.podcasts','INSERT') as can_insert,
       has_table_privilege('app_public_reader','public.admin_audit_log','SELECT') as can_read_audit;
-- expected: f | f
```

### Phase 2 — Auth Bridge ও API Implementation

#### Step 8 — Neon Function-এ MNR auth bridge ও secure session

**কাজ:** `/api/auth/mnr/start`, `/api/auth/mnr/callback`, `/api/me`, `/api/auth/logout` implement করুন—server-side state/PKCE, one-time code exchange, strict redirect URI, token/claim validation (MNR contract অনুযায়ী), `(iss, sub)` identity mapping, opaque session hash + `HttpOnly; Secure; SameSite=Lax` cookie, CSRF/Origin check, rate limiting ও PII-free logging সহ। Browser response-এ raw MNR token, Supabase token, `hashed_token` বা session token body-তে দেবেন না। `[VERIFIED]` বর্তমান bridge raw token JSON ও `hashed_token` browser-কে দেয় এবং email/role log করে। (`supabase/functions/mnr-auth/index.ts:203-217,276-281`)

**Test (single gate):** Staging E2E login-এ `Set-Cookie`-তে `HttpOnly`, `Secure`, `SameSite=Lax` আছে, callback HTML/JSON body-তে `access_token`/`refresh_token`/`id_token` string নেই, এবং একই callback URL দ্বিতীয়বার hit করলে `400` এবং মোট session row একটি—এই assertion script একটি gate হিসেবে pass করবে।

#### Step 9 — Server-side admin authorization allowlist

**কাজ:** `admin_memberships` table duplicate/active/expiry constraint সহ তৈরি করুন; initial admin-দের MNR `sub`/`issuer` verified mapping দিয়ে manual seed করুন (email নয়); প্রতিটি `/api/admin/*` request-এ active user + active membership + expiry + role permission চেক করুন; expired/downgraded admin-এর session revoke করুন; token/response body-তে admin role UI hint ছাড়া authoritative কিছু দেবেন না। `[VERIFIED]` বর্তমান UI localStorage role hint + যেকোনো access token-এ admin ধরে এবং server-side claim যাচাই করে না। (`src/admin/context/AdminAuthProvider.tsx:31-76`, `src/lib/mnr-auth.ts:222-226`)

**Test (single gate):** Staging admin login করার পর DB-তে তার `admin_memberships.active=false` করুন; একই cookie দিয়ে যেকোনো একটি admin write endpoint কল করলে `403` (অথবা revoked session-এর ক্ষেত্রে `401`) এবং কোনো DB write না হওয়া নিশ্চিত করুন।

#### Step 10 — Session lifecycle, logout, revocation ও admin offboarding

**কাজ:** Session rotation, "logout all devices", admin offboarding flow, expired/revoked cookie cleanup, MNR role revocation guidance ও audit log implement করুন; `POST /api/auth/logout`-এ session row `revoked_at` set এবং cookie clear করুন; client Profile logout-কে এই endpoint-এ যুক্ত করুন। `[VERIFIED]` বর্তমান Profile logout শুধু localStorage clears; admin logout আলাদা client path-এ Supabase signOut ডাকে। (`src/context/UserContext.tsx:79-86`, `src/pages/Profile.tsx:251-258`, `src/admin/context/AdminAuthProvider.tsx:86-93`)

**Test (single gate):** Login cookie capture করে logout-এর পর সেই পুরনো cookie দিয়ে `/api/me` এবং একটি admin endpoint কল করুন; দুটোই `401` এবং DB-তে ওই session row-এর `revoked_at` non-null হবে—একটি test script-এ pass/fail নির্ধারণ করুন।

#### Step 11 — Transactional admin API, server validation ও audit log

**কাজ:** সব admin CRUD Neon Function-এ SQL transaction-এ migrate করুন; parent+join replace `INSERT ... ON CONFLICT`/delete+insert একই transaction-এ; join FK/unique constraint নিশ্চিত করুন; server-side zod/schema validation; `.select`/rowcount check; join table-এর actual column যাচাই (অনুমান করা `id` নয়); প্রতিটি mutation-এ actor/target/before-after/request-id সহ append-only audit log; idempotency key ও rate limit যোগ করুন। `[VERIFIED]` বর্তমান client-side writes multi-call, rollback-হীন এবং reorder-এ join table-এর না-থাকা `id` ধরে। (`src/admin/lib/actions.ts:104-243,285-355,436-450,516-529`)

**Test (single gate):** Staging-এ একটি podcast-এর category join-এ invalid FK/index violation trigger করে update endpoint কল করুন; response non-2xx হবে এবং target podcast-এর পুরনো field/join links অপরিবর্তিত থাকবে (কোনো orphan/deleted link নেই)।

#### Step 12 — Public read path, published predicate ও Data API সিদ্ধান্ত

**কাজ:** Public catalogue-র জন্য versioned read API (অথবা শর্ত পূরণ হলে restricted Data API) তৈরি করুন; একটাই authoritative `is_published`/`published_at` predicate সব list/get/category/artist/playlist query ও DB policy-তে ব্যবহার করুন; CORS/Origin allowlist restrict করুন; admin read API আলাদা scope-এ রাখুন। `[VERIFIED]` বর্তমান code-এ `created_at <= now` filter কিছু path-এ আছে, অনেক get/embedded/widget path-এ নেই এবং anon RLS সব row দেখায়। (`src/lib/api-client.ts:166-178,278-286,362-447`, `src/lib/data.ts:14-48,134-173`, `supabase/migrations/20260101000000_admin_write_policies.sql:51-60`)

**Test (single gate):** Staging-এ future/unpublished fixture তৈরি করে list, by-ID, category-embedded, artist-embedded ও playlist-embedded—সব public endpoint-এ সেটি অনুপস্থিত; `app_public_reader` connection-এ সরাসরি base table query-ও row ফেরত দেয় না। (একটি parameterized test script সব endpoint iterates করবে।)

### Phase 3 — Client, Media ও Deployment Hardening

#### Step 13 — Frontend auth/UI cleanup

**কাজ:** Supabase JS/auth dependency ও `src/lib/supabase.ts` সরান; browser OAuth/PKCE/localStorage state code সরিয়ে server endpoints-এ যান; `UserContext` base64 profile/role/localStorage identity সরান; dead username/password form, Profile password field ও no-op `saveUser` প্রতিস্থাপন করুন; `/api/me` + `/api/auth/logout` wire করুন; admin UI redirect শুধু UX-এ রাখুন। `[VERIFIED]` Active code-এ supabase-js dependency, browser token exchange, dead password forms ও localStorage identity আছে। (`package.json:38`, `src/lib/supabase.ts:1-30`, `src/lib/mnr-auth.ts:96-219`, `src/pages/Login.tsx:28-53`, `src/components/auth/LoginDialog.tsx:29-51`, `src/pages/Profile.tsx:43,73-82,219-258`, `src/context/UserContext.tsx:68-86`)

**Test (single gate):** Browser E2E (staging) login করে inspect করুন: `localStorage`/`sessionStorage`-এ কোনো Supabase/MNR token, `user_profile`, role বা `sb-*` key নেই; password input নেই; logout-এর পর `/api/me` `401` এবং admin URL সরাসরি hit করলেও server API `401`—এই assertion gate pass করবে।

#### Step 14 — Media URL migration, Google Drive backup hardening ও PWA cache

**কাজ:** DB-র সব media URL scan/rewrite করুন; unmigrated Supabase Storage object থাকলে cutover-এর আগে transfer করুন; prefetch allowlist/CSP host তালিকা আপডেট করুন; Google Drive backup allowlist-based করুন এবং auth/session/credential key সম্পূর্ণ exclude করুন; restore schema validate করুন যাতে unknown key লিখিত না হয় বা পুরনো preference মুছে না যায়; service worker old cache purge/version bump করুন। `[VERIFIED]` বর্তমান backup প্রায় সব localStorage key backup/restore করে এবং auth key exclude allowlist নেই। (`src/lib/google-drive-backup.ts:18-27,301-365`, `vite.config.ts:92-199`, `src/lib/audio-prefetch.ts:37-48`)

**Test (single gate):** Staging-এ একটি synthetic backup JSON-এ `sb-test-auth-token`, `__Host-session` ও একটি arbitrary unknown key Inject করে restore চালান; restore reject/ignore করবে, ওই key-গুলো localStorage-এ আসবে না এবং একটি pre-existing allowed preference অপরিবর্তিত থাকবে।

#### Step 15 — Deployment, CSP, headers, routing ও legacy cleanup

**কাজ:** Same-origin `/api/*` reverse proxy (অথবা অনুমোদিত direct Function origin), exact CSP `connect-src`/`img-src`/`media-src`, HSTS/frame/referrer/permission headers, deployed `.htaccess`-এ dotfile/env/legacy deny, SPA fallback safety ও service worker navigation rule ঠিক করুন; `*.supabase.co` CSP থেকে বাদ দিন। `[VERIFIED]` বর্তমান deployed CSP-তে পুরনো Supabase origin আছে, `connect-src`-এ ভবিষ্যৎ Neon origin নেই এবং root `.htaccess` deployed copy-তে নেই। (`public/.htaccess:14-56`, `index.html:24`, `vite.config.ts:92-222`)

**Test (single gate):** Staging deployment-এ একটি HTTP security probe script: app root `200`; `/.git/config`, `/supabase/config.toml`, `/homeuser/studio/`, `/*.env*` `403/404`; CSP-তে `supabase.co` নেই এবং intended API/media origin আছে; `sw.js` কোনো `/api/` response cache করে না—এই gate pass করবে।

### Phase 4 — Rehearsal, Production Cutover ও Decommission

#### Step 16 — Staging end-to-end, failure/rollback rehearsal ও capacity check

**কাজ:** Staging-এ পূর্ণ login→public read→admin write/audit→logout→token/cookie replay rejection flow, invalid session/expired membership, DB failure/rollback, cold start/100-concurrency boundary, media Range request ও cost/egress alert test করুন। Maintenance/rollback runbook ও negative test (`MNR token exchange fail`, `DB unavailable`, `invalid state`) চালান; rollback window-এ old app/DNS/config প্রস্তুত রাখুন।

**Test (single gate):** Staging cutover ও rollback rehearsal: cutover-এর পর প্রথম admin write-এর আগেই traffic/config old staging build-এ ফেরান; পুরনো login/admin read ও session path পূর্বের মতো কাজ করে এবং কোনো staging write হারায় না—RTO মাপা হয় ও নির্ধারিত সীমার মধ্যে থাকে।

#### Step 17 — Production cutover ও smoke verification

**কাজ:** Section 7.7 runbook অনুযায়ী maintenance window-এ final dump restore, reconciliation, MNR production redirect/config, static deployment switch, read-only health check ও admin smoke test চালান; logs/alert dashboards on করুন; rollback বিন্দু ও point-of-no-return রেকর্ড করুন।

**Test (single gate):** Production smoke script pass করবে: public catalogue read, একটি audio URL-এ Range request `206`, MNR login-এ expected cookie flags, একটি admin write + audit row, তারপর সেই fixture delete, logout-এর পর পুরনো cookie `401`—সব একই script-এ।

#### Step 18 — Post-cutover monitoring, backup প্রমাণ ও Supabase decommission

**কাজ:** Rollback/retention window পর্যন্ত পুরনো Supabase project ও final backup সংরক্ষণ করুন; auth/API/DB/egress alarms ও daily reconciliation চালান; retention শেষ হলে final archive, MNR secret/DB password rotate, Edge Function/Storage object delete, Supabase project pause/delete ও পুরনো config/secret/repo artifact cleanup করুন; `supabase/.temp/` untrack করুন। `[VERIFIED]` বর্তমানে tracked project metadata ও stale scripts/config repo-তে আছে। (`supabase/.temp/linked-project.json:1`, `supabase/.temp/cli-latest:1`, `run_migration.sh:23-50`, `apphosting.yaml:1-6`)

**Test (single gate):** Retention শেষে পুরনো Supabase project URL-এ পুরনো anon key দিয়ে একটি REST request পাঠান; `401/404`-জাতীয় disabled response আসবে (কোনো data/session access হবে না) এবং Neon Function log-এ পুরনো origin থেকে কোনো request নেই।

---

## 9. External Verification Questions (User/Team-কে জিজ্ঞেস করতে হবে)

> এই প্রশ্নগুলোর উত্তর repo/dashboard/API ছাড়া যাচাই করা সম্ভব নয়; তাই এগুলো এখন `[ASSUMPTION]`। উত্তর পেলে সংশ্লিষ্ট finding/plan `[VERIFIED]`-এ upgrade করে report revise করতে হবে। **গোপনীয়তা:** উত্তর দেওয়ার সময় কোনো password, client secret, service role key, database URL, access/refresh token বা linked-project metadata value এই chat-এ পাঠাবেন না; শুধু হ্যাঁ/না, নাম, state, policy-র বিবরণ বা redacted/sanitized schema দিন।

### A. Supabase Dashboard / Database / Auth (Q1–Q13)

1. **Q1 — Full schema:** Production `public` schema-র সম্পূর্ণ table, column, type, default, identity/sequence, PK/FK, unique/check constraint, index, view/materialized view, trigger ও function-এর তালিকা/dump দেওয়া যাবে? কোনো object repo-র migration-এর বাইরে আছে?
2. **Q2 — RLS ও GRANT:** কোন কোন table-এ RLS enabled/forced? সব policy-র exact definition (role, command, using, with check) কী? `anon`, `authenticated`, `service_role` ও custom role-এর grants/default privileges কী? কোনো view `security_invoker` ছাড়া বা `SECURITY DEFINER` function আছে কি? `search_path` safe কি?
3. **Q3 — Auth settings:** Supabase Dashboard-এ public signup, anonymous sign-in, email/password, magic link, Google ও অন্যান্য provider চালু আছে কি? Email confirmation/OTP/rate limit কী? `auth.users`-এ বর্তমানে কতজন user/identity আছে, তাদের মধ্যে কতজন admin/non-admin এবং কোনো অননুমোদিত identity আছে কি?
4. **Q4 — Admin/session config:** কে কে admin, তাদের MNR identity/sub-এর সঙ্গে mapping কী? বর্তমান Supabase JWT expiry, refresh token rotation/reuse interval, time-box, sign-out scope, MFA ও session revoke capability কী? কোনো admin একাধিক identity/email ব্যবহার করে কি?
5. **Q5 — Edge Function:** Deployed `mnr-auth`-এর version কি repo-র `supabase/functions/mnr-auth/index.ts`-এর সমান? Edge Function-এ `verify_jwt` setting কী? কোন secret/env key নামগুলো set আছে (value নয়)? Logs কতদিন রাখা হয়, কারা দেখতে পারে, এবং পুরনো log-এ MNR email/role/id/raw token বা error body আছে কি?
6. **Q6 — Storage ও অন্যান্য service:** Storage bucket কতগুলো, public/private ও object count/size কত? DB-র কোনো media URL কি `*.supabase.co/storage`-এ point করে? Realtime, GraphQL, pg_cron, webhooks, queued jobs, Vector বা অন্য কোনো Supabase service ব্যবহৃত হচ্ছে কি?
7. **Q7 — Legacy data:** `admins`, `users`, `user_playlists`, `listening_history` বা legacy-সম্পর্কিত table/bucket আছে কি? `admins.password`/`users.pass`-এ plaintext password data এখনো আছে কি? Legacy app কোথাও deploy/accessible কি? ওই password গুলো অন্য কোথাও ব্যবহৃত হয়েছে কি?
8. **Q8 — Supabase-specific dependency:** `public` schema-র কোনো FK/view/function/trigger/policy কি `auth.users`, `auth.uid()`, `auth.jwt()`, `storage.*`, `anon`, `authenticated` বা Supabase extension-এর ওপর নির্ভর করে? Non-public custom schema/extension আছে কি (যেমন `pgcrypto`, `citext`, `uuid-ossp`)?
9. **Q9 — Deployment/project:** কোন region/plan/compute tier-এ আছি, বর্তমান DB size ও row count আনুমানিক কত, backup/PITR কতদিন আছে? একই Supabase project অন্য কোনো app/environment ব্যবহার করে কি?
10. **Q10 — RPC/functions:** `public`-এ কোনো RPC/function/view আছে যা anonymous/user call করতে পারে বা RLS bypass করে? সেগুলোর owner, `SECURITY DEFINER` status, grant ও business purpose কী?
11. **Q11 — Scheduled/webhook jobs:** pg_cron, webhooks, Edge Function cron বা external integration আছে কি? Neon-এ migrate করার সময় সেগুলোর schedule/queue পুনর্নির্মাণ করতে হবে কি?
12. **Q12 — Active user cloud data:** active app-এ favourites/playlists/history/progress local IndexedDB/localStorage-এ থাকে, কিন্তু পুরনো DB-তে কোনো user-owned rows (cloud sync) আছে কি? সেগুলো ভবিষ্যতে দরকার কি, নাকি discard করা যাবে?
13. **Q13 — Retention/legal:** Supabase auth user/PII data, logs, backups ও Storage object-এর retention/delete/legal hold requirement কী? কে deletion অনুমোদন করবে?

### B. MNR ID / Identity Provider (Q14–Q25)

14. **Q14 — Endpoints/metadata:** MNR-এর authoritative authorize, token, refresh, revoke/logout, JWKS, userinfo ও introspection endpoint কী কী? কোনো OpenID/OAuth discovery document আছে কি? `/api/oauth/token`-এর exact request format (form-urlencoded না JSON, client auth method) কী?
15. **Q15 — Authorization request:** `response_type=code` কি বাধ্যতামূলক? PKCE `S256` কি বাধ্যতামূলক/সমর্থিত? `redirect_uri` কি exact match করে? Production-এ localhost redirect URI নিবন্ধিত আছে কি? একাধিক redirect URI (cutover-এর old+new) রাখা যাবে কি?
16. **Q16 — Client credentials:** Client secret rotation কীভাবে হয়, একাধিক active secret একই সময়ে চালানোর support আছে কি? Staging/test client আছে কি? Secret কে রাখে/rotate করে?
17. **Q17 — Token response:** সফল token response-এর exact field schema ও content-type কী? Access/refresh/id token কোনটি থাকে, opaque না JWT, lifetime কত? JWT হলে alg/iss/aud/kid/JWKS URI কী এবং signature/claims validation-এর নিয়ম কী?
18. **Q18 — Identity/role claims:** `sub` কি স্থায়ী ও email change-এ অপরিবর্তিত থাকে? `iss`/`aud` exact value কী? `email_verified` আছে কি? `role` field-এর authoritative মান, case, একাধিক role (array/string) ও `expired_at`-এর exact অর্থ কী?
19. **Q19 — Freshness/revocation:** MNR-এ admin role/eligibility বদলালে বা revoke করলে app কীভাবে ও কত দ্রুত জানবে? Token introspection, back-channel logout, webhook বা event আছে কি? MNR-এর নিজের session/refresh token revocation কীভাবে হয়?
20. **Q20 — Custom JWT for Neon:** MNR কি Neon Data API-র জন্য প্রযোজ্য `sub`, `role`, `aud`/expiry claim-সহ custom JWT ও JWKS দিতে পারবে? পারলে `role` মান কী হবে এবং revocation latency কত? না পারলে browser Data API ব্যবহার হবে না—এটা কি নিশ্চিত?
21. **Q21 — Logout/errors:** MNR logout endpoint ও callback error shape (`error`, `error_description`, `error_uri`) কী? কোন scope অনুরোধ করলে profile/role পাওয়া যায়? Consent screen-এ user experience কী?
22. **Q22 — Admin/account security:** MNR-এ admin-দের জন্য MFA, password policy, recovery, session management, suspicious-login alert আছে কি? Admin account compromise হলে emergency disable procedure কী?
23. **Q23 — Network/rate limit:** Neon Function region (Singapore/US/EU) থেকে `id.mnr.bd` reachable কি? MNR কি cloud/egress IP allowlist বা WAF চ্যালেঞ্জ দেয়? Token/userinfo endpoint-এ rate limit ও timeout কত? TLS/certificate chain standard কি?
24. **Q24 — Data/PII:** MNR token response/profile-এ ঠিক কোন PII ফেরত আসে, সেটা app-এ কতদিন রাখা অনুমোদিত? Log-এ MNR email/id রাখা নিষিদ্ধ কি?
25. **Q25 — Coordination:** MNR production redirect URI/callback cutover ও rollback-এর জন্য কে change করবে, কত lead time লাগবে, এবং staging-এ একই client config পরীক্ষা করা যাবে কি?

### C. Deployment / Hosting / Media (Q26–Q33)

26. **Q26 — Document root:** Production-এ Apache/web server-এর actual document root কী—repo root, `public/`, নাকি `dist/`? কোন `.htaccess` প্রকৃতপক্ষে load হয়? সামনে Cloudflare/অন্য CDN/reverse proxy আছে কি? `/api/*`-কে Apache/CDN থেকে Neon Function-এ proxy করা সম্ভব কি?
27. **Q27 — Reachability:** `homeuser/studio`, `.git`, `supabase/`, `doc_*.env.local` বা পুরনো build path বর্তমানে web থেকে reachable কি? কে deployment directory ও server config-এ access রাখে?
28. **Q28 — Built env/config:** Production build-এ কোন `VITE_*` key/value build-time-এ inject হয়েছে (value নয়, শুধু key ও কোন origin ব্যবহৃত)? `VITE_API_URL` কীসের জন্য ব্যবহৃত হয়? MNR redirect domain `astory.mnr.bd` নাকি অন্য host? `stream.mnr.world` বর্তমানে ব্যবহৃত হয় কি?
29. **Q29 — Release/rollback:** Static deploy process কী, previous artifact কতক্ষণ রাখা যায়, rollback-এর জন্য কে authorize করবে, CDN cache purge/how long? Service worker update/cache purge কীভাবে handle হয়?
30. **Q30 — Cookie/API topology:** Same-origin reverse proxy সম্ভব না হলে direct Neon Function origin ব্যবহার করলে cross-site cookie (`SameSite=None; Secure`) accepted হবে কি? CORS credentials policy ও `Set-Cookie` header-এ বর্তমান hosting/CDN কোনো restriction দেয় কি?
31. **Q31 — Media hosting:** বাস্তবে কোন কোন host-এ audio/cover আছে (যেমন: `stream.mnr.world`, archive.org, GitHub/jsDelivr, Supabase Storage, অন্যান্য)? কোনটির CDN/Range support আছে, কে ownership/rights ধরে, monthly egress কত? কোনো host বন্ধের পরিকল্পনা আছে কি?
32. **Q32 — Drive backup:** Google Drive backup feature launch-এ অপরিহার্য কি? Google Cloud/OAuth client-এর owner কে, authorized redirect origins কী, scope verification/privacy policy আছে কি, এবং `drive.appdata` ছাড়া বেশি scope দরকার কি?
33. **Q33 — Traffic/maintenance:** Monthly active users, concurrent listeners, peak audio egress, DB QPS/storage আনুমানিক কত? Cutover-এর জন্য কত downtime/maintenance window অনুমোদিত, কোন সময় zone কম traffic?

### D. Product / Operations / Security (Q34–Q40)

34. **Q34 — Admin model:** কে কে admin হবেন (নাম/role, credential নয়), কে admin grant/revoke করতে পারবে, কোন granular role দরকার (যেমন `super_admin`, `editor`, `moderator`), এবং admin offboarding procedure কী?
35. **Q35 — RPO/RTO/retention:** কতক্ষণের downtime, কতটুকু data loss (RPO) ও কত দ্রুত recovery (RTO) গ্রহণযোগ্য? Rollback window কতদিন? Backup retention কতদিন ও কোথায় (data residency: Bangladesh/US/EU/Singapore)?
36. **Q36 — Neon plan/budget:** Production-এর জন্য Launch নাকি Scale, monthly budget কত, region পছন্দ (Bangladesh/user latency-এর জন্য Singapore যুক্তিসঙ্গত?) এবং egress/compute alert কাকে যাবে?
37. **Q37 — Audit/compliance:** কে audit log দেখবে, কতদিন রাখতে হবে, export/legal hold দরকার কি? PII minimize, GDPR/local law বা internal security policy আছে কি?
38. **Q38 — Feature scope:** Favourites/playlists/history/progress ভবিষ্যতে cloud sync হবে কি (তাহলে user table/ownership design দরকার), নাকি local-only থাকবে? Google Drive backup, legacy `homeuser/studio`, `docs/blueprint.md`-এর PodLink—এগুলোর কোনটা retire করা যাবে?
39. **Q39 — Legacy users:** শুধু পুরনো `homeuser/studio`/Supabase password দিয়েই login করা user আছে কি? তাদের password migrate না করে MNR ID-তে move করার communication/recovery plan কী? পুরনো plaintext password/table delete করার অনুমতি আছে কি?
40. **Q40 — Ownership/approval:** Cutover, DNS, Supabase project delete, MNR client config change ও production data migration-এর final approver কে? Go/No-Go meeting-এ কে কে থাকবে, এবং rollback decision কে নেবে?

---

## 10. References (accessed 2026-12-26)

### Repository evidence (high-level anchors)

- Root app/config: `package.json:5-13,38,49-69`, `vite.config.ts:92-222`, `public/.htaccess:14-56`, `.htaccess:56-62`, `.gitignore:56-59`, `.env.example:1-23`, `index.html:24`, `supabase/config.toml:1-5`.
- Auth/admin: `src/lib/mnr-auth.ts:14-22,95-128,158-226`, `src/lib/supabase.ts:1-30`, `src/pages/Login.tsx:28-53,86-140`, `src/components/auth/LoginDialog.tsx:29-51,69-94`, `src/pages/AuthCallback.tsx:20-47`, `src/pages/Profile.tsx:43,55-82,219-258,634-636`, `src/context/UserContext.tsx:13,68-135,151-153,256-320`, `src/admin/context/AdminAuthProvider.tsx:26-93`, `src/admin/App.tsx:15-42`, `src/admin/pages/admin/dashboard/DashboardLayout.tsx:47-136`, `supabase/functions/mnr-auth/index.ts:1-285`.
- Data/admin/local: `src/lib/api-client.ts:8,94-178,278-286,362-447,449-488`, `src/lib/data.ts:14-48,134-173`, `src/admin/lib/actions.ts:20-31,37-41,66-80,104-141,176-243,252-259,285-355,357-370,372-378,399-425,436-450,452-459,516-529`, `src/admin/lib/data.ts:107-127,203-280`, `src/admin/components/admin/audios/AudioForm.tsx:316-389`, `src/lib/media-sources.ts:31-48,63-66,87-105`, `src/lib/audio-prefetch.ts:21,37-48,54-75`, `src/lib/google-drive-backup.ts:10-27,168-183,301-365`, `src/lib/actions.ts:2-10`.
- RLS/legacy/deploy: `supabase/migrations/20260101000000_admin_write_policies.sql:15-96`, `homeuser/studio/src/context/AdminAuthContext.tsx:31-75`, `homeuser/studio/src/context/UserContext.tsx:132-163`, `homeuser/studio/src/lib/actions.ts:383-385`, `homeuser/studio/src/lib/supabase.ts:1-17`, `supabase/.temp/linked-project.json:1`, `supabase/.temp/cli-latest:1`, `run_migration.sh:23-50`, `apphosting.yaml:1-6`, `docs/blueprint.md:1-17`.

### Neon documentation (accessed 2026-12-26)

- [Migrate from Supabase](https://neon.com/docs/import/migrate-from-supabase)
- [Neon Auth overview](https://neon.com/docs/auth/overview)
- [Neon Auth OAuth setup](https://neon.com/docs/auth/guides/setup-oauth)
- [Data API overview](https://neon.com/docs/data-api/overview)
- [Data API access control](https://neon.com/docs/data-api/access-control)
- [Data API custom authentication providers](https://neon.com/docs/data-api/custom-authentication-providers)
- [Data API manage](https://neon.com/docs/data-api/manage)
- [Neon Functions overview](https://neon.com/docs/compute/functions/overview)
- [Neon Functions authentication](https://neon.com/docs/compute/functions/authentication)
- [Neon Functions environment variables](https://neon.com/docs/compute/functions/environment-variables)
- [Neon Functions deploy](https://neon.com/docs/compute/functions/deploy)
- [Neon Functions runtime limits](https://neon.com/docs/compute/functions/reference/runtime-limits)
- [Neon Object Storage overview](https://neon.com/docs/storage/overview)
- [Neon Object Storage buckets](https://neon.com/docs/storage/buckets)
- [Neon Object Storage objects](https://neon.com/docs/storage/objects)
- [Neon Object Storage authentication](https://neon.com/docs/storage/authentication)
- [Neon Object Storage S3 compatibility](https://neon.com/docs/storage/s3-compatibility)
- [Neon plans](https://neon.com/docs/introduction/plans)
- [Neon pricing](https://neon.com/pricing)

---

## 11. পরবর্তী ধাপ / Approval

এই report শুধু বিশ্লেষণ; কোনো repository/code/config/database change করা হয়নি। অনুমোদনের পর সুপারিশকৃত ক্রম:

1. Section 9-এর Q1–Q40-এর উত্তর সংগ্রহ করে report-এর `[ASSUMPTION]` গুলো যাচাই/আপডেট করা।
2. Section 8-এর Phase 0 (Step 1–3) নিরাপত্তা containment ও external contract নিশ্চিত করা।
3. Phase 1-এ Neon staging branch-এ data migration rehearsal ও least-privilege roles/RLS প্রমাণ করা।
4. Phase 2–3-এ auth bridge, admin API, public read/frontend/media/deployment hardening সম্পন্ন করা।
5. Phase 4-এ staging rollback rehearsal-এর পর অনুমোদিত maintenance window-এ production cutover, তারপর retention শেষে Supabase decommission।

**Note:** এই report-এ কোনো env value, token, secret, password, linked-project metadata value বা public MNR client ID-এর value উল্লেখ/প্রিন্ট করা হয়নি।

