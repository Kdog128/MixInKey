-- Assertions for 20261209100000_taste_learned_patch.sql: update_taste_learned
-- changes only what it's given. Run by qa/db/test-migrations.sh after
-- assertions.sql (helpers from snapshot.sql). Uses its own visitor id.

\set ON_ERROR_STOP 1

reset role;
select qa.headers('{}');

insert into public.taste_profiles (client_id, learned) values (
  'a9a9a9a9-0000-4000-8000-000000000001',
  '{"artists": {"a": 2, "b": -1}, "styles": {"house": 1}, "notes": ["kept"], "listening": {"spotify": {"artists": ["x"]}}}'
);

select public.update_taste_learned('a9a9a9a9-0000-4000-8000-000000000001', '{"sets": {"set_count": 3}}', '{"artists": {"a": 0, "c": 3}}');
select qa.ok('taste learned: replaces the given keys and scores, keeps the rest',
  (select learned from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001')
    = '{"artists": {"b": -1, "c": 3}, "styles": {"house": 1}, "notes": ["kept"], "listening": {"spotify": {"artists": ["x"]}}, "sets": {"set_count": 3}}'::jsonb,
  (select learned::text from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000001'));

select public.update_taste_learned('a9a9a9a9-0000-4000-8000-000000000002', '{"sets": null}', '{"styles": {"garage": 2}}');
select qa.ok('taste learned: creates the profile with its defaults when there''s none',
  (select learned from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000002')
    = '{"artists": {}, "styles": {"garage": 2}, "notes": [], "sets": null}'::jsonb, '');

do $$
begin
  perform public.update_taste_learned('a9a9a9a9-0000-4000-8000-000000000001', '{}', '{"notes": {"x": 1}}');
  perform qa.ok('taste learned: scores only for artists and styles', false, 'accepted');
exception when others then
  perform qa.ok('taste learned: scores only for artists and styles', sqlstate = '22023', sqlstate);
end $$;

select qa.ok('taste learned: anon and authenticated may not call it',
  not has_function_privilege('anon', 'public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.update_taste_learned(text, jsonb, jsonb, jsonb, text, integer)', 'execute'), '');

-- 20261209180000: entries of an object-valued key, and a note put first.
insert into public.taste_profiles (client_id, learned) values
  ('a9a9a9a9-0000-4000-8000-000000000003', '{"artists": {}, "styles": {}, "notes": ["one", "two", "three"], "listening": {"spotify": {"label": "Spotify"}, "lastfm": {"label": "Last.fm"}}}');
select public.update_taste_learned('a9a9a9a9-0000-4000-8000-000000000003', p_merge => '{"listening": {"lastfm": null, "apple": {"label": "Apple"}}}');
select qa.ok('taste learned: merge sets and removes entries of a map, keeping the others (a Spotify sync can''t erase Last.fm)',
  (select learned -> 'listening' from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000003')
    = '{"spotify": {"label": "Spotify"}, "apple": {"label": "Apple"}}'::jsonb, '');
select public.update_taste_learned('a9a9a9a9-0000-4000-8000-000000000003', p_note => 'newest', p_max_notes => 3);
select qa.ok('taste learned: a note goes first against the stored notes, keeping at most max_notes',
  (select learned -> 'notes' from public.taste_profiles where client_id = 'a9a9a9a9-0000-4000-8000-000000000003') = '["newest", "one", "two"]'::jsonb, '');
select qa.ok('taste learned: the 20261209100000 signature is replaced, not overloaded',
  to_regprocedure('public.update_taste_learned(text, jsonb, jsonb)') is null, '');
