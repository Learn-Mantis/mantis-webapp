-- Mantis — 0006: Anki-style flashcards stored in Supabase.
-- Run once in the Supabase SQL editor, after 0005. Safe to re-run.
--
-- Decks and cards are shared content: official decks (uploaded with
-- `npm run import:anki`) are readable by everyone, guests included. Each
-- person's scheduling state lives in `card_reviews` (one row per card they have
-- seen) and every answer is appended to `review_logs`, which drives stats,
-- streaks and daily limits. The scheduler itself (Anki's SM-2 with learning
-- steps) runs in the app: see mobile/src/features/flashcards/scheduler.ts.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Decks: nesting (Anki "Parent::Child"), Anki ids, deck kinds
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.decks add column if not exists parent_id uuid references public.decks (id) on delete cascade;
alter table public.decks add column if not exists anki_deck_id bigint;
alter table public.decks add column if not exists kind text not null default 'normal';
alter table public.decks add column if not exists color_tone text;
alter table public.decks add column if not exists position integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'decks_kind_check') then
    alter table public.decks add constraint decks_kind_check check (kind in ('normal', 'mistakes'));
  end if;
end;
$$;

-- Plain (not partial) unique indexes so the importer can upsert on them; NULLs never collide.
create unique index if not exists decks_anki_deck_id_key on public.decks (anki_deck_id);
create index if not exists decks_parent_idx on public.decks (parent_id);
create index if not exists decks_owner_idx on public.decks (owner_user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Note types: the CSS (and name) of an Anki note type, shared by its cards
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.note_types (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid references auth.users (id) on delete cascade,
  anki_model_id bigint,
  name text not null,
  kind text not null default 'normal',
  css text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists note_types_anki_model_id_key on public.note_types (anki_model_id);

alter table public.note_types enable row level security;
drop policy if exists "Note types are readable by anyone" on public.note_types;
create policy "Note types are readable by anyone" on public.note_types for select using (true);
drop policy if exists "Users manage their own note types" on public.note_types;
create policy "Users manage their own note types" on public.note_types for all
  using (auth.uid() = owner_user_id) with check (auth.uid() = owner_user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Cards: rendered Anki HTML + plain-text front/back for lists and search
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.cards add column if not exists note_type_id uuid references public.note_types (id) on delete set null;
alter table public.cards add column if not exists front_html text;
alter table public.cards add column if not exists back_html text;
alter table public.cards add column if not exists clinical_pearl text;
alter table public.cards add column if not exists mnemonic text;
alter table public.cards add column if not exists subject text;
alter table public.cards add column if not exists tags text[] not null default '{}';
alter table public.cards add column if not exists anki_card_id bigint;
alter table public.cards add column if not exists anki_note_id bigint;
alter table public.cards add column if not exists updated_at timestamptz not null default now();

create unique index if not exists cards_anki_card_id_key on public.cards (anki_card_id);
create index if not exists cards_deck_position_idx on public.cards (deck_id, position);

-- Keep decks.card_count in step (statement-level, so bulk imports stay fast).
create or replace function public._fc_recount_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.decks d set card_count = (select count(*) from public.cards c where c.deck_id = d.id), updated_at = now()
  where d.id in (select distinct deck_id from nt);
  return null;
end;
$$;

create or replace function public._fc_recount_old() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.decks d set card_count = (select count(*) from public.cards c where c.deck_id = d.id), updated_at = now()
  where d.id in (select distinct deck_id from ot);
  return null;
end;
$$;

create or replace function public._fc_recount_both() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.decks d set card_count = (select count(*) from public.cards c where c.deck_id = d.id), updated_at = now()
  where d.id in (select deck_id from nt union select deck_id from ot);
  return null;
end;
$$;

drop trigger if exists cards_count_ins on public.cards;
create trigger cards_count_ins after insert on public.cards
  referencing new table as nt for each statement execute function public._fc_recount_new();
drop trigger if exists cards_count_del on public.cards;
create trigger cards_count_del after delete on public.cards
  referencing old table as ot for each statement execute function public._fc_recount_old();
drop trigger if exists cards_count_upd on public.cards;
create trigger cards_count_upd after update on public.cards
  referencing old table as ot new table as nt for each statement execute function public._fc_recount_both();

update public.decks d set card_count = (select count(*) from public.cards c where c.deck_id = d.id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Per-person scheduling state (one row per card they have studied)
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.card_reviews add column if not exists state text not null default 'new';
alter table public.card_reviews add column if not exists step integer not null default 0;
alter table public.card_reviews add column if not exists lapses integer not null default 0;
alter table public.card_reviews add column if not exists reps integer not null default 0;
alter table public.card_reviews add column if not exists suspended boolean not null default false;
alter table public.card_reviews add column if not exists buried_until timestamptz;
alter table public.card_reviews add column if not exists flag smallint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'card_reviews_state_check') then
    alter table public.card_reviews add constraint card_reviews_state_check
      check (state in ('new', 'learning', 'review', 'relearning'));
  end if;
end;
$$;

create index if not exists card_reviews_user_due_idx on public.card_reviews (user_id, due_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Review log: one row per answer (stats, streaks, daily limits)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.review_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  deck_id uuid references public.decks (id) on delete set null,
  rating smallint not null check (rating between 1 and 4),
  -- State the card was in when answered: new / learning / review / relearning.
  state text not null,
  interval_days integer not null default 0,
  last_interval_days integer not null default 0,
  ease numeric not null default 2.5,
  time_ms integer not null default 0,
  reviewed_at timestamptz not null default now()
);

create index if not exists review_logs_user_time_idx on public.review_logs (user_id, reviewed_at desc);

alter table public.review_logs enable row level security;
drop policy if exists "Users manage their own review log" on public.review_logs;
create policy "Users manage their own review log" on public.review_logs for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Scheduler options (Anki deck options, one set per person)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.flashcard_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  new_per_day integer not null default 20,
  reviews_per_day integer not null default 200,
  learn_steps integer[] not null default '{1,10}',      -- minutes
  relearn_steps integer[] not null default '{10}',      -- minutes
  graduating_interval integer not null default 1,       -- days
  easy_interval integer not null default 4,             -- days
  starting_ease numeric not null default 2.5,
  easy_bonus numeric not null default 1.3,
  hard_interval numeric not null default 1.2,
  interval_modifier numeric not null default 1.0,
  max_interval integer not null default 36500,          -- days
  new_order text not null default 'sequential',         -- sequential | random
  day_start_hour integer not null default 4,            -- Anki's "next day starts at"
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Official decks published after this are added to the person's library.
  official_synced_at timestamptz not null default '-infinity'
);

alter table public.flashcard_settings add column if not exists official_synced_at timestamptz not null default '-infinity';

alter table public.flashcard_settings enable row level security;
drop policy if exists "Users manage their own flashcard settings" on public.flashcard_settings;
create policy "Users manage their own flashcard settings" on public.flashcard_settings for all
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Grants
-- ─────────────────────────────────────────────────────────────────────────────
grant select on public.note_types to anon, authenticated;
grant insert, update, delete on public.note_types to authenticated;
grant select, insert, update, delete on public.card_reviews to authenticated;
grant select, insert, delete on public.review_logs to authenticated;
grant select, insert, update on public.flashcard_settings to authenticated;
grant select, insert, delete on public.deck_saves to authenticated;
grant all on public.note_types, public.review_logs, public.flashcard_settings to service_role;

-- Media (images / audio from .apkg files), publicly readable.
insert into storage.buckets (id, name, public)
values ('flashcard-media', 'flashcard-media', true)
on conflict (id) do update set public = true;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. Helpers
-- ─────────────────────────────────────────────────────────────────────────────

-- Start of the caller's study day (default 4 AM local, like Anki).
create or replace function public._fc_day_start(p_tz text, p_hour integer)
returns timestamptz language sql stable as $$
  select (date_trunc('day', (now() at time zone p_tz) - make_interval(hours => p_hour))
          + make_interval(hours => p_hour)) at time zone p_tz
$$;

-- Decks in the caller's library: their own, the ones they added, and all
-- sub-decks of those.
create or replace function public._fc_library()
returns table (id uuid) language sql stable set search_path = public as $$
  with recursive roots as (
    select d.id from public.decks d where d.owner_user_id = auth.uid()
    union
    select s.deck_id from public.deck_saves s where s.user_id = auth.uid()
  ), tree as (
    select r.id from roots r
    union
    select d.id from public.decks d join tree t on d.parent_id = t.id
  )
  select tree.id from tree
$$;

create or replace function public._fc_subtree(p_deck uuid)
returns table (id uuid) language sql stable set search_path = public as $$
  with recursive tree as (
    select d.id from public.decks d where d.id = p_deck
    union
    select d.id from public.decks d join tree t on d.parent_id = t.id
  )
  select tree.id from tree
$$;

create or replace function public._fc_settings()
returns public.flashcard_settings language sql stable set search_path = public as $$
  select coalesce(
    (select s from public.flashcard_settings s where s.user_id = auth.uid()),
    row(auth.uid(), 20, 200, '{1,10}'::integer[], '{10}'::integer[], 1, 4, 2.5, 1.3, 1.2, 1.0, 36500,
        'sequential', 4, now(), now(), '-infinity'::timestamptz)::public.flashcard_settings
  )
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. Client API
-- ─────────────────────────────────────────────────────────────────────────────

-- Called on every launch: creates settings on first run and adds official
-- top-level decks published since the last call to the library (so new uploads
-- reach everyone, and a deck someone removed stays removed). Returns settings.
create or replace function public.fc_bootstrap()
returns public.flashcard_settings language plpgsql set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v public.flashcard_settings;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  insert into public.flashcard_settings (user_id) values (v_uid)
  on conflict (user_id) do nothing;
  select * into v from public.flashcard_settings where user_id = v_uid for update;

  insert into public.deck_saves (user_id, deck_id)
  select v_uid, d.id from public.decks d
  where d.is_official and d.parent_id is null and d.created_at > v.official_synced_at
  on conflict do nothing;

  update public.flashcard_settings set official_synced_at = now() where user_id = v_uid
  returning * into v;
  return v;
end;
$$;

-- Every library deck with its own (not sub-deck) counts for today. The app
-- rolls the counts up the deck tree and applies the daily limits.
create or replace function public.fc_deck_overview(p_tz text default 'UTC')
returns jsonb language sql stable set search_path = public as $$
  with s as (select * from public._fc_settings()),
  day as (select public._fc_day_start(p_tz, (select day_start_hour from s)) as start),
  lib as (select id from public._fc_library()),
  counts as (
    select c.deck_id,
      count(*) filter (where (r.card_id is null or r.state = 'new') and not coalesce(r.suspended, false)) as new_count,
      count(*) filter (where r.state in ('learning', 'relearning') and not r.suspended
                       and r.due_at < (select start from day) + interval '1 day') as learn_count,
      count(*) filter (where r.state = 'review' and not r.suspended
                       and coalesce(r.buried_until, '-infinity') <= now()
                       and r.due_at < (select start from day) + interval '1 day') as review_count
    from public.cards c
    left join public.card_reviews r on r.card_id = c.id and r.user_id = auth.uid()
    where c.deck_id in (select id from lib)
    group by c.deck_id
  ),
  done as (
    select l.deck_id,
      count(*) filter (where l.state = 'new') as new_done,
      count(*) filter (where l.state = 'review') as review_done
    from public.review_logs l
    where l.user_id = auth.uid() and l.reviewed_at >= (select start from day)
    group by l.deck_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'parent_id', d.parent_id, 'title', d.title, 'description', d.description,
    'subject', d.subject, 'kind', d.kind, 'is_official', d.is_official, 'is_public', d.is_public,
    'is_mine', d.owner_user_id = auth.uid(), 'is_saved', exists (
      select 1 from public.deck_saves ds where ds.user_id = auth.uid() and ds.deck_id = d.id),
    'card_count', d.card_count, 'position', d.position,
    'new_count', coalesce(c.new_count, 0), 'learn_count', coalesce(c.learn_count, 0),
    'review_count', coalesce(c.review_count, 0),
    'new_done', coalesce(x.new_done, 0), 'review_done', coalesce(x.review_done, 0)
  ) order by d.position, d.title), '[]'::jsonb)
  from public.decks d
  left join counts c on c.deck_id = d.id
  left join done x on x.deck_id = d.id
  where d.id in (select id from lib)
$$;

-- Cards to study in a deck (and its sub-decks): learning cards due today, then
-- reviews due today (up to p_review_limit, most overdue first), then new cards
-- (up to p_new_limit). p_mode 'all' returns every card in the deck instead.
create or replace function public.fc_study_queue(
  p_deck uuid,
  p_tz text default 'UTC',
  p_new_limit integer default 20,
  p_review_limit integer default 200,
  p_mode text default 'due'
)
returns jsonb language sql stable set search_path = public as $$
  with s as (select * from public._fc_settings()),
  day as (select public._fc_day_start(p_tz, (select day_start_hour from s)) as start),
  -- A null deck means "everything due in my library" (Study now).
  tree as (
    select id from public._fc_subtree(p_deck) where p_deck is not null
    union
    select id from public._fc_library() where p_deck is null
  ),
  base as (
    select c.*, r.state as r_state, r.step as r_step, r.ease as r_ease, r.interval_days as r_interval,
      r.due_at as r_due, r.lapses as r_lapses, r.reps as r_reps, r.suspended as r_suspended,
      r.buried_until as r_buried, nt.css as css
    from public.cards c
    left join public.card_reviews r on r.card_id = c.id and r.user_id = auth.uid()
    left join public.note_types nt on nt.id = c.note_type_id
    where c.deck_id in (select id from tree)
  ),
  picked as (
    (select b.*, 0 as bucket, b.r_due as sort_at from base b
      where p_mode = 'due' and b.r_state in ('learning', 'relearning') and not b.r_suspended
        and b.r_due < (select start from day) + interval '1 day')
    union all
    (select b.*, 1, b.r_due from base b
      where p_mode = 'due' and b.r_state = 'review' and not b.r_suspended
        and coalesce(b.r_buried, '-infinity') <= now()
        and b.r_due < (select start from day) + interval '1 day'
      order by b.r_due limit greatest(p_review_limit, 0))
    union all
    (select b.*, 2, null::timestamptz from base b
      where p_mode = 'due' and (b.r_state is null or b.r_state = 'new') and not coalesce(b.r_suspended, false)
      order by case when (select new_order from s) = 'random' then random() else 0 end, b.position, b.created_at
      limit greatest(p_new_limit, 0))
    union all
    (select b.*, 3, null::timestamptz from base b
      where p_mode = 'all' and not coalesce(b.r_suspended, false)
      order by b.position, b.created_at)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'deck_id', p.deck_id, 'front', p.front, 'back', p.back,
    'front_html', p.front_html, 'back_html', p.back_html, 'css', p.css,
    'explanation', p.explanation, 'clinical_pearl', p.clinical_pearl, 'mnemonic', p.mnemonic,
    'subject', p.subject, 'tags', p.tags, 'bucket', p.bucket,
    'review', case when p.r_state is null then null else jsonb_build_object(
      'state', p.r_state, 'step', p.r_step, 'ease', p.r_ease, 'interval_days', p.r_interval,
      'due_at', p.r_due, 'lapses', p.r_lapses, 'reps', p.r_reps) end
  ) order by p.bucket, p.sort_at nulls last), '[]'::jsonb)
  from picked p
$$;

-- Saves one answer: the new scheduling state plus a review-log row.
create or replace function public.fc_answer(p jsonb)
returns void language plpgsql set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_card uuid := (p ->> 'card_id')::uuid;
  v_deck uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  select deck_id into v_deck from public.cards where id = v_card;
  if not found then
    raise exception 'card_not_found';
  end if;

  insert into public.card_reviews as r (user_id, card_id, state, step, ease, interval_days, repetitions,
                                        due_at, last_reviewed_at, lapses, reps, updated_at)
  values (v_uid, v_card, p ->> 'state', (p ->> 'step')::integer, (p ->> 'ease')::numeric,
          (p ->> 'interval_days')::integer, (p ->> 'repetitions')::integer, (p ->> 'due_at')::timestamptz,
          coalesce((p ->> 'reviewed_at')::timestamptz, now()), (p ->> 'lapses')::integer,
          (p ->> 'reps')::integer, now())
  on conflict (user_id, card_id) do update set
    state = excluded.state, step = excluded.step, ease = excluded.ease,
    interval_days = excluded.interval_days, repetitions = excluded.repetitions,
    due_at = excluded.due_at, last_reviewed_at = excluded.last_reviewed_at,
    lapses = excluded.lapses, reps = excluded.reps, buried_until = null, updated_at = now();

  insert into public.review_logs (user_id, card_id, deck_id, rating, state, interval_days,
                                  last_interval_days, ease, time_ms, reviewed_at)
  values (v_uid, v_card, v_deck, (p ->> 'rating')::smallint, p ->> 'prev_state',
          (p ->> 'interval_days')::integer, coalesce((p ->> 'last_interval_days')::integer, 0),
          (p ->> 'ease')::numeric, least(coalesce((p ->> 'time_ms')::integer, 0), 60000),
          coalesce((p ->> 'reviewed_at')::timestamptz, now()));
end;
$$;

-- Score, streak, retention, history, forecast and card counts. XP per answer:
-- Again 5, Hard 10, Good / Easy 15.
create or replace function public.fc_stats(p_tz text default 'UTC')
returns jsonb language sql stable set search_path = public as $$
  with s as (select * from public._fc_settings()),
  day as (select public._fc_day_start(p_tz, (select day_start_hour from s)) as start),
  lib as (select id from public._fc_library()),
  logs as (
    select l.*, ((l.reviewed_at at time zone p_tz) - make_interval(hours => (select day_start_hour from s)))::date as d,
      case l.rating when 1 then 5 when 2 then 10 else 15 end as xp
    from public.review_logs l where l.user_id = auth.uid()
  ),
  today as (select ((now() at time zone p_tz) - make_interval(hours => (select day_start_hour from s)))::date as d),
  days as (select distinct d from logs),
  streak as (
    -- Consecutive study days ending today (or yesterday, if today isn't done yet).
    select case when (select max(d) from days) is null or (select max(d) from days) < (select d from today) - 1 then 0
      else (select count(*) from (select d, row_number() over (order by d desc) as rn from days) x
            where (select max(d) from days) - x.d = x.rn - 1)
    end as n
  ),
  cards_lib as (
    select c.id, r.state, r.interval_days, r.due_at, r.suspended
    from public.cards c
    left join public.card_reviews r on r.card_id = c.id and r.user_id = auth.uid()
    where c.deck_id in (select id from lib)
  )
  select jsonb_build_object(
    'today', (select jsonb_build_object(
        'reviews', count(*), 'new', count(*) filter (where state = 'new'),
        'again', count(*) filter (where rating = 1), 'time_ms', coalesce(sum(time_ms), 0),
        'xp', coalesce(sum(xp), 0))
      from logs where reviewed_at >= (select start from day)),
    'streak', (select coalesce(n, 0) from streak),
    'total_reviews', (select count(*) from logs),
    'total_xp', (select coalesce(sum(xp), 0) from logs),
    'study_days', (select count(*) from days),
    'retention', (select case when count(*) = 0 then null
                    else round(100.0 * count(*) filter (where rating > 1) / count(*)) end
                  from logs where state = 'review' and reviewed_at >= now() - interval '30 days'),
    'by_day', (select coalesce(jsonb_agg(jsonb_build_object('date', g.d, 'reviews', coalesce(x.n, 0),
                  'again', coalesce(x.again, 0), 'xp', coalesce(x.xp, 0)) order by g.d), '[]'::jsonb)
               from (select ((select d from today) - k) as d from generate_series(0, 89) as k) g
               left join lateral (select count(*) as n, count(*) filter (where rating = 1) as again, sum(xp) as xp
                                  from logs where logs.d = g.d) x on true),
    'forecast', (select coalesce(jsonb_agg(jsonb_build_object('day', f.n, 'due', coalesce(x.n, 0)) order by f.n), '[]'::jsonb)
                 from generate_series(0, 29) as f(n)
                 left join lateral (
                   select count(*) as n from cards_lib c
                   where c.state in ('review', 'learning', 'relearning') and not c.suspended
                     and case when f.n = 0 then c.due_at < (select start from day) + interval '1 day'
                              else c.due_at >= (select start from day) + make_interval(days => f.n)
                               and c.due_at < (select start from day) + make_interval(days => f.n + 1) end
                 ) x on true),
    'counts', (select jsonb_build_object(
        'total', count(*),
        'new', count(*) filter (where state is null or state = 'new'),
        'learning', count(*) filter (where state in ('learning', 'relearning')),
        'young', count(*) filter (where state = 'review' and interval_days < 21),
        'mature', count(*) filter (where state = 'review' and interval_days >= 21),
        'suspended', count(*) filter (where suspended))
      from cards_lib)
  )
$$;

-- Moves a guest's flashcard progress into the signed-in account. Call it with
-- the guest merge secret (from ensure_battle_profile) BEFORE merge_guest, which
-- consumes the secret. Cards the account already studied keep the account's state.
create or replace function public.fc_merge_guest(p_secret text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_guest uuid;
  v_moved integer := 0;
begin
  if v_uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'sign_in_required';
  end if;
  select guest_user_id into v_guest from public.guest_merge_secrets
  where secret_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex');
  if not found or v_guest = v_uid then
    return jsonb_build_object('merged', false);
  end if;

  insert into public.card_reviews (user_id, card_id, ease, interval_days, repetitions, due_at, last_reviewed_at,
                                   state, step, lapses, reps, suspended, buried_until, flag)
  select v_uid, card_id, ease, interval_days, repetitions, due_at, last_reviewed_at,
         state, step, lapses, reps, suspended, buried_until, flag
  from public.card_reviews where user_id = v_guest
  on conflict (user_id, card_id) do nothing;
  get diagnostics v_moved = row_count;
  delete from public.card_reviews where user_id = v_guest;

  update public.review_logs set user_id = v_uid where user_id = v_guest;
  update public.decks set owner_user_id = v_uid where owner_user_id = v_guest;
  update public.note_types set owner_user_id = v_uid where owner_user_id = v_guest;
  insert into public.deck_saves (user_id, deck_id)
  select v_uid, deck_id from public.deck_saves where user_id = v_guest
  on conflict do nothing;
  delete from public.deck_saves where user_id = v_guest;
  if not exists (select 1 from public.flashcard_settings where user_id = v_uid) then
    update public.flashcard_settings set user_id = v_uid where user_id = v_guest;
  end if;

  return jsonb_build_object('merged', true, 'cards', v_moved);
end;
$$;

revoke all on function public.fc_merge_guest(text) from public, anon;
grant execute on function public.fc_merge_guest(text) to authenticated;
grant execute on function public.fc_bootstrap(), public.fc_deck_overview(text),
  public.fc_study_queue(uuid, text, integer, integer, text), public.fc_answer(jsonb), public.fc_stats(text)
  to authenticated;
grant execute on function public._fc_day_start(text, integer), public._fc_library(), public._fc_subtree(uuid),
  public._fc_settings() to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. Guests may study. 0003 blocked guest (anonymous) writes to the flashcard
-- tables; flashcard progress is per-person and moves to the account on sign-up
-- (fc_merge_guest), so lift those restrictions here.
-- ─────────────────────────────────────────────────────────────────────────────
do $$
declare
  t text;
  op text;
begin
  foreach t in array array['decks', 'cards', 'deck_saves', 'card_reviews'] loop
    foreach op in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', 'no_guest_' || op, t);
    end loop;
  end loop;
end;
$$;
