# Platform Details Redesign Plan
## YouTube-Channel-Style Layout for `/platforms/:name`

---

## 1. Header Cleanup & Counts

### Current State
- PlatformDetails.tsx has: "Back to Platforms" link, platform avatar/name, description, podcast count, "Play all" button, then podcast grid.

### Changes
- **Remove** the `<Link to="/artists?tab=platforms">Back to Platforms</Link>` completely.
- **Desktop header layout** (left to right):
  - Logo on the left (`PlatformAvatar`)
  - Platform name on the right (`h1.font-headline.text-3xl.font-bold`)
- **Below the name**: show `<X> podcasts • <Y> playlists` where:
  - X = `platform.podcast_count` (existing count from `platforms.php` list action)
  - Y = count of playlists that contain **at least 1 audio** from this platform (new query)
- **Keep** the existing `Play all` button working (plays first podcast, expands player)

---

## 2. Tabs (3 total) — Directly Below Header

### Tab Style
- Use exact same dark `Tabs` / `TabsList` / `TabsTrigger` as `ArtistDetails.tsx` and `Artists.tsx`
- No green border/fill — pure dark theme
- Tabs: `Home`, `Audio`, `Playlist`
- Active tab sync with URL query param: `?tab=home|audio|playlist` (consistent with repo convention of `?tab=platforms` on Artists page)

### Implementation
- Wrap tab content in `<Tabs defaultValue="home" className="w-full">`
- `TabsList` with `TabsTrigger` for each tab
- `TabsContent` for each tab's panel

---

## 3. `Home` Tab

### Sections (top to bottom)

#### A. Recently Added — Horizontal Scroll Row
- **Style**: Match Home page horizontal audio scrolling style
- **Content**: This platform's latest audios (ordered by `created_at DESC`)
- **Layout**: Single row with `overflow-x-auto`, cards `flex-shrink-0` with `mr-4` gap
- **Count**: First 8-12 audios shown

#### B. Categories — Horizontal Scroll Row
- **Content**: Categories that contain **at least 1 audio** from this platform
- **Style**: Use existing `CatalogueCard` component from `/categories` (avatar, name, muted podcast count)
- **Layout**: Horizontal scroll row, same as Recently Added
- **Edge case**: If none, show "No categories" message

#### C. Playlist Sections — Expanded Rows with Horizontal Audio Scrolling
- **Structure**: Serially expanded playlist rows (like Artist sections on Home page)
- **Each row**: Playlist name + horizontal scroll of that playlist's audios
- **Initial load**: **5 playlists**
- **Load more**: On scroll intersection, load **5 more** playlists (infinite scroll / observer)
- **Empty state**: If no playlists, show "No playlists found"

---

## 4. `Audio` Tab

### Layout
- Keep existing audio grid layout for this platform
- **18 audios per page** (change from current 12 or whatever is default)
- **Classic numbered pagination**: `1, 2, 3, 4...` (show page numbers, not just "Load More")
- **Pagination controls**: Previous/Next buttons + page numbers, matching ArtistDetails pattern

### API
- New endpoint: `GET /api/platforms/:platformName/podcasts?page=1&limit=18&sort=newest`
- Or use existing `platforms.php?action=get` then filter locally

---

## 5. `Playlist` Tab

### Sub-tabs (2 total, same dark Tabs style)

#### A. Exclusive / Full
- **Scope**: Playlists where **every** audio belongs to this platform **and** playlist is non-empty
- **SQL logic**: 
  ```sql
  SELECT pl.*, COUNT(api.podcast_id) AS audio_count
  FROM playlists pl
  JOIN admin_playlist_items api ON api.playlist_id = pl.id
  JOIN podcasts p ON p.id = api.podcast_id
  WHERE pf.name = ${platformName}  -- filter by platform via podcast_platforms
  GROUP BY pl.id
  HAVING COUNT(api.podcast_id) = SUM(CASE WHEN p.platforms @> ${platformName}::text[] THEN 1 ELSE 0 END)
  AND COUNT(api.podcast_id) > 0
  ```

#### B. Includes / Any
- **Scope**: Playlists that have **at least 1** audio from this platform (playlist can have other audios too)
- **SQL logic**:
  ```sql
  SELECT DISTINCT pl.*
  FROM playlists pl
  JOIN admin_playlist_items api ON api.playlist_id = pl.id
  JOIN podcasts p ON p.id = api.podcast_id
  JOIN podcast_platforms pp ON pp.podcast_id = p.id
  JOIN platforms pf ON pf.uuid = pp.platform_id
  WHERE pf.name = ${platformName}
  ```

### Pagination
- Load at most **18 playlists at a time**
- "Load More" button or infinite scroll

---

## 6. Backend API & SQL Design

### New/Modified Endpoints

| Endpoint | Params | Description |
|---|---|---|
| `GET /api/platforms/:platformName` | — | Fetch platform detail (existing, keep) |
| `GET /api/platforms/:platformName/podcasts` | `page`, `limit`, `sort` | Audio tab grid with pagination |
| `GET /api/platforms/:platformName/categories` | — | Categories containing this platform's audios |
| `GET /api/platforms/:platformName/playlists` | `mode=exclusive|any`, `page`, `limit` | Playlist tab with sub-tabs |

### SQL Logic — Playlist Scopes

**Exclusive / Full** (every audio in playlist belongs to this platform):
```sql
SELECT pl.id, pl.name, pl.cover_art, pl.created_at,
       COUNT(api.id) AS audio_count,
       bool_and(pf.uuid = pp.platform_id) AS is_exclusive
FROM playlists pl
JOIN admin_playlist_items api ON api.playlist_id = pl.id
JOIN podcasts p ON p.id = api.podcast_id
JOIN podcast_platforms pp ON pp.podcast_id = p.id
JOIN platforms pf ON pf.uuid = pp.platform_id
WHERE pf.name ILIKE ${platformName}
GROUP BY pl.id
HAVING COUNT(api.id) > 0
  AND COUNT(api.id) = COUNT(DISTINCT CASE WHEN pf.name ILIKE ${platformName} THEN api.podcast_id END)
ORDER BY pl.created_at DESC;
```

**Includes / Any** (at least 1 audio from this platform):
```sql
SELECT DISTINCT pl.id, pl.name, pl.cover_art, pl.created_at
FROM playlists pl
JOIN admin_playlist_items api ON api.playlist_id = pl.id
JOIN podcasts p ON p.id = api.podcast_id
JOIN podcast_platforms pp ON pp.podcast_id = p.id
JOIN platforms pf ON pf.uuid = pp.platform_id
WHERE pf.name ILIKE ${platformName}
ORDER BY pl.created_at DESC;
```

### Index Recommendations (Neon PostgreSQL)

```sql
-- Index on playlist items for fast lookups
CREATE INDEX IF NOT EXISTS idx_admin_playlist_items_playlist_id 
ON admin_playlist_items (playlist_id);

-- Index on podcast-platforms junction
CREATE INDEX IF NOT EXISTS idx_podcast_platforms_platform_id 
ON podcast_platforms (platform_id);

-- Index on podcasts created_at for sorting
CREATE INDEX IF NOT EXISTS idx_podcasts_created_at 
ON podcasts (created_at DESC);

-- Optional: partial index for platform-filtered queries
CREATE INDEX IF NOT EXISTS idx_podcast_platforms_platform_active 
ON podcast_platforms (platform_id)
WHERE created_at <= now();
```

---

## 7. Frontend Component Breakdown

### Reuse Existing Components
- `CatalogueCard.tsx` — for category horizontal row
- `PodcastCard.tsx` — for audio grid rows
- `PlaylistCard.tsx` — for playlist rows (adapt from ArtistDetails)
- `Tabs`/`TabsList`/`TabsTrigger`/`TabsContent` — from `@/components/ui/tabs`
- `PodcastGridSkeleton` — for loading states
- `CatalogueErrorState` — for error states

### New Components to Create
- `PlatformHeader.tsx` — logo + name + counts, remove "Back" link
- `HomeTab.tsx` — recently added + categories + playlist sections
- `AudioTab.tsx` — 18 audios per page with numbered pagination
- `PlaylistTab.tsx` — exclusive/any sub-tabs with 18 playlists per page
- `PlatformDetailsPage.tsx` — main container wiring all together

### Skeleton Loading States
- **Home Tab**: `PodcastGridSkeleton count={8}` for recently added, `CatalogueGridSkeleton count={6}` for categories, skeleton rows for playlists
- **Audio Tab**: `PodcastGridSkeleton count={18}`
- **Playlist Tab**: skeleton rows for 18 playlists

### Edge Cases
- **Empty Home tab**: No recently added → show message; No categories → "No categories"; No playlists → "No playlists found"
- **Audio tab, page 1 only**: Show disabled pagination if only 1 page
- **Playlist tab, exclusive mode, no matching playlists**: Show "No exclusive playlists found"
- **URL state**: `?tab=home` persists; active tab highlighted; on refresh, re-fetch for that tab

---

## 8. Phased Implementation Order

### Phase A: SQL Indexes + Backend API + Tests **(safe, no UI)**
- Add recommended indexes in `functions/api/sql.ts`
- Create new API endpoints in `functions/api/public.ts`:
  - `platforms/:name/podcasts` (pagination)
  - `platforms/:name/categories` (filtered list)
  - `platforms/:name/playlists?mode=exclusive|any` (sub-tabs)
- Update `_platformsPodcasts` in `api-client.ts` if needed
- Add unit tests for new SQL queries
- **Verification**: `npm run build`, `npm run test:functions` still pass

### Phase B: Header + Tabs + Audio Tab Pagination
- Remove "Back to Platforms" link from `PlatformDetails.tsx`
- Add desktop header: logo left, name right, counts below
- Add 3 tabs: Home, Audio, Playlist (dark style, no green)
- Implement Audio tab: 18 audios per page, numbered pagination
- **Verification**: Build + tests pass; tabs switch correctly; audio grid works with pagination

### Phase C: Home Tab — Carousels + Infinite Playlists
- Implement Recently Added horizontal scroll
- Implement Categories horizontal scroll using `CatalogueCard`
- Implement Playlist Sections with initial 5 + infinite scroll (load 5 more)
- **Verification**: Home tab renders all 3 sections; scroll works; load more fetches next 5

### Phase D: Playlist Tab + Sub-tabs
- Implement 2 sub-tabs: Exclusive/Full and Includes/Any
- Add pagination loading 18 playlists at a time
- **Verification**: Both sub-tabs show correct playlists; pagination works; "Load More" fetches next 18

### Phase Polish
- Add hover effects matching existing catalogue style
- Refine skeleton animations
- Ensure mobile responsive behavior
- Final build + test pass

---