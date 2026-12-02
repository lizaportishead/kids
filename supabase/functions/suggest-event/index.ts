// Приём заявок с формы «Добавить событие» на сайте: браузер шлёт сюда JSON,
// функция сохраняет заявку в таблицу event_suggestions (db/event-suggestions.sql)
// и присылает тебе уведомление в Telegram. Одно не зависит от другого: заявка
// считается принятой, если получилось хотя бы что-то одно.
//
// Секреты (supabase secrets set ...):
//   TELEGRAM_BOT_TOKEN  — токен бота от @BotFather
//   ALLOWED_CHAT_ID     — твой chat_id, куда слать заявки
// SUPABASE_URL и SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.
//
// Деплой:  supabase functions deploy suggest-event --no-verify-jwt

const TELEGRAM_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
const CHAT_ID = Deno.env.get('ALLOWED_CHAT_ID')!;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  });

// Обрезаем, чтобы одним сообщением в Telegram (лимит 4096) и без попыток
// раздуть запрос.
const clip = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

// Сколько ждём базу и Telegram, чтобы зависший сервис не задерживал второй.
const DB_TIMEOUT_MS = 5000;
const TG_TIMEOUT_MS = 10000;

// Вставка в базу под service role (обходит RLS). Не бросает исключений:
// false означает, что заявка не сохранилась.
async function saveSuggestion(row: Record<string, string | null>): Promise<boolean> {
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const legacyKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    // Если Supabase отключит старые ключи — берём новый secret key.
    const key = legacyKey ||
      JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;
    if (!url || !key) throw new Error('no supabase url or service key');

    const headers: Record<string, string> = {
      apikey: key,
      'content-type': 'application/json',
      prefer: 'return=minimal',
    };
    // Новые secret keys — не JWT, в Authorization их класть нельзя.
    if (legacyKey) headers.authorization = `Bearer ${legacyKey}`;

    const res = await fetch(`${url}/rest/v1/event_suggestions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(DB_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('suggestion insert failed', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    console.error('suggestion insert failed', err);
    return false;
  }
}

// Уведомление в Telegram. Тоже не бросает исключений.
async function notifyTelegram(text: string): Promise<boolean> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text,
        disable_web_page_preview: false,
      }),
      signal: AbortSignal.timeout(TG_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error('telegram sendMessage failed', res.status, await res.text());
      return false;
    }
    return true;
  } catch (err) {
    // Текст ошибки fetch может содержать URL с токеном бота — в лог только имя.
    console.error('telegram sendMessage failed', (err as Error).name);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  let data: Record<string, unknown>;
  try {
    data = await req.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }

  const link = clip(data.link, 1500);
  const when = clip(data.when, 200);
  const place = clip(data.place, 300);
  const desc = clip(data.desc, 2000);
  const page = clip(data.page, 300);
  // Telegram для связи: ник, @ник или ссылка t.me/ник → @ник.
  let contact = clip(data.tg, 100).replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '');
  if (/^[A-Za-z0-9_]{3,}$/.test(contact)) contact = '@' + contact;

  if (!link && !desc) return json({ error: 'empty' }, 400);

  const saved = await saveSuggestion({
    link: link || null,
    when: when || null,
    place: place || null,
    desc: desc || null,
    tg: contact || null,
    page: page || null,
  });

  const lines = [
    '🆕 Заявка с сайта «Клубок»',
    !saved && '⚠️ Не сохранилась в базу — это сообщение единственная копия',
    '',
    link && `🔗 ${link}`,
    when && `🗓 ${when}`,
    place && `📍 ${place}`,
    desc && `📝 ${desc}`,
    '',
    contact && `👤 Telegram: ${contact}`,
    page && `↩︎ ${page}`,
  ].filter(Boolean);

  const sent = await notifyTelegram(lines.join('\n'));

  if (!saved && !sent) return json({ error: 'delivery failed' }, 502);

  return json({ ok: true });
});
