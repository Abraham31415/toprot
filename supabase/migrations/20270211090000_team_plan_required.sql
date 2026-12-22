-- A team needs the Team plan (Dec 22). Run in the Supabase SQL editor. Safe to run twice.
--
-- Until now a team with no Team plan got free starter limits (1 paid seat, 2 guests, 3 projects, 50 MB). From now on a new team can do
-- nothing beyond its owner until its Team plan is active: no guests, no projects, no documents. Teams that already exist keep the
-- starter limits, so nothing anyone has stops working. Nothing is deleted.

alter table public.teams add column if not exists starter_allowed boolean not null default false;
comment on column public.teams.starter_allowed is 'True for teams created before the Team plan became required (Dec 22 2026): they keep the free starter limits.';
do $$
begin
  if not exists (select 1 from public.team_limits where plan_key = 'unpaid') then
    update public.teams set starter_allowed = true where created_at < now();
  end if;
end $$;

alter table public.team_limits drop constraint if exists team_limits_plan_key_check;
alter table public.team_limits add constraint team_limits_plan_key_check check (plan_key in ('unsubscribed', 'team', 'unpaid'));
insert into public.team_limits values
  ('unpaid', 'max_paid_seats', 1), ('unpaid', 'max_guests', 0), ('unpaid', 'max_projects', 0), ('unpaid', 'max_storage_mb', 0)
on conflict (plan_key, limit_key) do nothing;

create or replace function public.team_entitlements(p_team uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare s public.team_subscriptions%rowtype; v_starter boolean; v_state text := 'unsubscribed'; v_key text; v_paid int; v_guests int; v_projects int; v_storage int;
begin
  select * into s from public.team_subscriptions where team_id = p_team;
  if found then
    if s.status = 'active' and s.current_period_end > now() then v_state := 'active';
    elsif s.status = 'past_due' and s.grace_until is not null and s.grace_until > now() then v_state := 'active'; -- grace period after a failed renewal
    elsif s.status in ('active', 'past_due') then v_state := 'lapsed';
    else v_state := 'unsubscribed'; end if;
  end if;
  select starter_allowed into v_starter from public.teams where id = p_team;
  -- Teams created before Dec 22 2026 keep the free starter limits; newer teams can do nothing beyond the owner until the Team plan is active.
  v_key := case when v_state = 'active' then 'team' when coalesce(v_starter, false) then 'unsubscribed' else 'unpaid' end;
  select value into v_paid from public.team_limits where plan_key = v_key and limit_key = 'max_paid_seats';
  select value into v_guests from public.team_limits where plan_key = v_key and limit_key = 'max_guests';
  select value into v_projects from public.team_limits where plan_key = v_key and limit_key = 'max_projects';
  select value into v_storage from public.team_limits where plan_key = v_key and limit_key = 'max_storage_mb';
  if v_state = 'active' then v_paid := s.paid_seats; end if;
  return jsonb_build_object('state', v_state, 'max_paid_seats', coalesce(v_paid, 0), 'max_guests', coalesce(v_guests, 0), 'max_projects', coalesce(v_projects, 0), 'max_storage_mb', coalesce(v_storage, 0),
    'status', s.status, 'period_end', s.current_period_end, 'cancel_at_period_end', coalesce(s.cancel_at_period_end, false), 'grace_until', s.grace_until, 'next_paid_seats', s.next_paid_seats,
    'seat_sync_pending', coalesce(s.provider_seat_sync_pending, false), 'needs_plan', v_key = 'unpaid');
end $$;
