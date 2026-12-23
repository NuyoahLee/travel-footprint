-- 新添加的足迹默认对好友可见；已有足迹的 visibility 不会被修改。
alter table public.footprints
  alter column visibility set default 'friends';
