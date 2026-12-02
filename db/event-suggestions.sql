-- Клубок: заявки с формы «Добавить событие» (и анкеты специалистов).
-- Выполнить целиком в Supabase → SQL Editor → Run. Скрипт идемпотентный, можно запускать повторно.
--
-- В таблице контакты людей, поэтому сайту она недоступна совсем: RLS включён,
-- политик нет, права anon и authenticated отозваны. Пишет в неё только edge-функция
-- suggest-event под service_role, читать и менять — в Supabase → Table Editor.

create table if not exists public.event_suggestions (
  id         bigint generated always as identity primary key,
  link       text,
  "when"     text,                              -- как написал человек, свободным текстом
  place      text,
  "desc"     text,                              -- у анкет специалистов начинается с «[Специалист…]»
  tg         text,                              -- Telegram для связи
  page       text,                              -- с какой страницы отправили
  status     text not null default 'new'        -- new | in_progress | done | rejected
             check (status in ('new','in_progress','done','rejected')),
  created_at timestamptz not null default now()
);

create index if not exists event_suggestions_status_idx
  on public.event_suggestions (status, created_at desc);

alter table public.event_suggestions enable row level security;

revoke all on public.event_suggestions from public, anon, authenticated;
grant select, insert, update, delete on public.event_suggestions to service_role;
