import { normalize, isExcludedEvent } from '../lib/normalize.mjs';
import { parseAge } from '../lib/text.mjs';
import { UA } from '../lib/images.mjs';

// reg.prodlenka.me — витрина на base44. Публичный REST отдаёт справочники без
// авторизации, поэтому headless-браузер больше не нужен: тянем JSON напрямую.
//
//   entities/Location          — площадки (Продлёнка на Кнеза Данила, Kinder Garden в Сеньяке)
//   entities/Class             — занятия: название с возрастом, описание, цена, длительность, фото
//   entities/Schedule          — конкретные проведения: дата + время + сколько мест занято
//   entities/Event             — события и праздники (Новый год, Halloween, ночёвки…): берём все
//                                активные на площадке; многодневные лагеря и регаты остаются
//                                за бортом (см. COMMERCIAL_CAMP и isExcludedEvent)
//   functions/getBookedCounts  — актуальная занятость мест по каждому расписанию
//
// Одна площадка = один источник в sources.json (поле locationSlug). На витрине
// показаны обе, но расписание сейчас заполнено только для Kinder Garden —
// у Продлёнки на Кнеза Данила будущих занятий нет, источник вернёт 0 событий.

const API = 'https://reg.prodlenka.me/api/apps/6a048c57a9fe367e5ba1a2e6';
const DEFAULT_HORIZON_DAYS = 28; // сколько недель расписания вперёд разворачивать в афишу
const STAY_HORIZON_DAYS = 150;   // ночёвки редкие (пара в месяц) — анонсируем заметно дальше

export async function collectProdlenka(source, now = new Date()) {
  const [locations, classes] = await Promise.all([
    apiGet('/entities/Location?q=' + q({ is_active: true })),
    apiGet('/entities/Class?q=' + q({ is_active: true }))
  ]);

  const location = locations.find((l) => l.slug === source.locationSlug)
    || locations.find((l) => l.id === source.locationId);
  if (!location) throw new Error('prodlenka: площадка «' + (source.locationSlug || source.locationId) + '» не найдена в API');

  const today = iso(now);
  const horizon = iso(addDays(now, source.horizonDays || DEFAULT_HORIZON_DAYS));
  const schedule = await apiGet(
    '/entities/Schedule?q=' + q({ status: 'scheduled', date: { $gte: today, $lte: horizon } }) + '&sort=date&limit=500'
  );

  let booked = {};
  try {
    booked = (await apiPost('/functions/getBookedCounts')).counts || {};
  } catch {
    /* не критично — в самом расписании есть поле booked_count */
  }

  const classById = new Map(classes.map((c) => [c.id, c]));

  const overnights = await collectOvernights(source, location, now);

  const classEvents = schedule
    .filter((s) => s.location_id === location.id && s.date >= today && s.date <= horizon)
    .map((s) => {
      const cls = classById.get(s.class_id);
      if (!cls) return null;
      if (num(cls.duration_minutes) > 300) return null; // дневные программы — не разовое занятие

      const desc = cleanText(cls.description) || cls.name;
      const spotsMax = num(s.max_spots) ?? num(cls.max_spots);
      const spotsTaken = booked[s.id] != null ? Number(booked[s.id]) : num(s.booked_count);

      const raw = {
        title: cleanTitle(cls.name),
        desc: withSpots(desc, spotsMax, spotsTaken),
        short: firstLine(desc, 180),
        date: s.date,
        time: (s.start_time || '').slice(0, 5) || null,
        dur: humanDuration(num(cls.duration_minutes)),
        price: formatPrice(cls, desc),
        age: ageFromName(cls.name) || parseAge(cls.name) || parseAge(desc) || null,
        place: source.place || location.name,
        address: source.address || location.address || 'Белград',
        url: source.url
      };

      const ev = normalize(source, raw, now);
      if (!ev || isExcludedEvent(ev)) return null;
      if (cls.image_url) {
        ev.imageRemote = cls.image_url;
        ev.imageKey = 'prodlenka-' + (cls.slug || cls.id);
      }
      return ev;
    })
    .filter(Boolean);

  return classEvents.concat(overnights);
}

// События (праздники, ночёвки…) лежат не в Schedule, а в Event. Ночёвка — вечер с 17:30
// до утра 9:30 следующего дня, одна карточка на дату заезда; остальное — однодневные сеансы.
async function collectOvernights(source, location, now) {
  let cats, events;
  try {
    [cats, events] = await Promise.all([
      apiGet('/entities/EventCategory?q=' + q({ is_active: true })),
      apiGet('/entities/Event?q=' + q({ is_active: true, status: 'scheduled' }) + '&sort=date&limit=200')
    ]);
  } catch {
    return []; // ночёвки — приятное дополнение, их отсутствие не должно ронять весь источник
  }
  const stayCats = new Set(cats.filter((c) => /ночевк|ночёвк/i.test(c.name)).map((c) => c.id));
  const campCats = new Set(cats.filter((c) => /лагер|регат|camp/i.test(c.name)).map((c) => c.id));
  const today = iso(now);
  const horizon = iso(addDays(now, source.stayHorizonDays || STAY_HORIZON_DAYS));

  return events
    .filter((e) => e.location_id === location.id && !campCats.has(e.event_category_id))
    .filter((e) => stayCats.has(e.event_category_id) || !e.end_date || e.end_date === e.date) // многодневное, кроме ночёвок — не разовое
    .filter((e) => e.show_on_schedule !== false && e.date >= today && e.date <= horizon)
    .map((e) => {
      const desc = cleanText(e.description) || e.title;
      const isStay = stayCats.has(e.event_category_id);
      const times = Array.isArray(e.daily_times) ? e.daily_times : [];
      const slot = times.find((t) => t.start_time) || {};
      const start = slot.start_time || (isStay ? '17:30' : null);
      if (!start) return null; // без времени в афишу не берём
      const spotsMax = num(e.max_spots);
      const spotsTaken = num(e.booked_count);

      const endMin = slot.end_time ? toMin(slot.end_time) - toMin(start) : null;
      const raw = {
        title: e.title.replace(/\s*\|.*$/, '').replace(/kinder garden/i, 'Kinder Garden').replace(/\s{2,}/g, ' ').trim(),
        desc: withSpots(withDates(desc, e), spotsMax, spotsTaken),
        short: firstLine(desc, 180),
        date: e.date,
        time: start.slice(0, 5),
        dur: isStay ? 'ночь: с ' + start.slice(0, 5) + ' до 9:30' : humanDuration(endMin > 0 ? endMin : null),
        price: stayPrice(e),
        age: ageFromName(e.title) || parseAge(e.title) || parseAge(desc) || null,
        place: source.place || location.name,
        address: source.address || location.address || 'Белград',
        url: source.url
      };
      const ev = normalize(source, raw, now);
      if (!ev) return null;
      if (isExcludedEvent(ev)) return null;
      const img = e.image_url || e.thumbnail_url;
      if (img) {
        ev.imageRemote = img;
        ev.imageKey = 'prodlenka-' + (e.slug || e.id);
      }
      return ev;
    })
    .filter(Boolean);
}

const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

function withDates(desc, e) {
  const fmt = (d) => d.slice(8, 10) + '.' + d.slice(5, 7);
  const end = e.end_date && e.end_date !== e.date ? e.end_date : null;
  return (end ? 'Ночь с ' + fmt(e.date) + ' на ' + fmt(end) + '.\n\n' : '') + desc;
}

function stayPrice(e) {
  const cur = /eur/i.test(e.currency || '') ? '€' : 'RSD';
  const base = num(e.package_base_price) ?? num(e.price);
  if (!base) return null;
  let out = base + ' ' + cur;
  if (e.packages_enabled && num(e.package_plus_price)) {
    out += ', с Prodlenka Weekend — ' + num(e.package_plus_price) + ' ' + cur;
    if (num(e.package_max_price)) out += ', с Weekend и изостудией — ' + num(e.package_max_price) + ' ' + cur;
  }
  return out;
}

async function apiGet(path) {
  const res = await fetch(API + path, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!res.ok) throw new Error('prodlenka ' + path.split('?')[0] + ': HTTP ' + res.status);
  return res.json();
}

async function apiPost(path) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'user-agent': UA, accept: 'application/json', 'content-type': 'application/json' },
    body: '{}'
  });
  if (!res.ok) throw new Error('prodlenka ' + path.split('?')[0] + ': HTTP ' + res.status);
  return res.json();
}

const q = (obj) => encodeURIComponent(JSON.stringify(obj));
const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// «Описание\n…» в начале, отступы по краям строк, тройные переносы.
function cleanText(s) {
  return String(s || '')
    .replace(/\r/g, '')
    .replace(/^\s*описание\s*\n/i, '')
    .split('\n').map((l) => l.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Длинные названия вида «Prodlenka Weekend (5-8 лет). Огород, Столярка…» режем
// до первого предложения — подробности остаются в описании.
function cleanTitle(name) {
  const t = String(name || '').trim();
  return t.length > 40 ? t.split(/\.\s+/)[0].trim() : t;
}

function firstLine(text, limit) {
  const line = String(text || '').split('\n').map((s) => s.trim()).find(Boolean) || '';
  if (line.length <= limit) return line;
  return line.slice(0, limit).replace(/\s+\S*$/, '') + '…';
}

// «(7–10 лет)», «(4 - 7)», «(5+)» в названии занятия.
function ageFromName(name) {
  const s = String(name || '');
  let m = s.match(/\((\d{1,2})\s*[–—-]\s*(\d{1,2})/);
  if (m) return [Number(m[1]), Number(m[2])];
  m = s.match(/\((\d{1,2})\s*\+/);
  if (m) return [Number(m[1]), 16];
  return null;
}

function humanDuration(min) {
  if (!min) return null;
  if (min < 60) return min + ' минут';
  const h = Math.floor(min / 60), m = min % 60;
  const hh = h + ' ' + (h === 1 ? 'час' : h < 5 ? 'часа' : 'часов');
  return m ? hh + ' ' + m + ' минут' : hh;
}

// Разовая цена из поля price + абонемент из текста описания, если он там указан.
function formatPrice(cls, desc) {
  const single = num(cls.price);
  const cur = /eur|евро|€/i.test(cls.currency || '') ? '€' : 'RSD';
  let out = single ? single + ' ' + cur : null;
  const m = String(desc || '').match(/абонемент(?:\s*на\s*(\d+)\s*занят\w+)?\s*[-–—:]\s*([\d\s]+)\s*(?:rsd|дин|€|eur)/i);
  if (m) {
    const part = 'абонемент ' + m[2].replace(/\s/g, '') + ' ' + cur + (m[1] ? ' за ' + m[1] + ' занятия' : '');
    out = out ? out + ', ' + part : part;
  }
  return out;
}

// Свободные места на конкретную дату — часть той «подробной инфы», что видна
// на витрине по кнопке «Записаться». Обновляется при каждом сборе афиши.
function withSpots(desc, max, taken) {
  if (!max) return desc;
  const free = taken != null ? Math.max(0, max - taken) : null;
  const line = free == null
    ? 'Мест на занятии: ' + max
    : free === 0
      ? 'Свободных мест нет — можно записаться в лист ожидания'
      : 'Свободно мест: ' + free + ' из ' + max;
  return desc + '\n\n' + line;
}
