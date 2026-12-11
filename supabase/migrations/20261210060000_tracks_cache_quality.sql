-- Cache builder (scripts/cache-builder, docs/CACHE_BUILDER.md): quality columns on tracks_cache.
-- Add-only and safe to re-run: new nullable columns and indexes; no existing column,
-- row, policy or grant changes. The app ignores these columns until it reads them;
-- the builder writes them once they exist (it checks) and keeps them in its state
-- file until then.

alter table public.tracks_cache
  add column if not exists isrc text,
  add column if not exists duration_ms integer,
  add column if not exists energy real,
  add column if not exists danceability real,
  add column if not exists instrumental boolean,
  add column if not exists label text,
  add column if not exists deezer_id text,
  add column if not exists confidence text,
  add column if not exists sources jsonb,
  add column if not exists canonical_id text,
  add column if not exists checked_at timestamptz;

-- 'high': at least two sources agree on BPM (±1) and Camelot key; 'low' otherwise.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'tracks_cache_confidence_check') then
    alter table public.tracks_cache
      add constraint tracks_cache_confidence_check check (confidence in ('high', 'low'));
  end if;
end $$;

comment on column public.tracks_cache.isrc is 'Cache builder: ISRC, for duplicate detection across sources.';
comment on column public.tracks_cache.confidence is 'Cache builder: high when 2+ sources agree on BPM (±1) and Camelot key, else low.';
comment on column public.tracks_cache.sources is 'Cache builder: each source''s reading, {"reccobeats": {"bpm": 124, "camelot": "8A"}, "essentia": {...}, …}.';
comment on column public.tracks_cache.canonical_id is 'Cache builder: set on a duplicate row to the spotify_id it was merged into. Duplicates are never deleted.';
comment on column public.tracks_cache.checked_at is 'Cache builder: when BPM/key were last verified.';

create index if not exists tracks_cache_isrc_idx on public.tracks_cache (isrc) where isrc is not null;
create index if not exists tracks_cache_canonical_id_idx on public.tracks_cache (canonical_id) where canonical_id is not null;
create index if not exists tracks_cache_confidence_idx on public.tracks_cache (confidence);
