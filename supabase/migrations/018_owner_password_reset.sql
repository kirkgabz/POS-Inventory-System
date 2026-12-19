-- =====================================================================
--  018 — Store owner resets a password (no email needed)
--
--  • admin_reset_password(): a store owner sets a temporary password for
--    someone else. Their open sign-ins are ended, and they must choose a
--    new password the next time they sign in.
--  • password_changed(): called after choosing the new password.
--  Run once in Supabase → SQL Editor (after 017).
-- =====================================================================

alter table public.profiles add column if not exists must_change_password boolean not null default false;

create or replace function public.admin_reset_password(p_user uuid, p_password text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_target profiles%rowtype;
begin
  if not public.is_admin() then raise exception 'TB_NOT_OWNER: Only a store owner can reset passwords.'; end if;
  if p_user = auth.uid() then raise exception 'TB_SELF: Change your own password from the sign-in page instead.'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'TB_SHORT: Use at least 8 characters.'; end if;
  select * into v_target from profiles where id = p_user;
  if not found then raise exception 'TB_NO_USER: That account no longer exists.'; end if;

  update auth.users
     set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user;

  -- sign them out everywhere (refresh tokens go with their sessions)
  delete from auth.sessions where user_id = p_user;

  update profiles set must_change_password = true where id = p_user;
end $$;
revoke all on function public.admin_reset_password(uuid, text) from public, anon;
grant execute on function public.admin_reset_password(uuid, text) to authenticated;

create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update profiles set must_change_password = false where id = auth.uid();
$$;
revoke all on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;

notify pgrst, 'reload schema';
