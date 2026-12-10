-- Dig: reorder a gig's pool or bench in one statement (Kdog128/MixInKey#91).
--
-- Adds:
--   * public.dig_renumber(p_table, p_client_id, p_rows)
--       sets `position` (and on the bench `rank_score` / `rank_reason`) of the
--       listed rows of one visitor in a single UPDATE. Only those columns
--       change, so a lock or reading saved meanwhile stays; a row deleted
--       meanwhile stays deleted (an UPDATE never inserts); and two overlapping
--       reorders end as one of them, never a mix with duplicate positions
--       (the second statement waits on the first's row locks).
--       p_rows: [{ "id": uuid, "position": int, "rank_score"?: real,
--       "rank_reason"?: text }]. Returns the number of rows updated.
-- Add-only. Service role only, like claim_research_run; RLS unchanged.
--
-- Why a function: PostgREST can't send per-row values in one UPDATE, and an
-- upsert with only these columns fails Postgres's NOT NULL check on the
-- proposed row (it runs before ON CONFLICT), so it can't reorder at all.
-- Until this is applied, lib/dig/bench.ts falls back to one UPDATE per row.

create or replace function public.dig_renumber(p_table text, p_client_id text, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  updated integer;
begin
  if p_table = 'gig_pool_tracks' then
    update public.gig_pool_tracks t
       set position = (r.value ->> 'position')::integer
      from jsonb_array_elements(p_rows) r
     where t.id = (r.value ->> 'id')::uuid
       and t.client_id = p_client_id;
  elsif p_table = 'gig_bench_tracks' then
    update public.gig_bench_tracks t
       set position = (r.value ->> 'position')::integer,
           rank_score = case when r.value ? 'rank_score' then (r.value ->> 'rank_score')::real else t.rank_score end,
           rank_reason = case when r.value ? 'rank_reason' then r.value ->> 'rank_reason' else t.rank_reason end
      from jsonb_array_elements(p_rows) r
     where t.id = (r.value ->> 'id')::uuid
       and t.client_id = p_client_id;
  else
    raise exception 'dig_renumber: unknown table %', p_table using errcode = '22023';
  end if;
  get diagnostics updated = row_count;
  return updated;
end
$$;

comment on function public.dig_renumber(text, text, jsonb) is
  'Dig: one visitor''s pool or bench positions (bench: plus rank_score/rank_reason) in a single UPDATE. Service role only.';

revoke all on function public.dig_renumber(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.dig_renumber(text, text, jsonb) to service_role;
