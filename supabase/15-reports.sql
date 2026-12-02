-- Safe to run again. Needs 13-admin.sql.
-- Reports: anyone signed in can report a feed post, a profile or a club.
-- Reports land in the admin page's Reports tab. Reporters can't read reports,
-- and the person reported never sees who reported them.

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references auth.users on delete set null,
  kind text not null check (kind in ('post', 'profile', 'club')),
  target uuid not null,
  target_owner uuid references auth.users on delete cascade,
  reason text not null check (reason in ('spam', 'hurtful', 'inappropriate', 'other')),
  note text not null default '' check (char_length(note) <= 300),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  handled_at timestamptz,
  handled_by uuid references auth.users on delete set null
);
create index if not exists reports_open on public.reports (status, created_at desc);
create unique index if not exists reports_once on public.reports (reporter, kind, target) where status = 'open';
-- No policies: only the functions below touch this table.
alter table public.reports enable row level security;

-- Report something. Reporting the same thing twice while it's open just updates your note.
create or replace function public.report_item(what text, thing uuid, why text, details text default '')
returns void language plpgsql security definer set search_path = public as $$
declare tgt_owner uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to report something'; end if;
  tgt_owner := case what
    when 'post' then (select user_id from activity where activity.id = thing)
    when 'profile' then (select profiles.id from profiles where profiles.id = thing)
    when 'club' then (select clubs.owner from clubs where clubs.id = thing)
  end;
  if tgt_owner is null then raise exception 'That isn''t there any more'; end if;
  if tgt_owner = auth.uid() then raise exception 'You can''t report your own things'; end if;
  if (select count(*) from reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'You''ve sent a lot of reports today. Try again tomorrow.';
  end if;
  insert into reports (reporter, kind, target, target_owner, reason, note)
  values (auth.uid(), what, thing, tgt_owner, why, left(coalesce(details, ''), 300))
  on conflict (reporter, kind, target) where status = 'open'
  do update set reason = excluded.reason, note = excluded.note, created_at = now();
end $$;
revoke execute on function public.report_item(text, uuid, text, text) from public, anon;
grant execute on function public.report_item(text, uuid, text, text) to authenticated;

-- One row per reported thing, newest first, with what it is and every report about it.
create or replace function public.admin_reports(which text default 'open')
returns table (kind text, target uuid, owner_id uuid, owner_username text, summary text, detail text,
               still_there boolean, reports jsonb, latest timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  perform public.admin_check();
  return query
  with r as (
    select r.*, p.username as reporter_name
    from reports r left join profiles p on p.id = r.reporter
    where (which = 'all' or r.status = which)
  ), g as (
    select r.kind, r.target, max(r.target_owner::text)::uuid as owner_id,
           jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'note', r.note, 'by', r.reporter_name,
                                        'at', r.created_at, 'status', r.status) order by r.created_at desc) as reports,
           max(r.created_at) as latest
    from r group by r.kind, r.target
  )
  select g.kind, g.target, g.owner_id, op.username,
         case g.kind
           when 'post' then (select a.kind || ': ' || coalesce((select string_agg(x->>'title', ', ') from jsonb_array_elements(a.items) x), '') from activity a where a.id = g.target)
           when 'profile' then (select coalesce(nullif(p.display_name, ''), '@' || p.username) from profiles p where p.id = g.target)
           when 'club' then (select c.name from clubs c where c.id = g.target)
         end,
         case g.kind
           when 'post' then (select coalesce(a.extra->>'review', '') from activity a where a.id = g.target)
           when 'profile' then (select p.bio from profiles p where p.id = g.target)
           when 'club' then (select c.about from clubs c where c.id = g.target)
         end,
         case g.kind
           when 'post' then exists (select 1 from activity a where a.id = g.target)
           when 'profile' then exists (select 1 from profiles p where p.id = g.target)
           when 'club' then exists (select 1 from clubs c where c.id = g.target)
         end,
         g.reports, g.latest
  from g left join profiles op on op.id = g.owner_id
  order by g.latest desc
  limit 200;
end $$;
grant execute on function public.admin_reports(text) to authenticated;

-- Close every open report about one thing: 'resolved' (you acted) or 'dismissed' (nothing wrong).
create or replace function public.admin_close_reports(what text, thing uuid, outcome text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  if outcome not in ('resolved', 'dismissed') then raise exception 'Unknown outcome'; end if;
  update reports set status = outcome, handled_at = now(), handled_by = auth.uid()
  where kind = what and target = thing and status = 'open';
  perform public.admin_note(case outcome when 'resolved' then 'resolve reports' else 'dismiss reports' end, thing, what);
end $$;
grant execute on function public.admin_close_reports(text, uuid, text) to authenticated;

create or replace function public.admin_open_reports()
returns int language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return (select count(distinct (kind, target)) from reports where status = 'open');
end $$;
grant execute on function public.admin_open_reports() to authenticated;
