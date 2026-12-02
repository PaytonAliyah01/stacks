-- Safe to run again.
-- Admin page (#admin). Only accounts listed in public.admins can use any of
-- these functions; everyone else gets "not allowed", whatever the page shows.
--
-- The admin is its own account (username "admin"), not your normal Stacks account.
-- After running this file:
--   1. Supabase dashboard → Authentication → Users → Add user → Create new user.
--      Email: admin@stacks-admin.example   Password: one you choose
--      Tick "Auto Confirm User". (That address never receives mail; it only
--      lets the admin page sign in with the username "admin".)
--   2. Run this line here in the SQL Editor:
--        insert into public.admins (user_id) select id from auth.users where email = 'admin@stacks-admin.example' on conflict do nothing;
--   3. Open the site with #admin on the end and sign in as admin.
-- To change the password later: Authentication → Users → that user → Send/Reset or update password.

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade,
  added_at timestamptz not null default now()
);
-- No policies: nobody can read or change this table from the app.
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from admins where user_id = auth.uid());
$$;
grant execute on function public.is_admin() to authenticated;

create or replace function public.admin_check()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
end $$;
revoke execute on function public.admin_check() from public, anon, authenticated;

-- Moderation log, so you can see what was changed and when.
create table if not exists public.admin_log (
  id bigint generated always as identity primary key,
  admin uuid references auth.users on delete set null,
  action text not null,
  target uuid,
  detail text not null default '',
  created_at timestamptz not null default now()
);
alter table public.admin_log enable row level security;

create or replace function public.admin_note(act text, tgt uuid, info text)
returns void language sql security definer set search_path = public as $$
  insert into admin_log (admin, action, target, detail) values (auth.uid(), act, tgt, coalesce(info, ''));
$$;
revoke execute on function public.admin_note(text, uuid, text) from public, anon, authenticated;

-- Overview numbers.
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'users', (select count(*) from auth.users where id not in (select user_id from public.admins)),
    'new_7d', (select count(*) from auth.users where created_at > now() - interval '7 days' and id not in (select user_id from public.admins)),
    'new_30d', (select count(*) from auth.users where created_at > now() - interval '30 days' and id not in (select user_id from public.admins)),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days' and id not in (select user_id from public.admins)),
    'active_sync_7d', (select count(distinct user_id) from public.items where updated_at > now() - interval '7 days'),
    'profiles', (select count(*) from public.profiles),
    'books', (select count(*) from public.items where store = 'books' and not deleted and coalesce(data->>'kind', 'book') = 'book'),
    'music', (select count(*) from public.items where store = 'books' and not deleted and data->>'kind' in ('vinyl', 'cd')),
    'readings', (select count(*) from public.items where store = 'readings' and not deleted),
    'posts', (select count(*) from public.activity),
    'friendships', (select count(*) from public.friendships where status = 'accepted'),
    'clubs', (select count(*) from public.clubs),
    'signups', (
      select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'n', n) order by d), '[]'::jsonb)
      from (
        select g as d, (select count(*) from auth.users u where u.created_at::date = g::date) as n
        from generate_series(current_date - 29, current_date, interval '1 day') g
      ) s
    )
  );
end $$;
grant execute on function public.admin_overview() to authenticated;

-- Everyone who has signed up.
create or replace function public.admin_users()
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz,
               username text, display_name text, avatar_url text, avatar_color text, bio text, visibility text,
               books int, music int, last_sync timestamptz, is_admin boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.admin_check();
  return query
  select u.id, u.email::text, u.created_at, u.last_sign_in_at, u.banned_until,
         p.username, p.display_name, p.avatar_url, p.avatar_color, p.bio, p.visibility,
         (select count(*) from public.items i where i.user_id = u.id and i.store = 'books' and not i.deleted and coalesce(i.data->>'kind', 'book') = 'book')::int,
         (select count(*) from public.items i where i.user_id = u.id and i.store = 'books' and not i.deleted and i.data->>'kind' in ('vinyl', 'cd'))::int,
         (select max(i.updated_at) from public.items i where i.user_id = u.id),
         exists (select 1 from public.admins a where a.user_id = u.id)
  from auth.users u left join public.profiles p on p.id = u.id
  order by u.created_at desc;
end $$;
grant execute on function public.admin_users() to authenticated;

-- Latest feed posts and clubs, to check on.
create or replace function public.admin_posts(max_rows int default 50)
returns table (id uuid, user_id uuid, username text, kind text, items jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return query
  select a.id, a.user_id, p.username, a.kind, a.items, a.created_at
  from activity a left join profiles p on p.id = a.user_id
  order by a.created_at desc limit least(max_rows, 200);
end $$;
grant execute on function public.admin_posts(int) to authenticated;

create or replace function public.admin_clubs()
returns table (id uuid, owner uuid, username text, name text, about text, members int, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return query
  select c.id, c.owner, p.username, c.name, c.about,
         (select count(*) from club_members m where m.club_id = c.id and m.status = 'joined')::int + 1,
         c.created_at
  from clubs c left join profiles p on p.id = c.owner
  order by c.created_at desc;
end $$;
grant execute on function public.admin_clubs() to authenticated;

create or replace function public.admin_log_recent()
returns table (id bigint, admin_name text, action text, target uuid, detail text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return query
  select l.id, p.username, l.action, l.target, l.detail, l.created_at
  from admin_log l left join profiles p on p.id = l.admin
  order by l.created_at desc limit 100;
end $$;
grant execute on function public.admin_log_recent() to authenticated;

-- Moderation.
create or replace function public.admin_remove_post(post uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  delete from activity where id = post;
  perform public.admin_note('remove post', post, '');
end $$;
grant execute on function public.admin_remove_post(uuid) to authenticated;

create or replace function public.admin_remove_club(club uuid)
returns void language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform public.admin_check();
  delete from clubs where id = club returning name into n;
  perform public.admin_note('remove club', club, n);
end $$;
grant execute on function public.admin_remove_club(uuid) to authenticated;

-- Clears what someone shows on their profile (name, bio, picture). Their library is untouched.
create or replace function public.admin_reset_profile(who uuid)
returns void language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform public.admin_check();
  update profiles set display_name = '', bio = '', avatar_url = null where id = who returning username into n;
  perform public.admin_note('reset profile', who, n);
end $$;
grant execute on function public.admin_reset_profile(uuid) to authenticated;

-- Stops someone signing in for a number of days (0 lifts it).
create or replace function public.admin_suspend(who uuid, days int)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  perform public.admin_check();
  if who = auth.uid() then raise exception 'You can''t suspend yourself'; end if;
  update auth.users set banned_until = case when days > 0 then now() + make_interval(days => days) end where id = who;
  -- Sign them out everywhere now, not just when their session runs out.
  if days > 0 then delete from auth.sessions where user_id = who; end if;
  perform public.admin_note(case when days > 0 then 'suspend' else 'unsuspend' end, who, case when days > 0 then days || ' days' else '' end);
end $$;
grant execute on function public.admin_suspend(uuid, int) to authenticated;

-- Deletes an account and everything in it. Can't be undone.
create or replace function public.admin_delete_user(who uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
declare n text;
begin
  perform public.admin_check();
  if who = auth.uid() then raise exception 'You can''t delete your own account here'; end if;
  if exists (select 1 from admins where user_id = who) then raise exception 'Remove them as an admin first'; end if;
  select coalesce(p.username, u.email) into n from auth.users u left join profiles p on p.id = u.id where u.id = who;
  delete from auth.users where id = who;
  perform public.admin_note('delete account', who, n);
end $$;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- Announcements: one banner at a time, shown to everyone at the top of the app.
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  message text not null check (char_length(message) between 1 and 280),
  link text check (link is null or link ~ '^https?://'),
  tone text not null default 'info' check (tone in ('info', 'new', 'warning')),
  active boolean not null default true,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;
drop policy if exists "anyone sees the live announcement" on public.announcements;
create policy "anyone sees the live announcement" on public.announcements for select
  to anon, authenticated using (active);

create or replace function public.admin_announce(msg text, url text default null, kind text default 'info')
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  perform public.admin_check();
  update announcements set active = false where active;
  insert into announcements (message, link, tone, created_by)
  values (trim(msg), nullif(trim(coalesce(url, '')), ''), kind, auth.uid()) returning id into nid;
  perform public.admin_note('announce', nid, trim(msg));
  return nid;
end $$;
grant execute on function public.admin_announce(text, text, text) to authenticated;

create or replace function public.admin_clear_announcement()
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update announcements set active = false where active;
  perform public.admin_note('clear announcement', null, '');
end $$;
grant execute on function public.admin_clear_announcement() to authenticated;
