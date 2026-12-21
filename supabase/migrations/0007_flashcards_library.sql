-- Mantis — 0007: deck folders, personal renames, in-app .apkg uploads, analytics.
-- Run once in the Supabase SQL editor, after 0006. Safe to re-run.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Folders and personal names
-- Your own decks nest by decks.parent_id (a folder is just a deck, usually
-- without cards). Shared decks can't be moved for everyone, so where you file
-- them, and what you call them, lives on your deck_saves row.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.deck_saves add column if not exists folder_id uuid references public.decks (id) on delete set null;
alter table public.deck_saves add column if not exists title_override text;

drop policy if exists "Users update their saves" on public.deck_saves;
create policy "Users update their saves" on public.deck_saves for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (folder_id is null or exists (select 1 from public.decks d where d.id = folder_id and d.owner_user_id = auth.uid()))
  );
grant update on public.deck_saves to authenticated;

-- No loops, and your decks only nest inside your own decks.
create or replace function public._fc_deck_parent_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.parent_id is null then
    return new;
  end if;
  if new.parent_id = new.id or (tg_op = 'UPDATE' and new.parent_id in (select id from public._fc_subtree(new.id))) then
    raise exception 'deck_cycle';
  end if;
  if new.owner_user_id is not null and not exists (
    select 1 from public.decks p where p.id = new.parent_id and p.owner_user_id = new.owner_user_id
  ) then
    raise exception 'parent_not_yours';
  end if;
  return new;
end;
$$;

drop trigger if exists decks_parent_check on public.decks;
create trigger decks_parent_check before insert or update of parent_id on public.decks
  for each row execute function public._fc_deck_parent_check();

-- A deck's subtree now includes shared decks you filed in it.
create or replace function public._fc_subtree(p_deck uuid)
returns table (id uuid) language sql stable set search_path = public as $$
  with recursive tree as (
    select d.id from public.decks d where d.id = p_deck
    union
    select d.id from tree t
    join public.decks d on d.parent_id = t.id
      or exists (select 1 from public.deck_saves s
                 where s.user_id = auth.uid() and s.deck_id = d.id and s.folder_id = t.id)
  )
  select tree.id from tree
$$;

-- Overview: same as 0006, plus folder placement and personal names.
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
    'id', d.id,
    'parent_id', coalesce(ds.folder_id, d.parent_id),
    'title', coalesce(nullif(ds.title_override, ''), d.title),
    'original_title', d.title,
    'description', d.description,
    'subject', d.subject, 'kind', d.kind, 'is_official', d.is_official, 'is_public', d.is_public,
    'is_mine', d.owner_user_id = auth.uid(), 'is_saved', ds.deck_id is not null,
    'card_count', d.card_count, 'position', d.position,
    'new_count', coalesce(c.new_count, 0), 'learn_count', coalesce(c.learn_count, 0),
    'review_count', coalesce(c.review_count, 0),
    'new_done', coalesce(x.new_done, 0), 'review_done', coalesce(x.review_done, 0)
  ) order by d.position, coalesce(nullif(ds.title_override, ''), d.title)), '[]'::jsonb)
  from public.decks d
  left join public.deck_saves ds on ds.deck_id = d.id and ds.user_id = auth.uid()
  left join counts c on c.deck_id = d.id
  left join done x on x.deck_id = d.id
  where d.id in (select id from lib)
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. In-app .apkg uploads: images / audio go to flashcard-media/user/<uid>/…
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "Users upload their own flashcard media" on storage.objects;
create policy "Users upload their own flashcard media" on storage.objects for insert to authenticated
  with check (bucket_id = 'flashcard-media' and (storage.foldername(name))[1] = 'user'
              and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "Users update their own flashcard media" on storage.objects;
create policy "Users update their own flashcard media" on storage.objects for update to authenticated
  using (bucket_id = 'flashcard-media' and (storage.foldername(name))[1] = 'user'
         and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "Users delete their own flashcard media" on storage.objects;
create policy "Users delete their own flashcard media" on storage.objects for delete to authenticated
  using (bucket_id = 'flashcard-media' and (storage.foldername(name))[1] = 'user'
         and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "Flashcard media is readable" on storage.objects;
create policy "Flashcard media is readable" on storage.objects for select
  using (bucket_id = 'flashcard-media');

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Analytics: everything the Stats screen shows, for a deck (with sub-decks)
-- or the whole library, over the last p_days days (0 = all time).
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.fc_analytics(p_tz text default 'UTC', p_deck uuid default null, p_days integer default 30)
returns jsonb language sql stable set search_path = public as $$
  with s as (select * from public._fc_settings()),
  hr as (select (select day_start_hour from s) as h),
  day as (select public._fc_day_start(p_tz, (select h from hr)) as start),
  today as (select ((now() at time zone p_tz) - make_interval(hours => (select h from hr)))::date as d),
  scope_decks as (
    select id from public._fc_subtree(p_deck) where p_deck is not null
    union
    select id from public._fc_library() where p_deck is null
  ),
  cards_s as (
    select c.id, c.deck_id, c.front from public.cards c where c.deck_id in (select id from scope_decks)
  ),
  st as (
    select c.id, c.deck_id, c.front, r.card_id is not null as seen, coalesce(r.state, 'new') as state,
      coalesce(r.interval_days, 0) as ivl, coalesce(r.ease, 2.5) as ease, r.due_at,
      coalesce(r.lapses, 0) as lapses, coalesce(r.reps, 0) as reps, coalesce(r.suspended, false) as suspended,
      coalesce(r.buried_until, '-infinity') > now() as buried
    from cards_s c
    left join public.card_reviews r on r.card_id = c.id and r.user_id = auth.uid()
  ),
  logs_all as (
    select l.card_id, l.deck_id, l.rating, l.state, l.time_ms, l.reviewed_at, l.last_interval_days, l.interval_days,
      ((l.reviewed_at at time zone p_tz) - make_interval(hours => (select h from hr)))::date as d,
      extract(hour from (l.reviewed_at at time zone p_tz))::int as hour,
      extract(isodow from (l.reviewed_at at time zone p_tz))::int as dow,
      case when l.state in ('new', 'learning') then 'learn' when l.state = 'relearning' then 'relearn'
           when l.last_interval_days >= 21 then 'mature' else 'young' end as kind,
      case l.rating when 1 then 5 when 2 then 10 else 15 end as xp
    from public.review_logs l
    where l.user_id = auth.uid()
      and (p_deck is null or l.card_id in (select id from cards_s))
  ),
  period as (
    select case when p_days <= 0 then coalesce((select min(d) from logs_all), (select d from today))
                else (select d from today) - (p_days - 1) end as since
  ),
  span as (select (select d from today) - (select since from period) + 1 as n),
  bucket as (select case when (select n from span) <= 93 then 1 when (select n from span) <= 366 then 7 else 30 end as b),
  logs as (select * from logs_all where d >= (select since from period)),
  days_all as (select distinct d from logs_all),
  islands as (select d, d - (row_number() over (order by d))::int as grp from days_all),
  runs as (select grp, count(*) as len, max(d) as last_day from islands group by grp),
  windows as (
    select * from (values ('today', 0, 0), ('yesterday', 1, 1), ('week', 6, 0), ('month', 29, 0), ('year', 364, 0))
      as w(name, from_ago, to_ago)
  )
  select jsonb_build_object(
    'since', (select since from period),
    'bucket_days', (select b from bucket),

    'summary', (select jsonb_build_object(
        'reviews', count(*),
        'days_studied', count(distinct d),
        'days_in_period', (select n from span),
        'time_ms', coalesce(sum(time_ms), 0),
        'xp', coalesce(sum(xp), 0),
        'again', count(*) filter (where rating = 1),
        'introduced', count(*) filter (where state = 'new'),
        'avg_seconds', round(coalesce(avg(time_ms), 0) / 1000.0, 1))
      from logs),

    'streak', jsonb_build_object(
      'current', coalesce((select len from runs where last_day >= (select d from today) - 1 order by last_day desc limit 1), 0),
      'longest', coalesce((select max(len) from runs), 0),
      'total_days', (select count(*) from days_all)),
    'total_xp', (select coalesce(sum(xp), 0) from logs_all),
    'total_reviews', (select count(*) from logs_all),

    -- Reviews (by card type), time and new cards per bucket of the period.
    'history', (select coalesce(jsonb_agg(jsonb_build_object(
          'date', g.d, 'learn', coalesce(x.learn, 0), 'young', coalesce(x.young, 0), 'mature', coalesce(x.mature, 0),
          'relearn', coalesce(x.relearn, 0), 'again', coalesce(x.again, 0), 'time_ms', coalesce(x.ms, 0),
          'introduced', coalesce(x.intro, 0)) order by g.d), '[]'::jsonb)
      from (select (select since from period) + k * (select b from bucket) as d
            from generate_series(0, ((select n from span) - 1) / (select b from bucket)) as k) g
      left join lateral (
        select count(*) filter (where kind = 'learn') as learn, count(*) filter (where kind = 'young') as young,
          count(*) filter (where kind = 'mature') as mature, count(*) filter (where kind = 'relearn') as relearn,
          count(*) filter (where rating = 1) as again, sum(time_ms) as ms, count(*) filter (where state = 'new') as intro
        from logs where logs.d >= g.d and logs.d < g.d + (select b from bucket)
      ) x on true),

    -- Calendar heatmap: the last 365 days, every day.
    'calendar', (select coalesce(jsonb_agg(jsonb_build_object('date', g.d, 'reviews', coalesce(x.n, 0)) order by g.d), '[]'::jsonb)
      from (select (select d from today) - k as d from generate_series(0, 364) as k) g
      left join lateral (select count(*) as n from logs_all where logs_all.d = g.d) x on true),

    -- Answer buttons by card type.
    'buttons', (select coalesce(jsonb_object_agg(kind, counts), '{}'::jsonb) from (
        select kind, jsonb_build_object(
          '1', count(*) filter (where rating = 1), '2', count(*) filter (where rating = 2),
          '3', count(*) filter (where rating = 3), '4', count(*) filter (where rating = 4)) as counts
        from logs group by kind) b),

    -- Time of day / day of week: how much and how well.
    'hours', (select jsonb_agg(jsonb_build_object('hour', h, 'reviews', coalesce(x.n, 0), 'correct', coalesce(x.ok, 0)) order by h)
      from generate_series(0, 23) as h
      left join lateral (select count(*) as n, count(*) filter (where rating > 1) as ok from logs where logs.hour = h) x on true),
    'weekdays', (select jsonb_agg(jsonb_build_object('dow', w, 'reviews', coalesce(x.n, 0), 'correct', coalesce(x.ok, 0)) order by w)
      from generate_series(1, 7) as w
      left join lateral (select count(*) as n, count(*) filter (where rating > 1) as ok from logs where logs.dow = w) x on true),

    -- Anki's true retention table (review cards only).
    'retention', (select jsonb_agg(jsonb_build_object(
          'window', w.name,
          'young_pass', coalesce(x.yp, 0), 'young_total', coalesce(x.yt, 0),
          'mature_pass', coalesce(x.mp, 0), 'mature_total', coalesce(x.mt, 0)) order by w.from_ago)
      from windows w
      left join lateral (
        select count(*) filter (where kind = 'young' and rating > 1) as yp, count(*) filter (where kind = 'young') as yt,
          count(*) filter (where kind = 'mature' and rating > 1) as mp, count(*) filter (where kind = 'mature') as mt
        from logs_all where logs_all.d between (select d from today) - w.from_ago and (select d from today) - w.to_ago
      ) x on true),

    -- Card states right now.
    'counts', (select jsonb_build_object(
        'total', count(*),
        'new', count(*) filter (where state = 'new' and not suspended),
        'learning', count(*) filter (where state = 'learning' and not suspended),
        'relearning', count(*) filter (where state = 'relearning' and not suspended),
        'young', count(*) filter (where state = 'review' and ivl < 21 and not suspended),
        'mature', count(*) filter (where state = 'review' and ivl >= 21 and not suspended),
        'suspended', count(*) filter (where suspended),
        'buried', count(*) filter (where buried and not suspended),
        'leeches', count(*) filter (where lapses >= 8))
      from st),

    -- Current intervals and ease of review cards.
    'intervals', (select coalesce(jsonb_agg(jsonb_build_object('label', label, 'cards', n) order by ord), '[]'::jsonb) from (
        select ord, label, count(st.id) as n from (values
          (1, '1d', 1, 1), (2, '2d', 2, 2), (3, '3–4d', 3, 4), (4, '5–7d', 5, 7), (5, '1–2w', 8, 14), (6, '2–4w', 15, 30),
          (7, '1–2mo', 31, 60), (8, '2–3mo', 61, 90), (9, '3–6mo', 91, 182), (10, '6–12mo', 183, 365), (11, '1y+', 366, 1000000)
        ) as b(ord, label, lo, hi)
        left join st on st.state = 'review' and not st.suspended and st.ivl between b.lo and b.hi
        group by ord, label) i),
    'ease', (select coalesce(jsonb_agg(jsonb_build_object('ease', e, 'cards', n) order by e), '[]'::jsonb) from (
        select round(floor(ease * 10) / 10, 1) as e, count(*) as n from st where state = 'review' and not suspended group by 1) e),
    'averages', (select jsonb_build_object(
        'ease', round(avg(ease) filter (where state = 'review'), 2),
        'interval', round(avg(ivl) filter (where state = 'review'), 1),
        'longest_interval', coalesce(max(ivl) filter (where state = 'review'), 0),
        'reps_per_card', round(avg(reps) filter (where seen), 1))
      from st),

    -- Cards due each day from today (overdue folded into today).
    'forecast', (select coalesce(jsonb_agg(jsonb_build_object('day', f.n, 'due', coalesce(x.n, 0)) order by f.n), '[]'::jsonb)
      from generate_series(0, case when p_days between 1 and 30 then 29 when p_days between 31 and 93 then 89 else 364 end) as f(n)
      left join lateral (
        select count(*) as n from st
        where st.state in ('review', 'learning', 'relearning') and not st.suspended
          and case when f.n = 0 then st.due_at < (select start from day) + interval '1 day'
                   else st.due_at >= (select start from day) + make_interval(days => f.n)
                    and st.due_at < (select start from day) + make_interval(days => f.n + 1) end
      ) x on true),
    'overdue', (select count(*) from st where state = 'review' and not suspended and due_at < (select start from day)),

    -- The cards you forget most.
    'hardest', (select coalesce(jsonb_agg(h), '[]'::jsonb) from (
        select jsonb_build_object('id', st.id, 'front', left(st.front, 140), 'lapses', st.lapses, 'ease', st.ease,
          'reps', st.reps, 'deck_id', st.deck_id, 'deck', d.title) as h
        from st join public.decks d on d.id = st.deck_id
        where st.lapses > 0 order by st.lapses desc, st.ease asc limit 15) z),

    -- Per deck (own cards only; the app rolls sub-decks up).
    'decks', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', x.deck_id, 'cards', x.cards, 'new', x.new, 'young', x.young, 'mature', x.mature,
          'suspended', x.susp, 'reviews', coalesce(y.reviews, 0), 'time_ms', coalesce(y.ms, 0),
          'review_pass', coalesce(y.rp, 0), 'review_total', coalesce(y.rt, 0))), '[]'::jsonb)
      from (select deck_id, count(*) as cards, count(*) filter (where state = 'new') as new,
              count(*) filter (where state = 'review' and ivl < 21) as young,
              count(*) filter (where state = 'review' and ivl >= 21) as mature,
              count(*) filter (where suspended) as susp
            from st group by deck_id) x
      left join (select c.deck_id, count(*) as reviews, sum(l.time_ms) as ms,
                   count(*) filter (where l.kind in ('young', 'mature') and l.rating > 1) as rp,
                   count(*) filter (where l.kind in ('young', 'mature')) as rt
                 from logs l join cards_s c on c.id = l.card_id group by c.deck_id) y on y.deck_id = x.deck_id)
  )
$$;

grant execute on function public.fc_analytics(text, uuid, integer) to authenticated;
grant execute on function public._fc_deck_parent_check() to authenticated;
