-- 全球地图支持：区分高德 GCJ-02 坐标与全球地图 WGS-84 坐标。
-- 旧足迹继续按高德坐标处理；通过全球地图新增的足迹使用 WGS-84。
alter table public.footprints
  add column if not exists country text;

alter table public.footprints
  add column if not exists coord_system text not null default 'gcj02';
