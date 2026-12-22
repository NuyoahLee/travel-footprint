-- 账户自选的照片墙背景路径；文件同样保存在私有 footprints bucket 的
-- <user-id>/wall/ 目录下，通过短期签名地址提供给照片墙。
alter table public.profiles
  add column if not exists wall_background_path text;
