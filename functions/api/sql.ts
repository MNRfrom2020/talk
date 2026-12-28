/**
 * Shared SELECT fragment for a podcast row (`p`). Relations are aggregated in
 * SQL so both public and admin API handlers get consistent artist/category
 * labels without extra queries.
 */
function podcastSelectColumns(publicOnly: boolean): string {
  const artistFilter = publicOnly ? "AND a.created_at <= now()" : ""
  const categoryFilter = publicOnly ? "AND c.created_at <= now()" : ""
  const platformFilter = publicOnly ? "AND pf.created_at <= now()" : ""
  return `
    p.id::text AS id,
    p.title,
    p.cover_art,
    p.audio_url,
    p.audio_sources,
    p.cover_art_sources,
    p.duration,
    p.created_at,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', a.uuid::text, 'name', a.name)
        ORDER BY a.name ASC, a.uuid ASC
      )
      FROM podcast_artists pa
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.podcast_id = p.id
        ${artistFilter}
    ), '[]'::jsonb) AS artists,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', c.uuid::text, 'name', c.name)
        ORDER BY c.name ASC, c.uuid ASC
      )
      FROM podcast_categories pc
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.podcast_id = p.id
        ${categoryFilter}
    ), '[]'::jsonb) AS categories,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', pf.uuid::text, 'name', pf.name)
        ORDER BY pf.name ASC, pf.uuid ASC
      )
      FROM podcast_platforms pp
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.podcast_id = p.id
        ${platformFilter}
    ), '[]'::jsonb) AS platforms
  `
}

export const PODCAST_SELECT_COLUMNS = podcastSelectColumns(false)
export const PUBLIC_PODCAST_SELECT_COLUMNS = podcastSelectColumns(true)

export const UUID_ARRAY_PLACEHOLDER = "uuid[]"
