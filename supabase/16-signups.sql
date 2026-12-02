-- Safe to run again. Needs 13-admin.sql.
-- Who can make a Stacks account: everyone ('open'), only people with an invite
-- code ('invite'), or nobody ('closed'). Set it on the admin page, Sign-ups tab.
-- The database itself refuses new accounts that don't qualify, so the setting
-- can't be dodged by skipping the app.
--
-- While sign-ups are closed or invite-only, adding a user by hand in the Supabase
-- dashboard is refused too. Switch to Open for a moment, add them, switch back.

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;

create table if not exists public.invite_codes (
  code text primary key check (code ~ '^[A-Z0-9]{4,20}$'),
  note text not null default '' check (char_length(note) <= 80),
  max_uses int check (max_uses is null or max_uses > 0),
  uses int not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
-- No policies on either table: only the functions below use them.

create or replace function public.signup_mode()
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select value #>> '{}' from site_settings where key = 'signup_mode'), 'open');
$$;
grant execute on function public.signup_mode() to anon, authenticated;

create or replace function public.invite_ok(c text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from invite_codes
    where code = upper(trim(c)) and active
      and (max_uses is null or uses < max_uses)
      and (expires_at is null or expires_at > now())
  );
$$;
revoke execute on function public.invite_ok(text) from public, anon, authenticated;
-- The sign-up form checks a code before sending it, so people get a clear message.
create or replace function public.check_invite(c text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.invite_ok(c);
$$;
grant execute on function public.check_invite(text) to anon, authenticated;

-- Runs for every new account, however it's made.
create or replace function public.gate_signup()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m text := public.signup_mode();
  c text := upper(trim(coalesce(new.raw_user_meta_data->>'invite_code', '')));
begin
  if m = 'closed' then
    raise exception 'Sign-ups are closed' using errcode = 'P0001';
  elsif m = 'invite' then
    if not public.invite_ok(c) then
      raise exception 'Invite code not valid' using errcode = 'P0001';
    end if;
    update invite_codes set uses = uses + 1 where code = c;
  end if;
  return new;
end $$;
revoke execute on function public.gate_signup() from public, anon, authenticated;
drop trigger if exists gate_signup on auth.users;
create trigger gate_signup before insert on auth.users
for each row execute function public.gate_signup();

-- Admin page.
create or replace function public.admin_signups()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'mode', public.signup_mode(),
    'codes', coalesce((
      select jsonb_agg(jsonb_build_object('code', code, 'note', note, 'max_uses', max_uses, 'uses', uses,
                                          'expires_at', expires_at, 'active', active, 'created_at', created_at)
                       order by created_at desc)
      from invite_codes), '[]'::jsonb)
  );
end $$;
grant execute on function public.admin_signups() to authenticated;

create or replace function public.admin_set_signup_mode(m text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  if m not in ('open', 'invite', 'closed') then raise exception 'Unknown mode'; end if;
  insert into site_settings (key, value) values ('signup_mode', to_jsonb(m))
  on conflict (key) do update set value = excluded.value, updated_at = now();
  perform public.admin_note('sign-ups ' || m, null, '');
end $$;
grant execute on function public.admin_set_signup_mode(text) to authenticated;

create or replace function public.admin_create_invite(note text default '', max_uses int default null, days int default null)
returns text language plpgsql security definer set search_path = public as $$
declare c text;
begin
  perform public.admin_check();
  loop
    -- 8 characters without look-alikes (no 0/O, 1/I/L).
    select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
      into c from generate_series(1, 8);
    exit when not exists (select 1 from invite_codes where code = c);
  end loop;
  insert into invite_codes (code, note, max_uses, expires_at, created_by)
  values (c, left(coalesce(admin_create_invite.note, ''), 80), admin_create_invite.max_uses,
          case when days > 0 then now() + make_interval(days => days) end, auth.uid());
  perform public.admin_note('create invite', null, c);
  return c;
end $$;
grant execute on function public.admin_create_invite(text, int, int) to authenticated;

create or replace function public.admin_disable_invite(c text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update invite_codes set active = false where code = upper(trim(c));
  perform public.admin_note('disable invite', null, upper(trim(c)));
end $$;
grant execute on function public.admin_disable_invite(text) to authenticated;
