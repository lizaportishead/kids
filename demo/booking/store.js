/* Запись на занятия. Общее хранилище для сайта и кабинета площадки.
   Три режима:
   • без подключения (нет booking/demo-config.js) — всё в localStorage этого браузера;
   • площадка / админ (connectOwner) — данные в Supabase (db/booking.sql); кабинет читает их
     в память при входе, а любое изменение уходит в базу в фоне;
   • посетитель (connectPublic) — читает только общую занятость (лимиты, число занятых мест),
     запись создаёт через функцию create_booking. Чужих записей не видит. */
(function(){
  "use strict";
  var KEY = "klubok_booking_demo_v2";
  var WD = ["Пн","Вт","Ср","Чт","Пт","Сб","Вс"];
  var MON = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];

  function pad(n){ return (n < 10 ? "0" : "") + n; }
  function iso(d){ return d.getFullYear() + "-" + pad(d.getMonth()+1) + "-" + pad(d.getDate()); }
  function parse(s){ var p = s.split("-"); return new Date(+p[0], p[1]-1, +p[2]); }
  function wdIdx(d){ return (d.getDay() + 6) % 7; }
  function label(s){ var d = parse(s); return WD[wdIdx(d)] + ", " + d.getDate() + " " + MON[d.getMonth()]; }

  // Ближайшие даты занятия. slots: [{wd:[0..6], time:"10:00"}]; у разового — date+time.
  function occurrences(ev, count){
    var today = iso(new Date());
    if(ev.date) return ev.date >= today ? [{ date: ev.date, time: ev.time || "", rowId: ev.id }] : [];
    var slots = ev.slots || [{ id: ev.id, wd: ev.wd || [], time: ev.time || "" }];
    var out = [], d = new Date();
    for(var i = 0; i < 70 && out.length < count; i++, d.setDate(d.getDate()+1)){
      slots.forEach(function(s){
        if((s.wd || []).indexOf(wdIdx(d)) === -1) return;
        if(i === 0 && s.time && s.time <= pad(d.getHours()) + ":" + pad(d.getMinutes())) return;
        out.push({ date: iso(d), time: s.time || "", rowId: s.id });
      });
    }
    return out.slice(0, count);
  }


  // ---------- Supabase ----------
  // Только демо-проект (booking/demo-config.js). Боевой Supabase Клубка здесь не используется.
  var CFG = window.KLUBOK_DEMO_DB || {};
  var SB_URL = CFG.url || "", SB_KEY = CFG.key || "";
  var R = null; // подключение: { owner, placeId, place, api, cache, pub, synced, q }
  var KV_NAME = {};
  function ls(k, empty){ try{ return JSON.parse(localStorage.getItem(k)) || empty; }catch(e){ return empty; } }
  function remoteOwner(){ return !!(R && R.owner); }

  function fail(e){
    console.error("booking sync:", e);
    window.dispatchEvent(new CustomEvent("klubok-sync-error", { detail: e && e.message || String(e) }));
  }
  function queue(fn){
    R.q = R.q.then(fn).catch(fail);
    return R.q;
  }
  function rowOfBooking(b){
    return { id:b.id, place_id:R.placeId, event_id:b.eventId || null, date:b.date || null, time:b.time || null,
      status:b.status || "new", pass_id:b.passId || null, data:b, updated_at:new Date().toISOString() };
  }
  function fromBooking(r){ return Object.assign({}, r.data, { id:r.id, status:r.status, eventId:r.event_id, date:r.date, time:r.time, place:R.place }); }
  function syncList(key){
    var rows = R.cache[key], table = key === KEY ? "demo_booking_records" : "demo_booking_passes";
    var prev = R.synced[key], next = {}, up = [], gone = [];
    rows.forEach(function(x){
      var row = key === KEY ? rowOfBooking(x) : { id:x.id, place_id:R.placeId, data:x };
      var sig = JSON.stringify(key === KEY ? Object.assign({}, row, { updated_at:0 }) : row);
      next[x.id] = sig;
      if(prev[x.id] !== sig) up.push(row);
    });
    Object.keys(prev).forEach(function(id){ if(!next[id]) gone.push(id); });
    R.synced[key] = next;
    if(!up.length && !gone.length) return;
    return queue(async function(){
      if(up.length) await R.api("/rest/v1/" + table + "?on_conflict=id", { method:"POST", json:up, headers:{ Prefer:"resolution=merge-duplicates,return=minimal" } });
      if(gone.length) await R.api("/rest/v1/" + table + "?id=in.(" + gone.map(function(id){ return encodeURIComponent('"' + id + '"'); }).join(",") + ")", { method:"DELETE" });
    });
  }
  function syncKv(key){
    var name = KV_NAME[key], v = R.cache[key];
    if(key === SKEY) v = v[R.place] || {};
    return queue(function(){
      return R.api("/rest/v1/demo_booking_kv?on_conflict=place_id,key", { method:"POST", json:{ place_id:R.placeId, key:name, value:v }, headers:{ Prefer:"resolution=merge-duplicates,return=minimal" } });
    });
  }
  // читать/писать ключ данных, где бы он ни лежал
  function read(k, empty){
    if(k === MKEY || !R) return ls(k, empty);
    if(R.owner) return R.cache[k] !== undefined ? R.cache[k] : empty;
    var kv = R.pub.kv;
    if(k === LKEY) return kv.limits || empty;
    if(k === CKEY) return kv.cutoff || empty;
    if(k === XKEY) return kv.closed || empty;
    if(k === OKEY) return kv.passtypes || empty;
    if(k === ONKEY) return kv.online || empty;
    return empty;
  }
  function put(k, v){
    if(k === MKEY || !R){ localStorage.setItem(k, JSON.stringify(v)); return; }
    if(!R.owner) return; // посетитель ничего не сохраняет
    R.cache[k] = v;
    if(k === KEY || k === PKEY) syncList(k); else syncKv(k);
  }

  // Кабинет: api(path, {method, json, headers}) — запрос с токеном вошедшего пользователя
  async function connectOwner(o){
    var id = "eq." + o.placeId, c = {};
    var rec = await o.api("/rest/v1/demo_booking_records?select=*&place_id=" + id + "&order=created_at&limit=5000");
    var pas = await o.api("/rest/v1/demo_booking_passes?select=*&place_id=" + id + "&limit=2000");
    var kv = await o.api("/rest/v1/demo_booking_kv?select=key,value&place_id=" + id);
    R = { owner:true, placeId:o.placeId, place:o.place, api:o.api, cache:c, synced:{}, q:Promise.resolve() };
    var m = {}; kv.forEach(function(x){ m[x.key] = x.value; });
    c[KEY] = rec.map(fromBooking);
    c[PKEY] = pas.map(function(r){ return Object.assign({}, r.data, { id:r.id }); });
    c[LKEY] = m.limits || {}; c[CKEY] = m.cutoff || {}; c[XKEY] = Array.isArray(m.closed) ? m.closed : [];
    c[OKEY] = m.passtypes || {};
    c[ONKEY] = m.online || {};
    c[SKEY] = {}; c[SKEY][o.place] = m.settings || {};
    R.synced[KEY] = {}; R.synced[PKEY] = {};
    c[KEY].forEach(function(b){ R.synced[KEY][b.id] = JSON.stringify(Object.assign({}, rowOfBooking(b), { updated_at:0 })); });
    c[PKEY].forEach(function(p){ R.synced[PKEY][p.id] = JSON.stringify({ id:p.id, place_id:o.placeId, data:p }); });
  }
  // Кабинет: подтянуть свежие записи (например, пришедшие с сайта). true — что-то изменилось
  async function refreshRemote(){
    if(!R || !R.owner) return false;
    await R.q;
    var rec = await R.api("/rest/v1/demo_booking_records?select=*&place_id=eq." + R.placeId + "&order=created_at&limit=5000");
    var next = rec.map(fromBooking), sigs = {}, changed = next.length !== R.cache[KEY].length;
    next.forEach(function(b){
      sigs[b.id] = JSON.stringify(Object.assign({}, rowOfBooking(b), { updated_at:0 }));
      if(R.synced[KEY][b.id] !== sigs[b.id]) changed = true;
    });
    if(changed){ R.cache[KEY] = next; R.synced[KEY] = sigs; }
    return changed;
  }
  // Сайт: общая занятость площадки без персональных данных
  async function connectPublic(place){
    if(R && R.owner) return;
    if(!SB_URL) return;
    var pub = { kv:{}, taken:{} };
    try{
      var res = await fetch(SB_URL + "/rest/v1/rpc/demo_booking_public", { method:"POST",
        headers:{ apikey:SB_KEY, Authorization:"Bearer " + SB_KEY, "Content-Type":"application/json" }, body:JSON.stringify({ p_place:place }) });
      if(res.ok){
        var j = await res.json();
        pub.kv = j.kv || {};
        (j.taken || []).forEach(function(t){ pub.taken[t.event_id + "|" + t.date] = t.n; });
      }
    }catch(e){ fail(e); }
    R = { owner:false, pub:pub };
  }
  // Сайт: создать запись. Ответ: { id, status } или бросает Error с понятным текстом
  async function createBooking(b){
    var data = {};
    ["title","child","age","parent","email","phone","tg","comment","source"].forEach(function(k){ data[k] = b[k] == null ? "" : String(b[k]).slice(0, 500); });
    var res = await fetch(SB_URL + "/rest/v1/rpc/demo_create_booking", { method:"POST",
      headers:{ apikey:SB_KEY, Authorization:"Bearer " + SB_KEY, "Content-Type":"application/json" },
      body:JSON.stringify({ p_place:b.place, p_event_id:b.eventId, p_date:b.date, p_time:b.time || "", p_data:data }) });
    var j = await res.json().catch(function(){ return {}; });
    if(!res.ok){
      var m = String(j.message || "");
      throw new Error(/full/.test(m) ? "Места на эту дату только что закончились" : /disabled/.test(m) ? "Онлайн-запись на эту площадку сейчас недоступна" : /closed/.test(m) ? "Запись на это занятие уже закрыта" : "Не удалось отправить заявку, попробуйте ещё раз");
    }
    if(R && !R.owner){ var k = b.eventId + "|" + b.date; R.pub.taken[k] = (R.pub.taken[k] || 0) + 1; }
    return Object.assign({}, b, j);
  }
  function isRemote(){ return !!R; }
  function configured(){ return !!SB_URL; }
  // онлайн-запись площадки: в демо всегда включена, в базе по умолчанию выключена
  function onlineOn(){ return R ? !!read(ONKEY, {}).on : true; }
  function setOnline(on){ if(R && R.owner) put(ONKEY, { on: !!on }); }

  function all(){
    if(R) return R.owner ? R.cache[KEY] : [];
    return ls(KEY, []);
  }
  function save(list){ put(KEY, list); }
  function add(b){
    var list = all();
    b.id = "b" + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
    b.createdAt = new Date().toISOString();
    list.push(b); save(list);
    return b;
  }
  function update(id, patch){
    save(all().map(function(b){ return b.id === id ? Object.assign({}, b, patch) : b; }));
  }

  // лимит мест на одно занятие; 0 — без лимита. В демо у Enter по умолчанию 8.
  var LKEY = KEY + "_limits";
  function limits(){ return read(LKEY, {}); }
  function limit(place, rowId){
    var v = limits()[rowId];
    return v === undefined ? (!R && place === "Enter" ? 8 : 0) : v;
  }
  function setLimit(rowIds, n){
    var l = limits(); rowIds.forEach(function(id){ l[id] = n; });
    put(LKEY, l);
  }
  function booked(rowId, date){
    if(R && !R.owner) return R.pub.taken[rowId + "|" + date] || 0;
    return all().filter(function(b){ return b.eventId === rowId && b.date === date && taken(b); }).length;
  }
  // свободных мест; null — лимита нет
  function left(place, rowId, date){
    var n = limit(place, rowId);
    return n ? Math.max(0, n - booked(rowId, date)) : null;
  }
  function seats(n){
    if(n === 0) return "Мест нет";
    var a = n % 10, b = n % 100;
    return n + (a === 1 && b !== 11 ? " место" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? " места" : " мест");
  }

  // место занято: отмена и поздняя отмена его освобождают
  function taken(b){ return b.status !== "cancelled" && b.status !== "burned"; }

  // настройки площадки
  var SKEY = KEY + "_settings", CKEY = KEY + "_cutoff", XKEY = KEY + "_closed", MKEY = KEY + "_mail";
  function settings(place){
    return Object.assign({ auto:false, emailOn:false, email:"", tgOn:false, tg:"", cancelHours:24 }, read(SKEY, {})[place] || {});
  }
  function setSettings(place, v){ var o = read(SKEY, {}); o[place] = v; put(SKEY, o); }

  // за сколько часов до начала закрывается запись; 0 — до самого начала
  function cutoff(rowId){ return read(CKEY, {})[rowId] || 0; }
  function setCutoff(rowIds, h){ var o = read(CKEY, {}); rowIds.forEach(function(id){ o[id] = h; }); put(CKEY, o); }
  function hoursUntil(date, time){
    var d = parse(date), t = (time || "23:59").split(":"); d.setHours(+t[0], +t[1] || 0, 0, 0);
    return (d - new Date()) / 36e5;
  }
  // отменённые студией занятия
  function isCancelled(rowId, date){ return read(XKEY, []).indexOf(rowId + "|" + date) !== -1; }
  // можно ли родителю записаться
  function isOpen(rowId, date, time){ return !isCancelled(rowId, date) && hoursUntil(date, time) > cutoff(rowId); }

  // ---------- письма и уведомления (в прототипе складываются в список, никуда не уходят) ----------
  function mails(){ return read(MKEY, []); }
  function send(m){
    var list = mails(); m.id = uid("m"); m.at = new Date().toISOString(); list.push(m);
    put(MKEY, list.slice(-200));
  }
  function when(b){ return label(b.date) + (b.time ? " · " + b.time : ""); }
  function notifyVenue(place, subject, text){
    var s = settings(place);
    if(s.emailOn && s.email) send({ place:place, channel:"email", to:s.email, role:"venue", subject:subject, text:text });
    if(s.tgOn && s.tg) send({ place:place, channel:"telegram", to:s.tg, role:"venue", subject:subject, text:text });
  }
  function notifyClient(b, subject, text, ids){
    if(!b.email) return false;
    send({ place:b.place, channel:"email", to:b.email, role:"client", subject:subject, text:text, bookings:ids || [] });
    return true;
  }
  function confirmMail(b){
    return notifyClient(b, "Запись подтверждена: " + b.title, b.child + " записан(а) в «" + b.place + "»: " + b.title + ", " + when(b) + ".", [b.id]);
  }
  function find(id){ return all().find(function(b){ return b.id === id; }); }
  function confirm(id){
    update(id, { status:"confirmed" });
    return confirmMail(find(id));
  }

  // by: "client" — родитель по кнопке из письма, "venue" — площадка
  function cancel(id, by){
    var b = find(id); if(!b || !taken(b)) return null;
    var late = by === "client" && b.status !== "new" && hoursUntil(b.date, b.time) < settings(b.place).cancelHours;
    var burn = late && !!b.passId;
    update(id, { status: burn ? "burned" : "cancelled" });
    var moved = null;
    if(b.passId){ if(!burn) moved = extendPass(b.passId); refreshHold(b.passId); }
    var tail = burn ? " Занятие по абонементу списано." : moved ? " Занятие по абонементу перенесено на " + when(moved) + "." : "";
    if(by === "client"){
      notifyVenue(b.place, "Отмена записи: " + b.child, b.title + ", " + when(b) + ". Родитель отменил запись." + tail);
      notifyClient(b, "Вы отменили запись: " + b.title, b.child + ", " + when(b) + "." + tail, moved ? [moved.id] : []);
    }
    else notifyClient(b, "Запись отменена: " + b.title, "Площадка «" + b.place + "» отменила запись на " + when(b) + "." + tail, moved ? [moved.id] : []);
    return { booking:b, burned:burn, moved:moved };
  }
  function cancelSession(place, rowId, date){
    var x = read(XKEY, []); x.push(rowId + "|" + date); put(XKEY, x);
    var list = all().filter(function(b){ return b.eventId === rowId && b.date === date && taken(b); });
    list.forEach(function(b){
      if(b.status === "hold") refreshHold(b.passId); else cancel(b.id, "venue");
    });
    return list.filter(function(b){ return b.status !== "hold"; }).length;
  }

  // ---------- абонементы: места занимаются сразу на все оплаченные занятия ----------
  // slots: [{rowId, wd:0..6, time}]
  function walk(slots, from, count, accept){
    var out = [], d = parse(from);
    var sorted = slots.slice().sort(function(a,b){ return a.time.localeCompare(b.time); });
    for(var i = 0; i < 400 && out.length < count; i++, d.setDate(d.getDate()+1)){
      sorted.forEach(function(s){
        if(out.length >= count || wdIdx(d) !== s.wd) return;
        var o = { rowId:s.rowId, date:iso(d), time:s.time };
        if(!isCancelled(o.rowId, o.date) && (!accept || accept(o))) out.push(o);
      });
    }
    return out;
  }
  function findPass(id){ return passes().find(function(p){ return p.id === id; }); }
  function passRecords(id){ return all().filter(function(b){ return b.passId === id; }); }
  // один клиент = ребёнок + контакт родителя
  function clientKey(b){
    return b.client || [b.child, String(b.phone || "").replace(/\D/g, "") || b.tg || b.parent || ""].join("|").trim().toLowerCase();
  }
  function own(p, o){
    return all().find(function(b){ return b.eventId === o.rowId && b.date === o.date && b.place === p.place && clientKey(b) === p.client && taken(b) && b.status !== "hold"; });
  }
  function record(p, o, status){
    return add(Object.assign({}, p.contact, { passId:p.id, client:p.client, eventId:o.rowId, title:p.title, place:p.place, date:o.date, time:o.time, source:"pass", status:status }));
  }
  // даты будущего абонемента; full — мест уже нет
  function planPass(p, over){
    var full = [];
    var dates = walk(p.slots, p.from, p.total, function(o){
      if(own(p, o)) return !own(p, o).passId;
      if(hoursUntil(o.date, o.time) > 0 && left(p.place, o.rowId, o.date) === 0){ full.push(o); return !!over; }
      return true;
    });
    return { dates:dates, full:full };
  }
  function issuePass(p, over){
    var plan = planPass(p, over);
    var list = passes(); p.id = uid("p"); p.createdAt = new Date().toISOString(); list.push(p); savePasses(list);
    var made = plan.dates.map(function(o){
      var was = own(p, o);
      if(was){ update(was.id, { passId:p.id, client:p.client, status: was.status === "new" ? "confirmed" : was.status }); return find(was.id); }
      return record(p, o, "confirmed");
    });
    refreshHold(p.id);
    var ahead = made.filter(function(b){ return hoursUntil(b.date, b.time) > 0; });
    if(ahead.length) notifyClient(ahead[0], "Абонемент: " + p.title, "Места для " + p.contact.child + " заняты на " + ahead.map(when).join(", ") + ".", ahead.map(function(b){ return b.id; }));
    return p;
  }
  function lastOf(id){
    return passRecords(id).filter(function(b){ return b.status !== "hold"; }).sort(function(a,b){ return (a.date + a.time).localeCompare(b.date + b.time); }).pop();
  }
  function nextAfter(p){
    var last = lastOf(p.id), from = last ? last.date : p.from, today = iso(new Date());
    return walk(p.slots, from < today ? today : from, 1, function(o){
      return (!last || o.date + o.time > last.date + last.time) && hoursUntil(o.date, o.time) > 0 && !own(p, o) && left(p.place, o.rowId, o.date) !== 0;
    })[0];
  }
  function dropHold(id){ save(all().filter(function(b){ return !(b.passId === id && b.status === "hold"); })); }
  function extendPass(id){
    var p = findPass(id); if(!p) return null;
    dropHold(id);
    var o = nextAfter(p);
    return o ? record(p, o, "confirmed") : null;
  }
  // после последнего занятия место держится ещё на одну дату — «ждём продления»
  function refreshHold(id){
    var p = findPass(id); if(!p) return;
    dropHold(id);
    if(p.released) return;
    var o = nextAfter(p);
    if(o) record(p, o, "hold");
  }
  function releaseHold(id){
    savePasses(passes().map(function(p){ return p.id === id ? Object.assign({}, p, { released:true }) : p; }));
    dropHold(id);
  }
  function removePass(id){
    save(all().filter(function(b){ return !(b.passId === id && (b.status === "hold" || (b.status === "confirmed" && hoursUntil(b.date, b.time) > 0))); }));
    savePasses(passes().filter(function(p){ return p.id !== id; }));
  }

  // абонементы: варианты у кружка [{n: занятий, price}] и выданные клиентам
  var OKEY = KEY + "_passtypes", PKEY = KEY + "_passes";
  var ONKEY = KEY + "_online";
  KV_NAME[ONKEY] = "online";
  KV_NAME[LKEY] = "limits"; KV_NAME[CKEY] = "cutoff"; KV_NAME[XKEY] = "closed"; KV_NAME[OKEY] = "passtypes"; KV_NAME[SKEY] = "settings";
  function passTypes(rowId){ return read(OKEY, {})[rowId] || []; }
  function setPassTypes(rowIds, types){
    var o = read(OKEY, {}); rowIds.forEach(function(id){ o[id] = types; });
    put(OKEY, o);
  }
  function passes(){ return read(PKEY, []); }
  function savePasses(list){ put(PKEY, list); }
  function uid(p){ return p + Date.now().toString(36) + Math.random().toString(36).slice(2,6); }

  window.KlubokBookingStore = {
    OKEY: OKEY, PKEY: PKEY, passTypes: passTypes, setPassTypes: setPassTypes, passes: passes, savePasses: savePasses,
    SKEY: SKEY, CKEY: CKEY, XKEY: XKEY, MKEY: MKEY, taken: taken, settings: settings, setSettings: setSettings, cutoff: cutoff, setCutoff: setCutoff,
    hoursUntil: hoursUntil, isCancelled: isCancelled, isOpen: isOpen, mails: mails, notifyVenue: notifyVenue, confirmMail: confirmMail, confirm: confirm,
    cancel: cancel, cancelSession: cancelSession, planPass: planPass, issuePass: issuePass, removePass: removePass, releaseHold: releaseHold, find: find, clientKey: clientKey,
    limit: limit, setLimit: setLimit, booked: booked, left: left, seats: seats, LKEY: LKEY,
    connectOwner: connectOwner, refreshRemote: refreshRemote, onlineOn: onlineOn, setOnline: setOnline, connectPublic: connectPublic, createBooking: createBooking, isRemote: isRemote, configured: configured,
    KEY: KEY, all: all, save: save, add: add, update: update,
    occurrences: occurrences, dateLabel: label, iso: iso
  };
})();
