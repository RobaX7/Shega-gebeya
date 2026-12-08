-- Give an account a verified badge an admin can switch on.
--
-- The admin panel's Verify button writes profiles.verified_at, and
-- public.profile_is_verified() (20261204030000) already reads that column: when
-- it exists and is not null the account is verified, otherwise the two official
-- usernames stay verified. The column itself was never created, so the button
-- failed with "Could not find the 'verified_at' column of 'profiles' in the
-- schema cache". This adds it. Idempotent, so it is safe to run more than once.

alter table public.profiles
  add column if not exists verified_at timestamptz;

comment on column public.profiles.verified_at is
  'When an admin verified this account; null means not verified. Read by public.profile_is_verified().';

-- PostgREST caches the table shape, so a column added by hand is invisible to
-- the API until it reloads. Harmless when the cache is already fresh.
notify pgrst, 'reload schema';
