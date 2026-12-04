-- Run once in the SQL Editor of a dedicated Supabase project (PostgreSQL).
begin;

create schema meal_private;
revoke all on schema meal_private from public, anon, authenticated;
grant usage on schema meal_private to authenticated;

create table public.meal_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 60),
  is_admin boolean not null default false,
  is_active boolean not null default true
);

create table public.meal_bookings (
  user_id uuid not null references public.meal_profiles(user_id) on delete restrict,
  meal_date date not null,
  canteen text not null check (canteen in ('huashan', 'shiling')),
  primary key (user_id, meal_date)
);

create index meal_bookings_date_idx on public.meal_bookings (meal_date, user_id);

alter table public.meal_profiles enable row level security;
alter table public.meal_bookings enable row level security;
revoke all on public.meal_profiles, public.meal_bookings from public, anon, authenticated;
grant select on public.meal_profiles, public.meal_bookings to authenticated;

-- Kept in a non-exposed schema; avoids a recursive policy on the profiles table.
create function meal_private.is_meal_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.meal_profiles
    where user_id = (select auth.uid()) and is_active and is_admin
  );
$$;

create function meal_private.is_meal_member()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.meal_profiles
    where user_id = (select auth.uid()) and is_active
  );
$$;

revoke execute on function meal_private.is_meal_admin(), meal_private.is_meal_member() from public, anon, authenticated;
grant execute on function meal_private.is_meal_admin(), meal_private.is_meal_member() to authenticated;

create policy meal_profiles_read on public.meal_profiles for select to authenticated
  using ((user_id = (select auth.uid()) and is_active) or (select meal_private.is_meal_admin()));

create policy meal_bookings_read on public.meal_bookings for select to authenticated
  using ((select meal_private.is_meal_admin()) or
    (user_id = (select auth.uid()) and (select meal_private.is_meal_member())));

-- Employees can only change their own booking. Null canteen cancels the booking.
-- Date window and the one-meal rule are enforced in the database, not the browser.
create function public.set_meal(p_date date, p_canteen text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  employee_id uuid := auth.uid();
  local_today date := (statement_timestamp() at time zone 'Asia/Shanghai')::date;
begin
  if employee_id is null or not meal_private.is_meal_member() then
    raise exception '该账号未开通报餐权限' using errcode = '42501';
  end if;
  if p_date is null or p_date < local_today or p_date > local_today + 90 then
    raise exception '只能修改今天至未来 90 天内的报餐' using errcode = '22023';
  end if;
  if p_canteen is null then
    delete from public.meal_bookings where user_id = employee_id and meal_date = p_date;
  elsif p_canteen in ('huashan', 'shiling') then
    insert into public.meal_bookings (user_id, meal_date, canteen)
    values (employee_id, p_date, p_canteen)
    on conflict (user_id, meal_date) do update set canteen = excluded.canteen;
  else
    raise exception '无效的饭堂' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.set_meal(date, text) from public, anon, authenticated;
grant execute on function public.set_meal(date, text) to authenticated;

-- A single snapshot for both canteens; no pagination drift or API row truncation.
create function public.meal_month_report(p_month date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not meal_private.is_meal_admin() then
    raise exception '仅管理员可查看结算' using errcode = '42501';
  end if;
  if p_month is null or extract(day from p_month) <> 1
     or p_month < date '2000-01-01' or p_month >= date '2100-01-01' then
    raise exception '请选择有效的结算月份' using errcode = '22023';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('meal_date', b.meal_date, 'canteen', b.canteen,
      'display_name', p.display_name) order by b.meal_date, b.user_id), '[]'::jsonb)
    from public.meal_bookings b join public.meal_profiles p on p.user_id = b.user_id
    where b.meal_date >= p_month and b.meal_date < (p_month + interval '1 month')::date
  );
end;
$$;

revoke execute on function public.meal_month_report(date) from public, anon, authenticated;
grant execute on function public.meal_month_report(date) to authenticated;

commit;
