-- 账户头像路径保存在 profiles.avatar_path；文件本身放在私有 footprints bucket 的
-- <user-id>/avatar/ 目录下，读取时生成短期签名地址。
alter table public.profiles
  add column if not exists avatar_path text;
