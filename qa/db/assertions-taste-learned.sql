-- Assertions for 20261209180000_taste_learned_merge.sql: patch_taste_learned
-- (in place of 20261209100000's update_taste_learned) changes only what it's given.
-- And 20261209160000: the retired drafts are gone. Run by
-- qa/db/test-migrations.sh after assertions.sql (helpers from snapshot.sql).
-- Uses its own visitor ids.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.taste_profiles (client_id, learned, updated_at) values (
  'a9a9a9a9-0000-4000-8000-000000000001',
  '{"artists": {"a": 2}, "styles": {"house": 1}, "notes": ["kept"], "listening": {"spotify": {"label": "Spotify"}, "lastfm": {"label": "Last.fm"}}}',
  '2026-12-01 00:00+00'
);

select public.patch_taste_learned('a9a9a9a9-0000-4000-8000-000000000001', '{"sets": {"set_count": 3}}');
select qa.ok('taste learned: replaces the given keys, keeps the rest, and moves updated_at (a reaction''s compare-and-swap sees it)',
  (select learned from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001')
    = '{"artists": {"a": 2}, "styles": {"house": 1}, "notes": ["kept"], "listening": {"spotify": {"label": "Spotify"}, "lastfm": {"label": "Last.fm"}}, "sets": {"set_count": 3}}'::jsonb
  and (select updated_at from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001') > '2026-12-01 00:00+00',
  (select learned::text from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001'));

select public.patch_taste_learned('a9a9a9a9-0000-4000-8000-000000000001', p_merge => '{"listening": {"lastfm": null, "apple": {"label": "Apple"}}}');
select qa.ok('taste learned: merge sets and removes entries of a map, keeping the others (a Spotify sync can''t erase Last.fm)',
  (select learned -> 'listening' from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001')
    = '{"spotify": {"label": "Spotify"}, "apple": {"label": "Apple"}}'::jsonb, '');

select public.patch_taste_learned('a9a9a9a9-0000-4000-8000-000000000002', '{"sets": null}');
select qa.ok('taste learned: creates the profile with its defaults when there''s none',
  (select learned from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000002')
    = '{"artists": {}, "styles": {}, "notes": [], "sets": null}'::jsonb, '');

do $$
begin
  perform public.patch_taste_learned('a9a9a9a9-0000-4000-8000-000000000001', p_merge => '{"listening": "spotify"}');
  perform qa.ok('taste learned: merge entries must be objects', false, 'accepted');
exception when others then
  perform qa.ok('taste learned: merge entries must be objects', sqlstate = '22023', sqlstate);
end $$;

select qa.ok('taste learned: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.patch_taste_learned(text, jsonb, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'public.patch_taste_learned(text, jsonb, jsonb)', 'execute'), '');
select qa.ok('taste learned: update_taste_learned is replaced, not kept next to it',
  not exists (select 1 from pg_proc p where p.proname = 'update_taste_learned' and p.pronamespace = 'public'::regnamespace), '');
select qa.ok('retired drafts: no change_dig_reactions or thaw_track',
  not exists (select 1 from pg_proc p where p.proname in ('change_dig_reactions', 'thaw_track') and p.pronamespace = 'public'::regnamespace), '');
