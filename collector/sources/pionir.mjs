// tasmajdan.rs/ledena-dvorana-pionir/ — ледовая арена «Пионир» на Ташмайдане.
// Расписание — таблица «ТЕРМИНИ | ЛЕДЕНА ДВОРАНА» (TablePress): две секции,
// «ШКОЛА КЛИЗАЊА» и «РЕКРЕАТИВНО КЛИЗАЊЕ», в строке — день недели и один или
// несколько интервалов «10:15 – 11:00». Цены — в соседней таблице «ЦЕНОВНИК».
// Дни с одинаковым временем склеиваются в одну регулярную строку.
//
// Разовые изменения на конкретные выходные сайт публикует отдельными
// новостями — парсер их не читает, берёт только постоянную таблицу.
import { normalize } from '../lib/normalize.mjs';
import { fetchHtml } from '../lib/http.mjs';

const IMAGE = 'data/images/pionir-katanie.jpg';

// Строки, заведённые раньше вручную: сохраняем их id, чтобы парсер обновлял
// их на месте, а не создавал дубли.
const KNOWN_IDS = {
  'rec-11:00': 'pionir-katanie-sb-vs-1100',
  'rec-14:00': 'pionir-katanie-sb-vs-1400',
  'rec-20:00': 'pionir-katanie-sr-pt-sb-vs-2000'
};

const DAYS = ['ПОНЕДЕЉАК', 'УТОРАК', 'СРЕДА', 'ЧЕТВРТАК', 'ПЕТАК', 'СУБОТА', 'НЕДЕЉА'];

export async function collectPionir(source, now = new Date()) {
  const html = await fetchHtml(source.url, { label: 'pionir' });
  const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map((m) => rowsOf(m[0]));

  const slots = new Map();
  for (const rows of tables) {
    let section = null;
    for (const cells of rows) {
      const head = cyr(cells[0] || '');
      if (/ШКОЛА КЛИЗАЊА/.test(head)) { section = 'school'; continue; }
      if (/РЕКРЕАТИВНО/.test(head)) { section = 'rec'; continue; }
      const wd = DAYS.findIndex((d) => head.startsWith(d));
      if (!section || wd === -1) continue;
      for (const m of (cells[1] || '').matchAll(/(\d{1,2})[:.](\d{2})\s*[-–—]\s*(\d{1,2})[:.](\d{2})/g)) {
        const time = m[1].padStart(2, '0') + ':' + m[2];
        const minutes = Number(m[3]) * 60 + Number(m[4]) - (Number(m[1]) * 60 + Number(m[2]));
        const key = section + '-' + time;
        const slot = slots.get(key) || { section, time, minutes, wd: new Set() };
        slot.wd.add(wd);
        slots.set(key, slot);
      }
    }
  }
  // Пустой результат — это поменявшаяся вёрстка, а не «катка нет»: пусть
  // прогон отметит ошибку, а строки в базе останутся как были.
  if (!slots.size) throw new Error('pionir: на странице не нашлась таблица расписания');

  const prices = pricesOf(tables);
  return [...slots.entries()].map(([key, slot]) => build(source, key, slot, prices, now)).filter(Boolean);
}

function build(source, key, slot, p, now) {
  const school = slot.section === 'school';
  const title = school ? 'Школа катания на коньках' : 'Массовое катание на коньках';
  const length = durLabel(slot.minutes);
  const desc = school
    ? 'Групповые занятия в школе катания на коньках в ледовой арене «Пионир» (парк Ташмайдан), ' + length +
      '. Ограничений по возрасту нет.' +
      (p.course ? ' 8 занятий — ' + rsd(p.course) + '.' : '') + (p.trial ? ' Пробное занятие — ' + rsd(p.trial) + '.' : '')
    : 'Массовые сеансы рекреативного катания в ледовой арене «Пионир» (парк Ташмайдан), ' + length +
      '. Возрастных ограничений нет.' +
      (p.ticket ? ' Билет ' + rsd(p.ticket) + '.' : '') +
      (p.familyOne && p.familyBoth ? ' Семейный: родитель + ребёнок до 12 лет — ' + rsd(p.familyOne) + ', родители + дети до 12 лет — ' + rsd(p.familyBoth) + '.' : '') +
      (p.month ? ' Месячный — ' + rsd(p.month) + '.' : '') + (p.season ? ' Сезонный (октябрь–март) — ' + rsd(p.season) + '.' : '');
  const price = school
    ? (p.course ? rsd(p.course) + ' за 8 занятий' : null)
    : (p.ticket ? rsd(p.ticket) : null);

  const ev = normalize(source, {
    title,
    short: (school ? 'Школа катания' : 'Рекреативное катание') + ' в ледовой арене «Пионир» на Ташмайдане',
    desc,
    wd: [...slot.wd].sort((a, b) => a - b),
    time: slot.time,
    dur: length,
    age: [0, 16],
    ageLabel: 'Для всех возрастов',
    price,
    image: IMAGE
  }, now);
  if (!ev) return null;
  ev.id = KNOWN_IDS[key] || 'pionir-' + (school ? 'shkola' : 'katanie') + '-' + slot.time.replace(':', '');
  ev.category = 'sport';
  ev.categoryLabel = 'Спорт';
  return ev;
}

function pricesOf(tables) {
  const p = {};
  for (const rows of tables) {
    if (!rows.some((c) => /ПОЈЕДИНАЧНА/.test(cyr(c[0] || '')))) continue;
    for (const cells of rows) {
      const name = cyr(cells[0] || '');
      const value = Number(String(cells[1] || '').replace(/[.\s]/g, '').replace(/,\d*$/, ''));
      if (!value) continue;
      if (/8 ТЕРМИНА/.test(name)) p.course = value;
      else if (/ПРОБНА/.test(name)) p.trial = value;
      else if (/ПОЈЕДИНАЧНА/.test(name)) p.ticket = value;
      else if (/ЈЕДАН РОДИТЕЉ/.test(name)) p.familyOne = value;
      else if (/РОДИТЕЉИ/.test(name)) p.familyBoth = value;
      else if (/МЕСЕЧНА/.test(name)) p.month = value;
      else if (/ГОДИШЊА/.test(name)) p.season = value;
    }
    break;
  }
  return p;
}

// Таблица → массив строк, строка → массив текстов ячеек.
function rowsOf(table) {
  return [...table.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
    [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => clean(c[1])));
}

const clean = (html) => String(html)
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#8211;|&ndash;/g, '–')
  .replace(/&nbsp;|&#160;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Заголовки сайта местами набраны с латинскими двойниками букв (a, e, o, j…).
const LOOKALIKE = { A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', J: 'Ј', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х' };
const cyr = (s) => s.toUpperCase().replace(/[ABCEHJKMOPTX]/g, (ch) => LOOKALIKE[ch]);

const rsd = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' RSD';

function durLabel(minutes) {
  if (minutes < 60) return minutes + ' минут';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h + (h === 1 ? ' час' : ' часа') + (m ? ' ' + m + ' минут' : '');
}
