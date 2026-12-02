-- Safe to run again.
-- Lets people delete their own account from Account → Delete my account.
-- Everything tied to the account goes with it (library, profile, friends,
-- posts, clubs they own, loans, gifts), because those tables cascade from
-- auth.users. Admin accounts can't delete themselves this way.

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  if to_regclass('public.admins') is not null and exists (select 1 from public.admins where user_id = me) then
    raise exception 'Admin accounts can''t be deleted here';
  end if;
  delete from auth.users where id = me;
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
