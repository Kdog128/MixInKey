-- Cache-builder round audit for the live tracks_cache (read-only).
-- Run in the Supabase SQL editor after a round. Queries that use the quality
-- columns (confidence, canonical_id, isrc) need migration
-- 20261210030000_tracks_cache_quality.sql; the first three work without it.

-- 1. Total rows, rows with BPM + key, and rows still missing them.
select count(*) as total,
       count(*) filter (where bpm is not null and coalesce(musical_key, camelot_label) is not null) as with_bpm_key,
       count(*) filter (where bpm is null or coalesce(musical_key, camelot_label) is null) as missing_bpm_key
from tracks_cache;

-- 2. BPM histogram (5-BPM bins).
select case when bpm < 100 then '<100' when bpm >= 150 then '150+'
            else (bpm / 5 * 5)::text || '–' || (bpm / 5 * 5 + 4)::text end as bpm_bin,
       count(*)
from tracks_cache
where bpm is not null
group by 1
order by min(bpm);

-- 3. Camelot key spread.
select camelot_label, count(*)
from tracks_cache
where camelot_label is not null
group by 1
order by nullif(regexp_replace(camelot_label, '\D', '', 'g'), '')::int, camelot_label;

-- 4. Rows by genre tag (top 25).
select genre, count(*)
from tracks_cache, unnest(coalesce(genres, '{}')) as genre
group by 1
order by 2 desc
limit 25;

-- 5. % high confidence among rows with BPM + key (needs the quality migration).
select round(100.0 * count(*) filter (where confidence = 'high') / nullif(count(*), 0), 1) as pct_high,
       count(*) filter (where confidence = 'high') as high,
       count(*) filter (where confidence = 'low') as low,
       count(*) filter (where confidence is null) as unchecked
from tracks_cache
where bpm is not null and coalesce(musical_key, camelot_label) is not null and canonical_id is null;

-- 6. Duplicates left: same ISRC, or same normalized title + lead artist, not yet merged.
with live as (
  select spotify_id, isrc,
         lower(regexp_replace(regexp_replace(title, '\s*[-(\[].*(mix|edit|remaster|version|feat\.?|ft\.).*$', '', 'i'), '[^[:alnum:] ]', '', 'g')) as t,
         lower(trim(split_part(artist, ',', 1))) as a
  from tracks_cache
  where canonical_id is null and title is not null
)
select 'isrc' as matched_on, isrc as key, count(*), array_agg(spotify_id) as ids
from live where isrc is not null group by isrc having count(*) > 1
union all
select 'title+artist', t || ' :: ' || a, count(*), array_agg(spotify_id)
from live group by t, a having count(*) > 1
order by 3 desc;

-- 7. Merged duplicates and where they point.
select d.spotify_id, d.title, d.artist, d.canonical_id, k.title as kept_title
from tracks_cache d join tracks_cache k on k.spotify_id = d.canonical_id
order by d.title;

-- Rejected candidates by reason are not stored in the database; see the
-- round summary in qa/CACHE_ROUNDS.md (from the builder's state file).
