import { UA } from '../lib/images.mjs';
import { normalize } from '../lib/normalize.mjs';

// Публичный пост Telegram-группы, отдающий расписание студии текстом (без
// таблиц): виджет-embed доступен без логина, даже если пост лежит внутри
// закрытой для просмотра группы — достаточно знать id канала и сообщения.
const WEEKDAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];

// Цены студии Индиго — из её постов с расписанием по направлениям (в самих
// постах 2927/2928 цен нет, поэтому сопоставляем по названию занятия).
// «Хореография» и «Балет» — одно направление студии, цена общая.
// Порядок важен: срабатывает первое совпавшее правило.
const PRICE_RULES = [
  { source: /^indigo-/, re: /Живопись.*Елена|Арт-занятие.*Елена/, price: '1750 RSD (1 час) или 2500 RSD (2 часа), абонемент на 4 занятия — 6000 / 8500 RSD' },
  { source: /^indigo-/, re: /Живопись.*Алина/, price: '1500 RSD (разовое), абонемент 5000 RSD за 4 занятия' },
  { source: /^indigo-novi-beograd$/, re: /^Живопись 3\+$/, price: 'от 1500 RSD (разовое)' },
  { source: /^indigo-/, re: /Лепка из глины 2-3/, price: '1500 RSD (разовое), абонемент 5000 RSD за 4 занятия' },
  { source: /^indigo-/, re: /Керамика.*5\+/, price: '2000 RSD (разовое), абонемент 7000 RSD за 4 занятия' },
  { source: /^indigo-/, re: /Столярн/, price: '2000 RSD (разовое), абонемент 7000 RSD за 4 занятия' },
  { source: /^indigo-/, re: /Робототехника 3-6/, price: '1500 RSD (разовое)' },
  { source: /^indigo-/, re: /Хореография вместе с мамой/, price: '1500 RSD (разовое), абонемент 5000 RSD за 4 занятия' },
  { source: /^indigo-/, re: /^(Хореография|Балет)/, price: '1200 RSD (разовое), абонемент 4000 RSD за 4 занятия или 8000 RSD за 8' }
];

function priceFor(source, title) {
  const rule = PRICE_RULES.find((r) => r.source.test(source.id) && r.re.test(title));
  return rule ? rule.price : null;
}

async function fetchPost(channel, id) {
  const res = await fetch('https://t.me/' + channel + '/' + id + '?embed=1&mode=tme', {
    headers: { 'user-agent': UA, 'accept-language': 'ru,en;q=0.8' }
  });
  if (!res.ok) throw new Error('telegram ' + channel + '/' + id + ': HTTP ' + res.status);
  const html = await res.text();
  const textMatch = html.match(/class="tgme_widget_message_text js-message_text"[^>]*>([\s\S]*?)<\/div>/);
  return textMatch ? textToLines(textMatch[1]) : null;
}

// source.discover = { headerRe, placeRe }: студия публикует новое расписание новым
// постом, а старый id устаревает. Идём по id вперёд от source.url до 25 пустых
// подряд и берём самый свежий пост, где есть заголовок «расписание» и нужная
// площадка. Если подходящего нет — остаётся пост из url.
async function findLatestSchedule(channel, startId, source) {
  const headerRe = new RegExp(source.discover.headerRe, 'i');
  const placeRe = new RegExp(source.discover.placeRe, 'i');
  let best = null;
  let miss = 0;
  for (let id = startId + 1; miss < 25; id++) {
    let lines = null;
    try { lines = await fetchPost(channel, id); } catch { lines = null; }
    if (!lines) { miss++; continue; }
    miss = 0;
    const joined = lines.join('\n');
    if (headerRe.test(joined.slice(0, 200)) && placeRe.test(joined)) best = { id, lines };
  }
  return best;
}

export async function collectTelegram(source, now = new Date()) {
  const m = source.url.match(/t\.me\/([^/?#]+)\/(\d+)/);
  if (!m) throw new Error('telegram: не разобрал канал/пост из url ' + source.url);
  const [, channel, postId] = m;

  let text = null;
  if (source.discover) {
    const found = await findLatestSchedule(channel, Number(postId), source);
    if (found) {
      text = found.lines;
      source = { ...source, url: 'https://t.me/' + channel + '/' + found.id };
    }
  }
  if (!text) text = await fetchPost(channel, Number(postId));
  if (!text) throw new Error('telegram ' + channel + '/' + postId + ': текст поста не найден (разметка изменилась?)');
  return parseSchedule(text, source, now);
}

// Достаём текст построчно: <br> — разделитель строк, эмодзи-иконки (картинки
// вместо символов в html-версии) и остальные теги выбрасываем.
function textToLines(html) {
  return html
    .replace(/<i class="emoji"[^>]*>[\s\S]*?<\/i>/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((s) => decode(s.trim()))
    .filter(Boolean);
}

function parseSchedule(lines, source, now) {
  const events = [];
  let currentWd = null;

  for (const line of lines) {
    const wdIdx = WEEKDAYS.indexOf(line.toLowerCase().replace(/:$/, ''));
    if (wdIdx !== -1) { currentWd = wdIdx; continue; }
    if (currentWd === null) continue;

    const t = line.match(/^(\d{1,2})[:.](\d{2})\s+(.+)$/);
    if (!t) continue;
    const [, h, min, rest] = t;
    const title = rest.replace(/^[—–-]\s*/, '').trim(); // «17:00 — Вокал 4+»
    if (!title || title.length < 4) continue;

    const age = extractAge(title);
    // Сайт — про детские занятия; чисто взрослые классы без детского возраста в
    // подписи (например «Керамика взрослые») отсеиваем, а не подставляем дефолт 3-10.
    if (!age && /взросл/i.test(title)) continue;

    const raw = {
      title,
      desc: title,
      short: title,
      wd: [currentWd],
      time: h.padStart(2, '0') + ':' + min,
      age,
      price: priceFor(source, title),
      url: source.url
    };
    const ev = normalize(source, raw, now);
    if (ev) events.push(ev);
  }

  return events;
}

function extractAge(text) {
  const cleaned = text.replace(/(\d{1,2}),\d/g, '$1'); // "1,5-3" -> "1-3", огрубляем дробный возраст
  let m = cleaned.match(/(\d{1,2})\s*[–—-]\s*(\d{1,2})\b/);
  if (m) return [Number(m[1]), Number(m[2])];
  m = cleaned.match(/(\d{1,2})\s*\+/);
  if (m) return [Number(m[1]), 16];
  return null;
}

const decode = (s) => s
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&#0?39;|&apos;/g, "'")
  .replace(/&laquo;|&raquo;/g, '"')
  .replace(/&ndash;/g, '–')
  .replace(/&mdash;/g, '—')
  .trim();
