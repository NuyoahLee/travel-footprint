-- 每段足迹可以设置为仅自己可见或好友可见，默认保持私密。
alter table public.footprints
  add column if not exists visibility text not null default 'private';

alter table public.footprints
  drop constraint if exists footprints_visibility_check;
alter table public.footprints
  add constraint footprints_visibility_check
  check (visibility in ('private', 'friends'));

-- 判断两个用户是否为 accepted 好友；供足迹、照片和 Storage RLS 复用。
create or replace function public.are_friends(p_user_a uuid, p_user_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    p_user_a is not null
    and p_user_b is not null
    and exists (
      select 1
      from public.friendships
      where status = 'accepted'
        and (
          (user_low = p_user_a and user_high = p_user_b)
          or (user_low = p_user_b and user_high = p_user_a)
        )
    );
$$;

revoke all on function public.are_friends(uuid, uuid) from public;
grant execute on function public.are_friends(uuid, uuid) to authenticated;

-- 好友可以读取被分享的足迹。
drop policy if exists footprints_select_friends on public.footprints;
create policy footprints_select_friends on public.footprints
  for select to authenticated
  using (
    visibility = 'friends'
    and public.are_friends(auth.uid(), user_id)
  );

-- 好友可以读取被分享足迹下的照片记录。
drop policy if exists photos_select_friends on public.photos;
create policy photos_select_friends on public.photos
  for select to authenticated
  using (
    exists (
      select 1
      from public.footprints f
      where f.id = photos.footprint_id
        and f.visibility = 'friends'
        and public.are_friends(auth.uid(), f.user_id)
    )
  );

-- 好友可以读取被分享足迹对应 Storage 文件的元数据，从而为照片生成签名地址。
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
        and public.are_friends(auth.uid(), f.user_id)
    )
  );
