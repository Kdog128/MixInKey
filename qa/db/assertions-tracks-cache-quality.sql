-- Assertions for the cache-builder quality columns
-- (20261210060000_tracks_cache_quality.sql). Run by qa/db/test-migrations.sh
-- after assertions.sql, with the same helpers (snapshot.sql). Uses its own rows.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

select qa.ok(
  'tracks_cache quality: all eleven columns exist and are nullable',
  count(*) = 11 and bool_and(is_nullable = 'YES'),
  string_agg(column_name, ', ')
)
  from information_schema.columns
 where table_schema = 'public' and table_name = 'tracks_cache'
   and column_name in ('isrc', 'duration_ms', 'energy', 'danceability', 'instrumental', 'label',
                       'deezer_id', 'confidence', 'sources', 'canonical_id', 'checked_at');

select qa.ok(
  'tracks_cache quality: isrc, canonical_id and confidence are indexed',
  (select count(*) from pg_indexes where schemaname = 'public' and tablename = 'tracks_cache'
     and indexname in ('tracks_cache_isrc_idx', 'tracks_cache_canonical_id_idx', 'tracks_cache_confidence_idx')) = 3
);

-- Rows written before the migration keep working; new rows carry the columns.
insert into public.tracks_cache (spotify_id, artist, title, bpm, camelot_label)
values ('qa-quality-old', 'John Summit, Absolutely', 'DON''T BELIEVE IT', 128, '4B');
insert into public.tracks_cache (spotify_id, artist, title, bpm, camelot_label, isrc, confidence, sources, checked_at)
values ('qa-quality-new', 'John Summit, HAYLA', 'Where You Are', 126, '8A', 'USUG12301338', 'high',
        '{"reccobeats": {"bpm": 126, "camelot": "8A"}, "essentia": {"bpm": 125.9, "camelot": "8A"}}', now());

select qa.ok('tracks_cache quality: an existing-style row has null quality columns',
  confidence is null and canonical_id is null and sources is null)
  from public.tracks_cache where spotify_id = 'qa-quality-old';

select qa.ok('tracks_cache quality: sources round-trips as jsonb',
  sources -> 'essentia' ->> 'camelot' = '8A')
  from public.tracks_cache where spotify_id = 'qa-quality-new';

do $$
begin
  update public.tracks_cache set confidence = 'medium' where spotify_id = 'qa-quality-new';
  perform qa.ok('tracks_cache quality: confidence only takes high or low', false, 'update succeeded');
exception when check_violation then
  perform qa.ok('tracks_cache quality: confidence only takes high or low', true);
end $$;

-- A merged duplicate points at its kept row and stays in the table.
update public.tracks_cache set canonical_id = 'qa-quality-new' where spotify_id = 'qa-quality-old';
select qa.ok('tracks_cache quality: a merged duplicate is kept, pointing at the canonical row',
  count(*) = 2 and count(*) filter (where canonical_id = 'qa-quality-new') = 1)
  from public.tracks_cache where spotify_id in ('qa-quality-old', 'qa-quality-new');

delete from public.tracks_cache where spotify_id in ('qa-quality-old', 'qa-quality-new');
