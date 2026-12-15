-- Точка на карте для площадки: координаты и ссылка на Google Maps.
-- Выполнить целиком в Supabase → SQL Editor → Run (можно повторно).
-- Кабинет площадки сам заполняет эти поля (из ссылки Google Maps или по адресу),
-- сайт читает их из events_public как e.lat / e.lng и ставит пин на карте «Площадки».

alter table public.place add column if not exists lat     double precision;
alter table public.place add column if not exists lng     double precision;
alter table public.place add column if not exists map_url text;

-- Новые колонки добавляем в конец списка: так create or replace view допустим,
-- существующие поля и их порядок не меняются.
create or replace view public.events_public as
select e.id, e.title, e.short, e."desc",
       to_char(e.date, 'YYYY-MM-DD') as date,
       e.wd, e.time, e.dur,
       p.name    as place,
       p.address as address,
       p.phone   as "placePhone",
       p.link    as "placeLink",
       array[e.age_min, e.age_max] as age,
       e.age_label as "ageLabel",
       e.price, e.image, e.category, e.category_label as "categoryLabel", e.source,
       p.lat     as lat,
       p.lng     as lng,
       p.map_url as "mapUrl"
from public.events e
left join public.place p on p.id = e.place
where e.status = 'approved'
  and (e.date is null or e.date >= date_trunc('week', current_date)::date)
order by e.date nulls last, e.time;
