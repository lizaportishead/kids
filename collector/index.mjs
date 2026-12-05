import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectInstagram } from './sources/instagram.mjs';
import { collectProdlenka } from './sources/prodlenka.mjs';
import { collectEnterspace } from './sources/enterspace.mjs';
import { collectMathline } from './sources/mathline.mjs';
import { collectTelegram } from './sources/telegram.mjs';
import { collectBeopinokio } from './sources/beopinokio.mjs';
import { collectBesmart } from './sources/besmart.mjs';
import { collectPinokio } from './sources/pinokio.mjs';
import { collectPanteatar } from './sources/panteatar.mjs';
import { collectPuz } from './sources/puz.mjs';
import { collectBgf } from './sources/bgf.mjs';
import { collectCkvladadivljan } from './sources/ckvladadivljan.mjs';
import { collectUvcsumice } from './sources/uvcsumice.mjs';
import { collectMalopozoriste } from './sources/malopozoriste.mjs';
import { collectNashemesto } from './sources/nashemesto.mjs';
import { collectCrnobelamacka } from './sources/crnobelamacka.mjs';
import { collectPionir } from './sources/pionir.mjs';
import { dedupe, filterEvents } from './lib/normalize.mjs';
import { saveImage } from './lib/images.mjs';
import { fetchPublicEvents, fetchSpecialists, pushEvents, supabaseEnabled } from './lib/supabase.mjs';
import { sendRunReport } from './lib/notify.mjs';
import { looksRussian, machineTranslate } from './lib/translate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const OUT = resolve(root, 'data/events.json');
const OUT_SPECIALISTS = resolve(root, 'data/specialists.json');
const IMG_DIR = resolve(root, 'data/images');

const RUNNERS = { instagram: collectInstagram, prodlenka: collectProdlenka, enterspace: collectEnterspace, mathline: collectMathline, telegram: collectTelegram, beopinokio: collectBeopinokio, besmart: collectBesmart, pinokio: collectPinokio, panteatar: collectPanteatar, puz: collectPuz, bgf: collectBgf, ckvladadivljan: collectCkvladadivljan, uvcsumice: collectUvcsumice, malopozoriste: collectMalopozoriste, nashemesto: collectNashemesto, crnobelamacka: collectCrnobelamacka, pionir: collectPionir };

const now = new Date();
const sources = JSON.parse(await readFile(resolve(here, 'sources.json'), 'utf8'));
// Русские тексты для событий с сербских сайтов: ключ — источник + оригинальное название.
const translations = JSON.parse(await readFile(resolve(here, 'translations.json'), 'utf8'));
// Автопереводы того, чего в translations.json ещё нет (см. lib/translate.mjs).
const AUTO_TR = resolve(root, 'data/translations-auto.json');
let autoTr = {};
try { autoTr = JSON.parse(await readFile(AUTO_TR, 'utf8')); } catch { /* файла ещё нет */ }
let autoTrDirty = false;
const autoTranslated = new Set();
const untranslated = new Set();
const titleKey = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();
async function translate(sourceId, ev) {
  const bySource = translations[sourceId];
  if (!bySource) return;
  const hit = Object.entries(bySource).find(([orig]) => titleKey(orig) === titleKey(ev.title));
  let tr = hit && hit[1];
  if (!tr) {
    if (looksRussian(ev.title + ' ' + (ev.desc || ''))) return;
    const key = sourceId + '|' + titleKey(ev.title);
    tr = autoTr[key];
    if (!tr) {
      const orig = ev.title;
      try {
        tr = autoTr[key] = { orig, ...(await machineTranslate(ev)) };
        autoTrDirty = true;
        autoTranslated.add(orig + ' → ' + tr.title);
      } catch (err) {
        untranslated.add(orig + ' (' + String(err.message || err) + ')');
        return;
      }
    }
  }
  // id и hash уже посчитаны по оригиналу — перевод их не трогает.
  ev.title = tr.title; ev.short = tr.short; ev.desc = tr.desc;
  ev.source = { ...ev.source, lang: 'sr' };
}
const collected = [];
const report = [];

for (const source of sources) {
  const run = RUNNERS[source.type];
  if (!run) { report.push({ source: source.id, status: 'skipped', reason: 'нет обработчика для типа ' + source.type }); continue; }
  try {
    const events = await run(source, now);
    for (const ev of events) {
      await translate(source.id, ev);
      if (ev.imageRemote) {
        ev.image = (await saveImage(ev.imageRemote, ev.imageKey || ev.id, IMG_DIR)) || null;
        delete ev.imageRemote; delete ev.imageKey;
      }
      // Керамика без своей картинки — общая иллюстрация (data/images/keramika.jpg).
      if (!ev.image && /^керамик/i.test(ev.title)) ev.image = 'data/images/keramika.jpg';
      collected.push(ev);
    }
    report.push({ source: source.id, status: 'ok', events: events.length });
  } catch (err) {
    report.push({ source: source.id, status: 'error', reason: String(err.message || err) });
  }
}

if (autoTrDirty) await writeFile(AUTO_TR, JSON.stringify(autoTr, null, 2) + '\n');
if (autoTranslated.size) report.push({ source: 'translate', status: 'auto', titles: [...autoTranslated] });
if (untranslated.size) report.push({ source: 'translate', status: 'error', reason: 'остались без перевода: ' + [...untranslated].join('; ') });

const events = filterEvents(dedupe(collected));

// Пустой прогон не должен обнулять афишу — оставляем прошлый файл.
let previous = null;
try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch { /* первый запуск */ }
if (!events.length && previous && previous.events && previous.events.length) {
  console.error('Ничего не собрано — оставляю предыдущий events.json');
  previous.updatedAt = now.toISOString();
  previous.report = report;
  await writeFile(OUT, JSON.stringify(previous, null, 2) + '\n');
} else {
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ updatedAt: now.toISOString(), city: 'Белград', count: events.length, report, events }, null, 2) + '\n');
}

if (supabaseEnabled && events.length) {
  try {
    const r = await pushEvents(events);
    report.push({ source: 'supabase', status: 'ok', events: r.written });
  } catch (err) {
    report.push({ source: 'supabase', status: 'error', reason: String(err.message || err) });
  }
} else if (!supabaseEnabled) {
  console.error('SUPABASE_URL/SUPABASE_SERVICE_KEY не заданы — пишу только data/events.json');
}

// Зеркалим data/events.json с базы: там могут быть площадки, заведённые
// вручную мимо коллектора (например, Индиго) — их не потерять при перезаписи.
let mirrored = 0;
if (supabaseEnabled) {
  try {
    const all = filterEvents(await fetchPublicEvents());
    if (Array.isArray(all) && all.length) {
      await writeFile(OUT, JSON.stringify({ updatedAt: now.toISOString(), city: 'Белград', count: all.length, report, events: all }, null, 2) + '\n');
      mirrored = all.length;
    }
  } catch (err) {
    report.push({ source: 'supabase-mirror', status: 'error', reason: String(err.message || err) });
  }
}

// Специалисты: зеркалим таблицу specialists в data/specialists.json (сайт читает его, см. loadSpecialists в index.html).
// Пустой ответ или ошибка не затирают прошлый файл.
if (supabaseEnabled) {
  try {
    const sp = await fetchSpecialists();
    if (Array.isArray(sp) && sp.length) {
      await writeFile(OUT_SPECIALISTS, JSON.stringify({ updatedAt: now.toISOString(), count: sp.length, specialists: sp }, null, 2) + '\n');
      report.push({ source: 'supabase-specialists', status: 'ok', events: sp.length });
    }
  } catch (err) {
    report.push({ source: 'supabase-specialists', status: 'error', reason: String(err.message || err) });
  }
}

console.table(report);
console.log('Событий в афише:', mirrored || events.length);

try {
  const res = await sendRunReport(report, sources, { total: mirrored || events.length, now });
  if (res.sent) console.log('Отчёт отправлен в Telegram');
} catch (err) {
  console.error('Не удалось отправить отчёт в Telegram:', err.message || err);
}

if (report.some((r) => r.status === 'error') && !events.length && !mirrored) process.exitCode = 1;
