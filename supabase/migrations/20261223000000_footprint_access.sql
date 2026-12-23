-- 账号级足迹访问模式：
-- all_friends      所有 accepted 好友都可以查看「好友可见」的足迹
-- selected_friends 只有白名单里的 accepted 好友可以查看
-- private          任何好友都不能查看我的足迹
alter table public.profiles
  add column if not exists footprint_access text not null default 'all_friends';

alter table public.profiles
  drop constraint if exists profiles_footprint_access_check;
alter table public.profiles
  add constraint profiles_footprint_access_check
  check (footprint_access in ('all_friends', 'selected_friends', 'private'));

-- “部分好友可见”时允许查看我足迹的好友白名单。
create table if not exists public.profile_footprint_viewers (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, viewer_id),
  check (owner_id <> viewer_id)
);

alter table public.profile_footprint_viewers enable row level security;

drop policy if exists profile_footprint_viewers_select_owner on public.profile_footprint_viewers;
create policy profile_footprint_viewers_select_owner on public.profile_footprint_viewers
  for select to authenticated
  using (owner_id = auth.uid());

grant select on public.profile_footprint_viewers to authenticated;

-- 判断 viewer 是否可以查看 owner 设置为「好友可见」的足迹。
create or replace function public.can_view_footprints(p_owner uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = p_owner
      and public.are_friends(p_owner, p_viewer)
      and (
        p.footprint_access = 'all_friends'
        or (
          p.footprint_access = 'selected_friends'
          and exists (
            select 1
            from public.profile_footprint_viewers v
            where v.owner_id = p_owner
              and v.viewer_id = p_viewer
          )
        )
      )
  );
$$;

revoke all on function public.can_view_footprints(uuid, uuid) from public;
grant execute on function public.can_view_footprints(uuid, uuid) to authenticated;

-- 保存账号级访问模式和部分可见好友白名单；白名单只接受 accepted 好友。
create or replace function public.set_footprint_access(
  p_mode text,
  p_viewer_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception '请先登录。';
  end if;
  if p_mode not in ('all_friends', 'selected_friends', 'private') then
    raise exception '无效的足迹访问模式。';
  end if;

  update public.profiles
  set footprint_access = p_mode
  where id = me;

  delete from public.profile_footprint_viewers
  where owner_id = me;

  if p_mode = 'selected_friends' and p_viewer_ids is not null then
    insert into public.profile_footprint_viewers (owner_id, viewer_id)
    select me, candidate.viewer_id
    from unnest(p_viewer_ids) as candidate(viewer_id)
    where candidate.viewer_id <> me
      and public.are_friends(me, candidate.viewer_id)
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.set_footprint_access(text, uuid[]) from public;
grant execute on function public.set_footprint_access(text, uuid[]) to authenticated;

-- 足迹、照片和 Storage RLS 统一使用账号级模式 + 单条 visibility。
drop policy if exists footprints_select_friends on public.footprints;
create policy footprints_select_friends on public.footprints
  for select to authenticated
  using (
    visibility = 'friends'
    and public.can_view_footprints(user_id, auth.uid())
  );

drop policy if exists photos_select_friends on public.photos;
create policy photos_select_friends on public.photos
  for select to authenticated
  using (
    exists (
      select 1
      from public.footprints f
      where f.id = photos.footprint_id
        and f.visibility = 'friends'
        and public.can_view_footprints(f.user_id, auth.uid())
    )
  );

drop policy if exists footprint_photos_select_friends on storage.objects;
create policy footprint_photos_select_friends on storage.objects
  for select to authenticated
  using (
    bucket_id = 'footprints'
    and exists (
      select 1
      from public.photos p
      join public.footprints f on f.id = p.footprint_id
      where p.storage_path = storage.objects.name
        and f.visibility = 'friends'
        and public.can_view_footprints(f.user_id, auth.uid())
    )
  );
