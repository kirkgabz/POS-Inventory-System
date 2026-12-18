-- 015: Colour theme preference per user
-- Each person picks their own POS colour theme (ids live in src/lib/theme.ts).
-- null = the default theme. Users can already update their own profile row
-- ("profiles: update self or admin"), and guard_profile_update only blocks
-- role / permission / email changes, so no new policy is needed.

alter table public.profiles
  add column if not exists theme text;

alter table public.profiles
  drop constraint if exists profiles_theme_format;
alter table public.profiles
  add constraint profiles_theme_format
  check (theme is null or theme ~ '^[a-z0-9-]{1,40}$');
