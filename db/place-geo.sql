-- Точка на карте для площадки: координаты и ссылка на Google Maps.
-- Выполнить в Supabase → SQL Editor → Run (можно повторно).
-- Кабинет площадки сам заполняет эти поля (из ссылки Google Maps или по адресу).
-- Представление events_public менять не нужно: в живой базе оно уже отдаёт p.lat и p.lng,
-- сайт читает их как e.lat / e.lng и ставит пин на карте «Площадки».

alter table public.place add column if not exists lat     double precision;
alter table public.place add column if not exists lng     double precision;
alter table public.place add column if not exists map_url text;
