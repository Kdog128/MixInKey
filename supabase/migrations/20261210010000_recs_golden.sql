-- Recommendation engine: the recs lab's golden set (/recs-lab).
-- Add-only: three new tables; touches nothing else.
--
-- recs_golden_seeds is the golden set: the owner's test pair plus 20 house,
-- UK garage and Afro house tracks, seeded below. Add rows to grow it.
-- lib/recs/lab/golden.ts (GOLDEN_SEEDS) mirrors these rows for use before
-- this migration is applied; golden.test.ts fails if they drift apart.
-- recs_golden_ratings holds the owner's 👍/👎 on the engine's picks and
-- recs_golden_runs the score history.
--
-- Only the server reads and writes them, with the secret key (which bypasses
-- RLS); the lab API also needs RECS_LAB_TOKEN. RLS is on with no policies, so
-- the anon and authenticated roles can't read or write them. Without this
-- migration the lab uses GOLDEN_SEEDS and keeps ratings in memory per instance.

-- The golden seeds, in the order the lab lists them.
create table if not exists public.recs_golden_seeds (
  id text primary key,                  -- e.g. 'dont-believe-it'; ratings refer to it
  position smallint not null,
  title text not null,
  artist text not null,
  genre text not null check (genre in ('house', 'tech house', 'uk garage', 'afro house')),
  spotify_id text,                      -- known id; otherwise found by title and artist
  paired_with jsonb,                    -- {title, artist, spotify_id?, album?}: the track played before it
  added_at timestamptz not null default now()
);

comment on table public.recs_golden_seeds is
  'Recommendation engine: the golden set of seed tracks the engine is scored on (/recs-lab). Server-only; RLS on, no policies.';

alter table public.recs_golden_seeds enable row level security;

insert into public.recs_golden_seeds (id, position, title, artist, genre, spotify_id, paired_with) values
  ('dont-believe-it', 1, 'DON''T BELIEVE IT', 'John Summit, Absolutely', 'tech house', '5TbTOkgK8UAjtjIuIVPAjE', '{"title":"Witch Doctor (Hot Since 82 Remix) / U Won''t C Me (Accapella) - Mixed","artist":"John Summit, Nic Fanciulli, Mystic Bill, Hot Since 82","album":"Defected In The House Ibiza 2026 (DJ Mix)"}'::jsonb),
  ('losing-it', 2, 'Losing It', 'FISHER', 'tech house', null, null),
  ('where-you-are', 3, 'Where You Are', 'John Summit, Hayla', 'tech house', null, null),
  ('cola', 4, 'Cola', 'CamelPhat, Elderbrook', 'house', null, null),
  ('turn-off-the-lights', 5, 'Turn Off The Lights', 'Chris Lake, Alexis Roberts', 'tech house', null, null),
  ('lose-control', 6, 'Lose Control', 'MEDUZA, Becky Hill, Goodboys', 'house', null, null),
  ('piece-of-your-heart', 7, 'Piece Of Your Heart', 'MEDUZA, Goodboys', 'house', null, null),
  ('show-me-love', 8, 'Show Me Love', 'Robin S', 'house', null, null),
  ('finally', 9, 'Finally', 'Kings Of Tomorrow', 'house', null, null),
  ('seventeen', 10, '17', 'MK', 'house', null, null),
  ('hey-hey', 11, 'Hey Hey', 'Dennis Ferrer', 'house', null, null),
  ('re-rewind', 12, 'Re-Rewind (The Crowd Say Bo Selecta)', 'Artful Dodger, Craig David', 'uk garage', null, null),
  ('flowers', 13, 'Flowers', 'Sweet Female Attitude', 'uk garage', null, null),
  ('gabriel', 14, 'Gabriel', 'Roy Davis Jr., Peven Everett', 'uk garage', null, null),
  ('sincere', 15, 'Sincere', 'MJ Cole', 'uk garage', null, null),
  ('sweet-like-chocolate', 16, 'Sweet Like Chocolate', 'Shanks & Bigfoot', 'uk garage', null, null),
  ('little-bit-of-lovin', 17, 'Little Bit Of Lovin''', 'Kele Le Roc', 'uk garage', null, null),
  ('jerusalema', 18, 'Jerusalema', 'Master KG, Nomcebo Zikode', 'afro house', null, null),
  ('mwaki', 19, 'Mwaki', 'Zerb, Sofiya Nzau', 'afro house', null, null),
  ('drive', 20, 'Drive', 'Black Coffee, David Guetta, Delilah Montagu', 'afro house', null, null),
  ('move', 21, 'Move', 'Adam Port, Stryv, Keinemusik, Malachiii', 'afro house', null, null)
on conflict (id) do nothing;

-- The owner's 👍 (1) / 👎 (-1) on a pick for a golden seed.
create table if not exists public.recs_golden_ratings (
  seed_id text not null,                -- recs_golden_seeds.id, e.g. 'dont-believe-it'
  pick_key text not null,               -- trackKey(name, artist): the song, whichever release
  pick_spotify_id text,
  pick_name text not null,
  pick_artist text not null,
  rating smallint not null check (rating in (-1, 1)),
  rated_at timestamptz not null default now(),
  primary key (seed_id, pick_key)
);

comment on table public.recs_golden_ratings is
  'Recommendation engine: the owner''s golden-set ratings of engine picks (/recs-lab). Server-only; RLS on, no policies.';

alter table public.recs_golden_ratings enable row level security;

-- One row per "Score engine" run: the engine version and its golden-set score.
create table if not exists public.recs_golden_runs (
  id bigint generated always as identity primary key,
  engine text not null,                 -- git commit (VERCEL_GIT_COMMIT_SHA) or 'local'
  score real not null check (score between -1 and 1),
  liked real not null,
  disliked real not null,
  unrated real not null,
  seeds integer not null,
  details jsonb,                        -- per-seed picks and ratings
  ran_at timestamptz not null default now()
);

comment on table public.recs_golden_runs is
  'Recommendation engine: golden-set score per engine version (/recs-lab). Server-only; RLS on, no policies.';

create index if not exists recs_golden_runs_ran_at_idx on public.recs_golden_runs (ran_at desc);

alter table public.recs_golden_runs enable row level security;
