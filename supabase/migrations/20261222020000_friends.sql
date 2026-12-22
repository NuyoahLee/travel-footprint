-- 昵称全局唯一（忽略大小写和首尾空格），用户搜索昵称时才能唯一定位。
create unique index if not exists profiles_nickname_unique_idx
  on public.profiles (lower(btrim(nickname)));

-- 好友关系：
-- user_low / user_high 是按 UUID 排序后的两个参与者，保证 A-B 只存在一条关系；
-- requested_by 记录谁发起的申请，status 为 pending 或 accepted。
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  user_low uuid not null references public.profiles(id) on delete cascade,
  user_high uuid not null references public.profiles(id) on delete cascade,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendships_pair_order check (user_low < user_high),
  constraint friendships_requester_participant
    check (requested_by = user_low or requested_by = user_high),
  constraint friendships_unique_pair unique (user_low, user_high)
);

create index if not exists friendships_user_high_idx
  on public.friendships (user_high);

alter table public.friendships enable row level security;

drop policy if exists friendships_select_participant on public.friendships;
drop policy if exists friendships_insert_participant on public.friendships;
drop policy if exists friendships_update_participant on public.friendships;
drop policy if exists friendships_delete_participant on public.friendships;

create policy friendships_select_participant on public.friendships
  for select using (
    auth.uid() = user_low or auth.uid() = user_high
  );

create policy friendships_insert_participant on public.friendships
  for insert with check (
    auth.uid() = requested_by
    and status = 'pending'
    and (auth.uid() = user_low or auth.uid() = user_high)
  );

create policy friendships_update_participant on public.friendships
  for update using (
    auth.uid() = user_low or auth.uid() = user_high
  ) with check (
    auth.uid() = user_low or auth.uid() = user_high
  );

create policy friendships_delete_participant on public.friendships
  for delete using (
    auth.uid() = user_low or auth.uid() = user_high
  );

grant select, insert, update, delete on public.friendships to authenticated;

-- 注册时检查昵称是否可用；函数只返回布尔值。
create or replace function public.nickname_available(p_nickname text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    length(btrim(coalesce(p_nickname, ''))) > 0
    and not exists (
      select 1
      from public.profiles
      where lower(btrim(nickname)) = lower(btrim(coalesce(p_nickname, '')))
    );
$$;

-- 按昵称模糊搜索用户，只返回 id 和昵称，不暴露邮箱。
create or replace function public.search_profiles(p_search text)
returns table (id uuid, nickname text)
language sql
stable
security definer
set search_path = public
as $$
  with q as (
    select lower(btrim(left(coalesce(p_search, ''), 30))) as term
  )
  select p.id, p.nickname
  from public.profiles p
  cross join q
  where auth.uid() is not null
    and p.id <> auth.uid()
    and length(q.term) > 0
    and strpos(lower(p.nickname), q.term) > 0
  order by (lower(p.nickname) = q.term) desc, p.nickname
  limit 20;
$$;

-- 返回当前用户的好友、收到的申请和发出的申请。
create or replace function public.list_friendships()
returns table (
  friendship_id uuid,
  other_id uuid,
  other_nickname text,
  status text,
  direction text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select
    f.id,
    p.id,
    p.nickname,
    f.status,
    case
      when f.status = 'accepted' then 'accepted'
      when f.requested_by = auth.uid() then 'outgoing'
      else 'incoming'
    end,
    f.created_at
  from public.friendships f
  join public.profiles p
    on p.id = case
      when f.user_low = auth.uid() then f.user_high
      else f.user_low
    end
  where auth.uid() is not null
    and (f.user_low = auth.uid() or f.user_high = auth.uid())
  order by
    case when f.status = 'pending' then 0 else 1 end,
    f.created_at desc;
$$;

-- 发送好友申请。如果对方已经向自己发过申请，则直接互相成为好友。
create or replace function public.send_friend_request(p_target_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  low uuid;
  high uuid;
  existing public.friendships%rowtype;
begin
  if me is null then
    raise exception '请先登录。';
  end if;
  if p_target_id is null or p_target_id = me then
    raise exception '不能添加自己为好友。';
  end if;
  if not exists (select 1 from public.profiles where id = p_target_id) then
    raise exception '没有找到这个用户。';
  end if;

  low := case when me < p_target_id then me else p_target_id end;
  high := case when me < p_target_id then p_target_id else me end;

  select * into existing
  from public.friendships
  where user_low = low and user_high = high
  for update;

  if found then
    if existing.status = 'accepted' then
      return 'accepted';
    end if;
    if existing.requested_by = me then
      return 'pending';
    end if;
    update public.friendships
    set status = 'accepted', updated_at = now()
    where id = existing.id;
    return 'accepted';
  end if;

  insert into public.friendships (user_low, user_high, requested_by, status)
  values (low, high, me, 'pending');
  return 'pending';
end;
$$;

-- 只有收到申请的对方可以同意；同意后关系变为 accepted。
create or replace function public.accept_friend_request(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  friendship public.friendships%rowtype;
begin
  if me is null then
    raise exception '请先登录。';
  end if;
  select * into friendship
  from public.friendships
  where id = p_friendship_id
  for update;
  if not found then
    raise exception '好友申请不存在。';
  end if;
  if me <> friendship.user_low and me <> friendship.user_high then
    raise exception '无权处理这个好友申请。';
  end if;
  if friendship.requested_by = me then
    raise exception '不能接受自己发送的申请。';
  end if;
  if friendship.status <> 'pending' then
    raise exception '好友申请已经处理过了。';
  end if;
  update public.friendships
  set status = 'accepted', updated_at = now()
  where id = friendship.id;
end;
$$;

revoke all on function public.nickname_available(text) from public;
revoke all on function public.search_profiles(text) from public;
revoke all on function public.list_friendships() from public;
revoke all on function public.send_friend_request(uuid) from public;
revoke all on function public.accept_friend_request(uuid) from public;

grant execute on function public.nickname_available(text) to authenticated;
grant execute on function public.search_profiles(text) to authenticated;
grant execute on function public.list_friendships() to authenticated;
grant execute on function public.send_friend_request(uuid) to authenticated;
grant execute on function public.accept_friend_request(uuid) to authenticated;
