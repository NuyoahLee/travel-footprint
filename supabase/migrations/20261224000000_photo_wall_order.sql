-- 照片墙卡片顺序（每个账号自己的足迹在照片墙中的展示顺序）。
-- 为空时回退到原来的按旅行日期排序；拖动后保存为 0..n-1。
alter table public.footprints
  add column if not exists wall_order integer;

create index if not exists footprints_user_wall_order_idx
  on public.footprints (user_id, wall_order);

create or replace function public.set_footprint_wall_order(p_ids bigint[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  valid_count integer;
begin
  if me is null then
    raise exception '请先登录。';
  end if;
  if p_ids is null then
    return;
  end if;

  select count(*)
  into valid_count
  from public.footprints
  where user_id = me
    and id = any(p_ids);

  if valid_count <> cardinality(p_ids) then
    raise exception '足迹列表已经变化，请刷新后重试。';
  end if;

  update public.footprints f
  set wall_order = ord.position - 1
  from unnest(p_ids) with ordinality as ord(id, position)
  where f.id = ord.id
    and f.user_id = me;
end;
$$;

revoke all on function public.set_footprint_wall_order(bigint[]) from public;
grant execute on function public.set_footprint_wall_order(bigint[]) to authenticated;
