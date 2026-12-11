-- 全站匿名使用統計：只存「哪一天、哪一類動作、哪個項目、幾次」，不存 IP、帳號或任何個人資料。
-- 前端用 record_usage() 一次送一批事件；熱門追蹤排名用 top_tracked()（公開）；
-- 管理者報表用 owner_usage_report()（只有 teacher_access.can_manage_accounts 可呼叫）。
begin;

create table if not exists public.usage_counters (
  day date not null,
  kind text not null,
  key text not null,
  n integer not null default 0,
  primary key (day, kind, key)
);
alter table public.usage_counters enable row level security;
create index if not exists usage_counters_kind_key on public.usage_counters (kind, key);

-- 防灌票：以「IP + 當日 + 私密鹽」雜湊後計次，只留兩天；原始 IP 不保存。
create table if not exists public.usage_rate (
  day date not null,
  client text not null,
  n integer not null default 0,
  tracks integer not null default 0,
  primary key (day, client)
);
alter table public.usage_rate enable row level security;

create table if not exists public.usage_salt (id boolean primary key default true check (id), value text not null);
alter table public.usage_salt enable row level security;
insert into public.usage_salt(value) values (encode(extensions.gen_random_bytes(24), 'hex')) on conflict do nothing;

create or replace function public.record_usage(p_events jsonb)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Taipei')::date;
  headers json := nullif(current_setting('request.headers', true), '')::json;
  ip text := coalesce(headers->>'cf-connecting-ip', split_part(headers->>'x-forwarded-for', ',', 1), 'unknown');
  v_client text;
  used integer; tracked integer;
  item jsonb; k text; v text; accepted integer := 0;
begin
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then return 0; end if;
  if jsonb_array_length(p_events) > 40 then p_events := (select jsonb_agg(e) from (select e from jsonb_array_elements(p_events) e limit 40) x); end if;
  v_client := md5(trim(ip) || today::text || (select value from public.usage_salt));
  select r.n, r.tracks into used, tracked from public.usage_rate r where r.day = today and r.client = v_client;
  used := coalesce(used, 0); tracked := coalesce(tracked, 0);
  if used >= 800 then return 0; end if;
  for item in select * from jsonb_array_elements(p_events) loop
    k := item->>0; v := item->>1;
    continue when k is null or v is null;
    continue when k not in ('view', 'detail-open', 'track-add', 'track-remove', 'filter', 'placement-filter', 'feature');
    continue when length(v) not between 1 and 120 or v ~ '[<>"\\[:cntrl:]]';
    if k in ('track-add', 'track-remove') then
      continue when tracked >= 60;
      tracked := tracked + 1;
    end if;
    exit when used + accepted >= 800;
    insert into public.usage_counters(day, kind, key, n) values (today, k, v, 1)
      on conflict (day, kind, key) do update set n = public.usage_counters.n + 1;
    accepted := accepted + 1;
  end loop;
  insert into public.usage_rate(day, client, n, tracks) values (today, v_client, accepted, tracked)
    on conflict (day, client) do update set n = public.usage_rate.n + excluded.n, tracks = excluded.tracks;
  if random() < 0.02 then delete from public.usage_rate where day < today - 1; end if;
  return accepted;
end;
$$;
revoke all on function public.record_usage(jsonb) from public;
grant execute on function public.record_usage(jsonb) to anon, authenticated;

-- 公開的熱門追蹤排名：加入追蹤減掉移除（不低於 0），只回傳「學校|學系」與次數。
create or replace function public.top_tracked(p_limit integer default 20)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', key, 'n', n) order by n desc, key), '[]'::jsonb)
  from (
    select key, sum(case when kind = 'track-add' then n else -n end)::integer as n
    from public.usage_counters
    where kind in ('track-add', 'track-remove')
    group by key
    having sum(case when kind = 'track-add' then n else -n end) > 0
    order by 2 desc, key
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
  ) t;
$$;
revoke all on function public.top_tracked(integer) from public;
grant execute on function public.top_tracked(integer) to anon, authenticated;

-- 管理者報表：期間內各類動作的總數、每日數量，以及每一類的前 200 名項目。
create or replace function public.owner_usage_report(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.teacher_access t where t.id = auth.uid() and t.active and t.can_manage_accounts) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  with c as (
    select * from public.usage_counters where day between coalesce(p_from, '2000-01-01') and coalesce(p_to, '2999-12-31')
  )
  select jsonb_build_object(
    'generated_at', now(),
    'first_day', (select min(day) from public.usage_counters),
    'totals', coalesce((select jsonb_object_agg(kind, total) from (select kind, sum(n) as total from c group by kind) x), '{}'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'kind', kind, 'n', total) order by day, kind)
      from (select day, kind, sum(n) as total from c group by day, kind) y), '[]'::jsonb),
    'top', coalesce((select jsonb_object_agg(kind, items) from (
      select kind, jsonb_agg(jsonb_build_object('key', key, 'n', total) order by total desc, key) as items
      from (select kind, key, sum(n) as total, row_number() over (partition by kind order by sum(n) desc, key) as rn from c group by kind, key) z
      where rn <= 200 group by kind) w), '{}'::jsonb)
  ) into result;
  return result;
end;
$$;
revoke all on function public.owner_usage_report(date, date) from public, anon;
grant execute on function public.owner_usage_report(date, date) to authenticated;

-- 回補：啟用前登入學生已經加入／移除的追蹤，依當天日期算進熱門追蹤。只在表還是空的時候做一次。
do $$ begin
  if not exists(select 1 from public.usage_counters where kind in ('track-add', 'track-remove')) then
    insert into public.usage_counters(day, kind, key, n)
    select (added_at at time zone 'Asia/Taipei')::date, 'track-add', school_name || '|' || department_name, count(*)
    from public.tracking_items where school_name <> '' and department_name <> ''
    group by 1, 3;
    insert into public.usage_counters(day, kind, key, n)
    select (removed_at at time zone 'Asia/Taipei')::date, 'track-remove', school_name || '|' || department_name, count(*)
    from public.tracking_items where removed_at is not null and school_name <> '' and department_name <> ''
    group by 1, 3;
  end if;
end $$;

commit;
