-- HP-056: a platform-wide monthly ceiling for paid provider calls.
--
-- Per-user plan limits bound one person's use. They do not bound the bill,
-- which grows with the number of users. The app adds a platform ceiling
-- (configurable, with a conservative default) and reads the platform total
-- through this one aggregate instead of paging through usage_records.
--
-- "This month" is every usage period that contains today (UTC). Periods are
-- calendar months in each user's timezone, so the total can include up to a
-- day of the previous month for users west of UTC. That errs toward counting
-- more, which is the safe direction for a cost ceiling.
--
-- Rollback: drop function public.platform_usage_this_month(text);

create or replace function public.platform_usage_this_month(p_feature text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(quantity), 0)::bigint
    from public.usage_records
   where feature_key = p_feature
     and period_start <= (now() at time zone 'utc')::date
     and period_end   >= (now() at time zone 'utc')::date;
$$;
revoke all on function public.platform_usage_this_month(text) from public, anon, authenticated;
grant execute on function public.platform_usage_this_month(text) to service_role;
