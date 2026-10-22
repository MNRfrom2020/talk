-- ═══════════════════════════════════════════════════════════════════
--  Admin write access for the Supabase-authenticated admin
-- ═══════════════════════════════════════════════════════════════════
--  WHY THIS FILE
--  The previous attempt only ran GRANT. That is not enough on its own:
--  with RLS enabled, Postgres still evaluates every row through a POLICY,
--  and a table with no matching policy is denied by default. Writes then
--  failed *silently* — PostgREST returned no error and zero rows, and the
--  admin UI showed a green "Saved" toast while nothing had changed.
--
--  Both halves are therefore required, and order does not matter:
--    (1) GRANT  — table-level permission for the role
--    (2) POLICY — the RLS rule that actually allows the rows
--
--  Only the admin ever holds the `authenticated` role, because the
--  `mnr-auth` Edge Function mints a Supabase session solely after
--  verifying an admin role with MNR ID on the server, and public signup
--  is disabled in the Supabase dashboard.
--
--  Run this in Supabase → SQL Editor. Safe to run more than once.

-- 1. Table-level write permission for the admin role.
grant insert, update, delete on
  public.podcasts,
  public.categories,
  public.artists,
  public.playlists,
  public.podcast_artists,
  public.podcast_categories,
  public.admin_playlist_items
to authenticated;

-- 2. The RLS policy that lets those rows through.
do $$
declare t text;
begin
  foreach t in array array['podcasts','categories','artists','playlists',
                           'podcast_artists','podcast_categories','admin_playlist_items']
  loop
    execute format('drop policy if exists admin_write on %I', t);
    execute format($fmt$
      create policy admin_write on %I
        for all to authenticated
        using (true) with check (true)
    $fmt$, t);
  end loop;
end $$;

-- 2. Belt and braces: a public read policy, in case the earlier one was
--    ever dropped. anon can browse the catalogue but cannot write.
do $$
declare t text;
begin
  foreach t in array array['podcasts','categories','artists','playlists',
                           'podcast_artists','podcast_categories','admin_playlist_items']
  loop
    execute format('drop policy if exists anon_read on %I', t);
    execute format('create policy anon_read on %I for select to anon using (true)', t);
  end loop;
end $$;

-- ═══════════════════════════════════════════════════════════════════
--  OPTIONAL: restrict writes to the one admin account.
--  Stronger than the policy above, because it survives any future role
--  grant. Find the admin's email first:
--    select id, email from auth.users;
--  Then paste it below (lower-cased) and run.
--
--  create or replace function public.is_admin()
--  returns boolean
--  language sql
--  stable
--  security definer
--  set search_path = public
--  as $$
--    select exists (
--      select 1 from auth.users
--      where id = auth.uid()
--        and lower(email) = lower('ADMIN_EMAIL_HERE')
--    );
--  $$;
--
--  do $$
--  declare t text;
--  begin
--    foreach t in array array['podcasts','categories','artists','playlists',
--                             'podcast_artists','podcast_categories','admin_playlist_items']
--    loop
--      execute format('drop policy if exists admin_write on %I', t);
--      execute format($fmt$
--        create policy admin_write on %I
--          for all to authenticated
--          using (public.is_admin()) with check (public.is_admin())
--      $fmt$, t);
--    end loop;
--  end $$;
-- ═══════════════════════════════════════════════════════════════════

-- VERIFY (run separately, expect 42501 for anon):
--   curl -X POST "$SUPABASE_URL/rest/v1/podcasts" \
--     -H "apikey: $ANON" -H "Authorization: Bearer $ANON" \
--     -H "Content-Type: application/json" -d '{}'
