-- HP-039: trigger-only functions are not part of the API.
--
-- The Supabase advisor flagged public.handle_new_user() (SECURITY DEFINER)
-- as executable by anon and authenticated through /rest/v1/rpc. Called that
-- way it fails (a trigger function cannot run outside a trigger), but it is
-- still a privileged entry point the browser has no reason to reach.
-- set_updated_at() is the same: trigger-only, granted by Supabase's default
-- privileges.
--
-- PostgreSQL checks EXECUTE on a trigger function only when the trigger is
-- created, never when it fires, so revoking it from the API roles does not
-- affect sign-up (on_auth_user_created) or any updated_at trigger. Both
-- functions keep search_path = '' (set in 20260914000700 and 20260913000100).
--
-- Rollback: grant execute on function public.handle_new_user(),
-- public.set_updated_at() to anon, authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
