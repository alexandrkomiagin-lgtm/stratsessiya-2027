// Стратсессия 2027: приём заявок с сайтов + Telegram-бот + Google Таблица + amoCRM
import { Database } from "bun:sqlite";

const E = Bun.env;
const TG = `${E.TG_API || "https://api.telegram.org"}/bot${E.BOT_TOKEN || ""}`;
const AMO = E.AMO_API || `https://${E.AMO_DOMAIN || "aleksandrkomiagin.amocrm.ru"}`;
const SHEET = E.SHEET_URL || "";
const TEAM = (E.TEAM_USERNAMES || "").toLowerCase().split(",").map((s) => s.trim().replace(/^@/, "")).filter(Boolean);
const ORIGINS = (E.ORIGINS || "https://alexandrkomiagin-lgtm.github.io").split(",").map((s) => s.trim());
const SITE = "https://alexandrkomiagin-lgtm.github.io/stratsessiya-2027/";
const POLICY = "https://aleksandrkomyagin.ru/politic", CONSENT = "https://aleksandrkomyagin.ru/soglasie";
const now = () => (E.FAKE_NOW ? Date.parse(E.FAKE_NOW) : Date.now());

const db = new Database(E.DB || "/data/bot.sqlite", { create: true });
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY, created INTEGER, name TEXT, phone TEXT, email TEXT, tg TEXT, mode TEXT, biz TEXT, news INTEGER, site TEXT,
 chat INTEGER, username TEXT, opened INTEGER, registered INTEGER, paid INTEGER, stopped INTEGER DEFAULT 0, razbor TEXT, niche TEXT, revenue TEXT, question TEXT,
 step TEXT, lastmsg INTEGER DEFAULT 0, sheet INTEGER DEFAULT 0, amo INTEGER, amofail INTEGER DEFAULT 0, amostage TEXT, amonote TEXT);
CREATE INDEX IF NOT EXISTS leads_chat ON leads(chat);
CREATE TABLE IF NOT EXISTS sent(lead TEXT, key TEXT, at INTEGER, PRIMARY KEY(lead,key));
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS relay(chat INTEGER, msg INTEGER, target INTEGER, PRIMARY KEY(chat,msg));`);
const kv = (k: string) => (db.query("SELECT v FROM kv WHERE k=?").get(k) as any)?.v ?? "";
const setkv = (k: string, v: string) => db.run("INSERT INTO kv VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", [k, v]);
type Lead = Record<string, any>;
const byId = (id: string) => db.query("SELECT * FROM leads WHERE id=?").get(id) as Lead | null;
const byChat = (c: number) => db.query("SELECT * FROM leads WHERE chat=? ORDER BY created DESC LIMIT 1").get(c) as Lead | null;
const upd = (id: string, o: Lead) => { const k = Object.keys(o); db.run(`UPDATE leads SET ${k.map((x) => x + "=?").join(",")} WHERE id=?`, [...k.map((x) => o[x]), id]); return byId(id)!; };
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cut = (s: any, n: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
const first = (l: Lead) => esc(cut(l.name, 60).split(/\s+/)[0] || "");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------- Telegram ----------
let BOT = "";
async function tg(method: string, body: any = {}, timeout = 15000): Promise<any> {
  const r = await fetch(`${TG}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  return r.json();
}
type Btn = [string, string][]; // [текст, данные или ссылка]
const kb = (rows: Btn[]) => ({ inline_keyboard: rows.map((r) => r.map(([text, d]) => (d.startsWith("http") ? { text, url: d } : { text, callback_data: d }))) });
async function say(chat: number, text: string, rows?: Btn[], extra: any = {}) {
  const r = await tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(rows ? { reply_markup: kb(rows) } : {}), ...extra });
  if (!r.ok) { console.error("sendMessage", r.error_code, r.description); if (r.error_code === 403) db.run("UPDATE leads SET stopped=1 WHERE chat=?", [chat]); }
  return r;
}
async function team(text: string, rows?: Btn[], target?: number) {
  const c = +kv("team"); if (!c || !BOT) return;
  const r = await say(c, text, rows);
  if (r.ok && target) db.run("INSERT OR REPLACE INTO relay VALUES(?,?,?)", [c, r.result.message_id, target]);
}
const card = (l: Lead) => [`<b>${esc(l.name)}</b>`, l.phone && `Телефон: +${esc(l.phone)}`, l.email && `Почта: ${esc(l.email)}`, (l.username || l.tg) && `Telegram: @${esc(String(l.username || l.tg).replace(/^@/, ""))}`,
  l.razbor && `Разбор: ${esc(l.razbor)}`, (l.niche || l.biz) && `Бизнес: ${esc(l.niche || l.biz)}`, l.revenue && `Выручка в месяц: ${esc(l.revenue)}`, l.question && `Вопрос на 2027: ${esc(l.question)}`].filter(Boolean).join("\n");

// ---------- Тексты ----------
const PROGRAM = `<b>Программа стратегической сессии</b>

<b>8 января, пятница. Итоги 2026</b>
Раскладываем год по месяцам: сколько заработал бизнес, сколько осталось вам, какие решения сработали и сколько стоили ошибки.

<b>9 января, суббота. Цели и система показателей</b>
Ставим цель в чистой прибыли и связываем её с клиентами, процессами и командой. У каждого показателя есть ответственный и срок.

<b>10 января, воскресенье. План 2027 и разборы</b>
Собираем план на первый квартал и задачи на январь. Александр разбирает бизнесы участников.`;
const PREP = `<b>Что подготовить к 8 января</b>

1. Выручку и расходы 2026 года по месяцам. Хватит выписки из банка.
2. Чистую прибыль: сколько в итоге осталось вам.
3. Список долгов, кредитов и рассрочек с датами.
4. Состав команды: кто за что отвечает.
5. Три решения 2026 года, которые принесли деньги, и три ошибки.

Всё это нужно вам самим на сессии, присылать сюда ничего не надо.`;
const MENU: Btn[] = [[["Программа по дням", "program"], ["Что подготовить", "prep"]], [["Задать вопрос", "ask"]]];
const REG: Btn[] = [[["Зарегистрироваться", "reg"]], ...MENU];
const FACTS = `8, 9 и 10 января, онлайн в Zoom\n10 000 ₽ за все три дня`;
const when = () => (kv("time") ? `\nНачало: ${esc(kv("time"))}` : "");
const zoom = (l: Lead) => (l.paid && kv("zoom") ? `\n\nСсылка на Zoom: ${esc(kv("zoom"))}` : "");

const WELCOME = (l: Lead) => `${first(l)}, здравствуйте! Это бот стратегической сессии с Александром Комягиным. Вашу заявку получили.

${FACTS}

Осталось закрепить участие: нажмите «Зарегистрироваться» и ответьте на четыре коротких вопроса. По ответам Александр готовится к разборам.`;

// Цепочка сообщений. who: new = открыл бота, но не зарегистрировался; reg = зарегистрировался
const msk = (d: string) => Date.parse(d + "+03:00");
const H = 3600e3;
type Step = { key: string; who: "new" | "reg"; at: (l: Lead) => number; until: number; text: (l: Lead) => string; rows?: Btn[] };
const CHAIN: Step[] = [
  { key: "n1", who: "new", at: (l) => l.opened + H, until: msk("2027-01-07T18:00:00"), rows: REG,
    text: (l) => `${first(l)}, заявка есть, а регистрация ещё не закончена. Нажмите «Зарегистрироваться», это займёт минуту. Если остались вопросы, напишите их прямо сюда, команда ответит.` },
  { key: "n2", who: "new", at: (l) => l.opened + 24 * H, until: msk("2027-01-07T18:00:00"), rows: REG,
    text: () => `Три дня сессии коротко:\n\n8 января считаем итоги 2026 года.\n9 января ставим цели и собираем систему показателей.\n10 января пишем план 2027, Александр разбирает участников.\n\nПойдёте с нами?` },
  { key: "n3", who: "new", at: () => msk("2027-01-07T12:00:00"), until: msk("2027-01-08T09:00:00"), rows: REG,
    text: (l) => `${first(l)}, завтра начинается стратегическая сессия. Если планируете участвовать, зарегистрируйтесь сегодня.` },
  { key: "r1", who: "reg", at: () => msk("2027-01-02T12:00:00"), until: msk("2027-01-07T12:00:00"),
    text: (l) => `${first(l)}, начинаем готовиться к сессии. Шаг 1 из 2: цифры 2026 года.\n\nСоберите по месяцам выручку, расходы и то, что осталось вам. Хватит выписки из банка и часа времени. С этими цифрами мы начнём 8 января.`, rows: [[["Полный список", "prep"], ["Задать вопрос", "ask"]]] },
  { key: "r2", who: "reg", at: () => msk("2027-01-05T12:00:00"), until: msk("2027-01-08T08:00:00"),
    text: () => `Шаг 2 из 2: заготовка для системы показателей.\n\nЗапишите по одной цифре, которую хотите видеть к концу 2027 года:\n\nДеньги: чистая прибыль за год.\nКлиенты: сколько их и сколько возвращаются.\nПроцессы: что должно работать быстрее.\nКоманда: что делают без вас.\n\n9 января превратим это в таблицу с ответственными и сроками.`, rows: [[["Задать вопрос", "ask"]]] },
  { key: "r3", who: "reg", at: () => msk("2027-01-07T18:00:00"), until: msk("2027-01-08T08:00:00"),
    text: (l) => `${first(l)}, завтра начинаем. Первый день про итоги 2026 года, держите под рукой цифры по месяцам.${when()}${zoom(l)}`, rows: MENU },
  { key: "d1", who: "reg", at: () => msk("2027-01-08T09:00:00"), until: msk("2027-01-08T15:00:00"),
    text: (l) => `Доброе утро! Сегодня первый день: итоги 2026. К вечеру у вас будет весь год на одном листе.${when()}${zoom(l)}` },
  { key: "d2", who: "reg", at: () => msk("2027-01-09T09:00:00"), until: msk("2027-01-09T15:00:00"),
    text: (l) => `Второй день: цели и система показателей. Возьмите заготовку из четырёх цифр: деньги, клиенты, процессы, команда.${when()}${zoom(l)}` },
  { key: "d3", who: "reg", at: () => msk("2027-01-10T09:00:00"), until: msk("2027-01-10T15:00:00"),
    text: (l) => `Третий день: план 2027 и разборы участников. Сегодня цели превращаются в задачи на январь.${when()}${zoom(l)}` },
  { key: "f1", who: "reg", at: () => msk("2027-01-11T12:00:00"), until: msk("2027-01-13T20:00:00"),
    text: (l) => `${first(l)}, как прошёл первый рабочий день с новым планом? Напишите одной фразой, что забрали с сессии. Александр прочитает.` },
];
async function runChain() {
  if (!BOT) return;
  const t = now(), hour = new Date(t + 3 * H).getUTCHours();
  if (hour < 9 || hour >= 21) return; // ночью не пишем
  const people = db.query("SELECT * FROM leads WHERE chat IS NOT NULL AND stopped=0 AND id IN (SELECT id FROM (SELECT id, MAX(created) FROM leads WHERE chat IS NOT NULL GROUP BY chat))").all() as Lead[];
  for (const l of people) {
    if (l.step || t - l.lastmsg < 50 * 60e3) continue; // не перебиваем анкету и живой разговор
    for (const s of CHAIN) {
      if ((s.who === "reg") !== !!l.registered) continue;
      if (t < s.at(l) || t >= s.until) continue;
      if (db.query("SELECT 1 FROM sent WHERE lead=? AND key=?").get(l.id, s.key)) continue;
      db.run("INSERT INTO sent VALUES(?,?,?)", [l.id, s.key, t]);
      upd(l.id, { lastmsg: t });
      await say(l.chat, s.text(l), s.rows);
      await sleep(E.FAKE_NOW ? 0 : 400);
      break;
    }
  }
}

// ---------- Google Таблица и amoCRM ----------
const srcLine = (l: Lead) => ["Стратсессия 8-10 января", l.mode, l.tg && `Telegram: ${l.tg}`, l.biz && `Бизнес: ${l.biz}`, l.site].filter(Boolean).join(" | ");
async function toSheet(l: Lead) {
  if (!SHEET) return;
  const r = await fetch(SHEET, { method: "POST", body: JSON.stringify({ name: String(l.name).replace(/^[=+\-@\s]+/, ""), phone: l.phone, email: l.email, offerAgreement: false, personalDataAgreement: true, mailingAgreement: !!l.news, mediaAgreement: false, source: srcLine(l) }), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("sheet " + r.status);
  upd(l.id, { sheet: 1 });
}
const STAGES: Record<string, string> = { new: "Заявка с сайта", open: "Открыл бота", reg: "Зарегистрировался", paid: "Оплатил" };
async function amo(method: string, path: string, body?: any) {
  const r = await fetch(`${AMO}/api/v4${path}`, { method, headers: { Authorization: `Bearer ${E.AMO_TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`amo ${method} ${path.split("?")[0]} ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
}
let pipe: { id: number; st: Record<string, number> } | null = null, amoErr = "";
async function pipeline() {
  if (pipe) return pipe;
  const find = async () => ((await amo("GET", "/leads/pipelines"))._embedded.pipelines as any[]).find((p) => p.name === "Стратсессия 2027");
  let p = await find();
  if (!p) {
    const colors = ["#99ccff", "#ffff99", "#ffcc66", "#deff81"];
    const statuses = Object.values(STAGES).map((name, i) => ({ name, sort: (i + 1) * 10, ...(E.AMO_COLORS ? { color: colors[i] } : {}) }));
    await amo("POST", "/leads/pipelines", [{ name: "Стратсессия 2027", is_main: false, is_unsorted_on: false, sort: 500, _embedded: { statuses } }]);
    p = await find();
  }
  const st: Record<string, number> = {};
  for (const [k, n] of Object.entries(STAGES)) st[k] = p._embedded.statuses.find((s: any) => s.name === n)?.id;
  if (!st.new) throw new Error("amo: нет этапа «Заявка с сайта»");
  return (pipe = { id: p.id, st });
}
const stageOf = (l: Lead) => (l.paid ? "paid" : l.registered ? "reg" : l.opened ? "open" : "new");
const noteOf = (l: Lead) => [l.mode && `Формат: ${l.mode}`, l.razbor && `Разбор: ${l.razbor}`, l.tg && `Telegram с сайта: ${l.tg}`, l.username && `Telegram: @${l.username}`, l.biz && `С сайта: ${l.biz}`, l.niche && `Ниша: ${l.niche}`, l.revenue && `Выручка в месяц: ${l.revenue}`, l.question && `Вопрос на 2027: ${l.question}`, l.site && `Источник: ${l.site}`].filter(Boolean).join("\n");
async function toAmo(l: Lead) {
  if (!E.AMO_TOKEN) return;
  const p = await pipeline(), stage = stageOf(l);
  if (!l.amo) {
    const fields = [l.phone && { field_code: "PHONE", values: [{ value: "+" + l.phone, enum_code: "MOB" }] }, l.email && { field_code: "EMAIL", values: [{ value: l.email, enum_code: "WORK" }] }].filter(Boolean);
    const r = await amo("POST", "/leads/complex", [{ name: `Стратсессия 2027: ${l.name}`, price: 10000, pipeline_id: p.id, status_id: p.st[stage] || p.st.new, _embedded: { tags: [{ name: "Стратсессия 2027" }], contacts: [{ first_name: l.name, custom_fields_values: fields }] } }]);
    l = upd(l.id, { amo: r[0].id, amostage: stage });
  } else if (l.amostage !== stage && p.st[stage]) {
    await amo("PATCH", `/leads/${l.amo}`, { pipeline_id: p.id, status_id: p.st[stage] });
    l = upd(l.id, { amostage: stage });
  }
  const note = noteOf(l);
  if (note && note !== l.amonote && !l.step) { await amo("POST", `/leads/${l.amo}/notes`, [{ note_type: "common", params: { text: note } }]); upd(l.id, { amonote: note }); }
}
let syncing = false;
async function sync() {
  if (syncing) return; syncing = true;
  try {
    for (const l of db.query("SELECT * FROM leads WHERE sheet=0 ORDER BY created LIMIT 20").all() as Lead[]) await toSheet(l).catch((e) => console.error(String(e)));
    if (E.AMO_TOKEN) {
      amoErr = "";
      await pipeline().catch((e) => { amoErr = String(e); console.error(amoErr); });
      if (!amoErr) for (const l of db.query("SELECT * FROM leads WHERE amofail<20 ORDER BY created DESC LIMIT 500").all() as Lead[]) {
        if (l.amo && l.amostage === stageOf(l) && (l.step || noteOf(l) === (l.amonote || ""))) continue;
        await toAmo(l).catch((e) => { amoErr = String(e); console.error(amoErr); upd(l.id, { amofail: l.amofail + 1 }); });
        await sleep(200);
      }
    }
  } finally { syncing = false; }
}

// ---------- Диалог ----------
const Q: Record<string, (c: number) => Promise<any>> = {
  razbor: (c) => say(c, "Вопрос 1 из 4. Хотите, чтобы Александр разобрал ваш бизнес на сессии?", [[["Хочу на разбор", "rz:1"], ["Буду слушать", "rz:0"]]]),
  niche: (c) => say(c, "Вопрос 2 из 4. Чем занимаетесь? Напишите одной фразой: ниша и что продаёте."),
  revenue: (c) => say(c, "Вопрос 3 из 4. Какая выручка в месяц?", [[["До 300 тыс. ₽", "rv:0"], ["300 тыс. – 1 млн ₽", "rv:1"]], [["1–3 млн ₽", "rv:2"], ["Больше 3 млн ₽", "rv:3"]]]),
  question: (c) => say(c, "Вопрос 4 из 4. Какой главный вопрос хотите решить на 2027 год?"),
};
const REV = ["до 300 тыс. ₽", "300 тыс. – 1 млн ₽", "1–3 млн ₽", "больше 3 млн ₽"];
async function register(l: Lead) {
  if (l.registered) return say(l.chat, "Вы уже зарегистрированы. Время начала, оплату и ссылку на Zoom пришлём сюда.", MENU);
  l = upd(l.id, { registered: now(), step: "razbor" });
  await say(l.chat, `Готово, ${first(l)}, вы в списке участников.\n\nОплату, время начала и ссылку на Zoom пришлём сюда, в этот чат. Теперь четыре коротких вопроса.`);
  await Q.razbor(l.chat);
  await team(`Регистрация на стратсессию\n${card(l)}`, [[["Оплата пришла", "paid:" + l.id]]], l.chat);
  sync();
}
async function finish(l: Lead) {
  l = upd(l.id, { step: null });
  await say(l.chat, "Спасибо, анкету передали Александру. До 8 января соберите цифры 2026 года, список по кнопке ниже.", MENU);
  await team(`Анкета заполнена\n${card(l)}`, l.paid ? undefined : [[["Оплата пришла", "paid:" + l.id]]], l.chat);
  sync();
}
const isTeam = (m: any) => m.chat.type === "private" ? TEAM.includes((m.from?.username || "").toLowerCase()) : String(m.chat.id) === kv("team");
async function teamCmd(m: any): Promise<boolean> {
  const c = m.chat.id, [cmd, ...rest] = (m.text || "").split(/\s+/), arg = (m.text || "").slice(cmd.length).trim(), name = cmd.split("@")[0];
  if (m.reply_to_message) {
    const r = db.query("SELECT target FROM relay WHERE chat=? AND msg=?").get(c, m.reply_to_message.message_id) as any;
    if (r && !name.startsWith("/")) { const s = await say(r.target, esc(m.text || "")); db.run("UPDATE leads SET lastmsg=? WHERE chat=?", [now(), r.target]); await say(c, s.ok ? "Ответ отправлен." : "Не доставлено: человек остановил бота."); return true; }
  }
  if (name === "/team") { setkv("team", String(c)); await say(c, "Уведомления о заявках, регистрациях и вопросах будут приходить сюда.\n\nОтветить участнику: ответьте (Reply) на его карточку.\n/stats сколько заявок и регистраций\n/list список участников\n/time 11:00 по Москве\n/zoom ссылка (уходит только тем, у кого отмечена оплата)\n/send текст: рассылка зарегистрированным"); return true; }
  if (name === "/stats") {
    const s = db.query("SELECT COUNT(*) a, SUM(opened>0) o, SUM(registered>0) r, SUM(razbor='хочет') z, SUM(paid>0) p, SUM(sheet=0) ns, SUM(amo IS NULL) na FROM leads").get() as any;
    await say(c, `Заявок: ${s.a}\nОткрыли бота: ${s.o || 0}\nЗарегистрировались: ${s.r || 0}\nХотят на разбор: ${s.z || 0}\nОплатили: ${s.p || 0}${s.ns ? `\nНе дошли до таблицы: ${s.ns}` : ""}${s.na ? `\nНе дошли до amoCRM: ${s.na}` : ""}\n\nНачало: ${esc(kv("time") || "не задано")}\nZoom: ${esc(kv("zoom") || "не задан")}`); return true;
  }
  if (name === "/list") {
    const r = db.query("SELECT * FROM leads WHERE registered>0 ORDER BY registered").all() as Lead[];
    const lines = r.map((l, i) => `${i + 1}. ${esc(l.name)}, +${esc(l.phone)}${l.username ? ", @" + esc(l.username) : ""}${l.razbor === "хочет" ? ", разбор" : ""}${l.paid ? ", оплачено" : ""}`);
    for (let i = 0; i < Math.max(1, lines.length); i += 40) await say(c, lines.slice(i, i + 40).join("\n") || "Пока никто не зарегистрировался."); return true;
  }
  if (name === "/time" || name === "/zoom") {
    if (!arg) { await say(c, `Напишите значение после команды, например: ${name === "/time" ? "/time 11:00 по Москве" : "/zoom https://zoom.us/j/..."}`); return true; }
    if (name === "/zoom" && !/^https:\/\/\S+$/.test(arg)) { await say(c, "Нужна ссылка, которая начинается с https://"); return true; }
    setkv(name.slice(1), arg); await say(c, "Сохранено, попадёт в напоминания."); return true;
  }
  if (name === "/send") {
    if (!arg) { await say(c, "Напишите текст после /send."); return true; }
    const n = (db.query("SELECT COUNT(DISTINCT chat) n FROM leads WHERE registered>0 AND stopped=0").get() as any).n;
    setkv("draft", arg); await say(c, `Получат ${n} чел.:\n\n${esc(arg)}`, [[["Отправить", "send:go"], ["Отменить", "send:no"]]]); return true;
  }
  return false;
}
async function onMessage(m: any) {
  const c = m.chat.id, text = (m.text || "").trim();
  if (m.chat.type !== "private" && !/^\/team/.test(text) && String(c) !== kv("team")) return;
  if (/^\/team/.test(text) ? TEAM.includes((m.from?.username || "").toLowerCase()) : isTeam(m)) { if (await teamCmd(m)) return; }
  if (m.chat.type !== "private") return;
  const uname = m.from?.username || null;
  let l = byChat(c);
  if (text.startsWith("/start")) {
    const id = text.split(/\s+/)[1], hit = id && /^[a-f0-9]{16}$/.test(id) ? byId(id) : null;
    if (hit && (!hit.chat || hit.chat === c)) {
      const old = l && l.id !== hit.id ? l : null;
      l = upd(hit.id, { chat: c, username: uname, opened: hit.opened || now(), stopped: 0, lastmsg: now(), ...(old?.registered ? { registered: old.registered, paid: old.paid, razbor: old.razbor, niche: old.niche, revenue: old.revenue, question: old.question } : {}) });
      sync();
    }
    if (!l) {
      l = { id: newId() } as Lead;
      db.run("INSERT INTO leads(id,created,name,phone,email,tg,mode,site,chat,username,opened,step,lastmsg,sheet,amofail) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,2,99)", [l.id, now(), cut(m.from?.first_name, 60) || "Гость", "", "", uname ? "@" + uname : "", "", "Telegram-бот", c, uname, now(), null, now()]);
      return say(c, `Здравствуйте! Это бот стратегической сессии с Александром Комягиным.\n\n${FACTS}\n\nЧтобы участвовать, нажмите «Зарегистрироваться». Нажимая кнопку, вы даёте <a href="${CONSENT}">согласие на обработку персональных данных</a> по <a href="${POLICY}">Политике конфиденциальности</a>.`, REG);
    }
    upd(l.id, { stopped: 0 });
    return l.registered ? say(c, `С возвращением, ${first(l)}. Вы зарегистрированы.\n\n${FACTS}${when()}${zoom(l)}`, MENU) : say(c, WELCOME(l), REG);
  }
  if (!l) return say(c, "Нажмите /start, и я расскажу про стратегическую сессию.");
  l = upd(l.id, { lastmsg: now(), username: uname });
  if (text === "/stop") { upd(l.id, { stopped: 1 }); return say(c, "Больше писать не буду. Чтобы вернуться, нажмите /start."); }
  if (text === "/program") return say(c, PROGRAM, l.registered ? MENU : REG);
  if (l.step === "phone" && (m.contact || text)) {
    let d = String(m.contact?.phone_number || text).replace(/\D/g, ""); if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1);
    if (d.length < 10 || d.length > 15) return say(c, "Нужен номер целиком, с кодом страны. Например: +7 999 123 45 67");
    l = upd(l.id, { phone: d, step: null, sheet: 0, amofail: 0 });
    await tg("sendMessage", { chat_id: c, text: "Номер записали.", reply_markup: { remove_keyboard: true } });
    return register(l);
  }
  if (!text) return say(c, "Я читаю только текст. Напишите словами, пожалуйста.");
  if (l.step === "niche") { upd(l.id, { niche: cut(text, 400), step: "revenue" }); return Q.revenue(c); }
  if (l.step === "question") return finish(upd(l.id, { question: cut(text, 800) }));
  if (l.step === "razbor" || l.step === "revenue") return Q[l.step](c);
  // всё остальное считаем вопросом команде
  upd(l.id, { step: null });
  await team(`Вопрос от участника\n${card(l)}\n\n${esc(cut(text, 3000))}\n\nЧтобы ответить, нажмите Reply на это сообщение.`, undefined, c);
  return say(c, "Передали команде Александра, ответ придёт сюда.", l.registered ? undefined : [[["Зарегистрироваться", "reg"]]]);
}
async function onButton(q: any) {
  tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
  if (!q.message) return;
  const c = q.message.chat.id, d = q.data || "", fromTeam = String(c) === kv("team") && (q.message.chat.type !== "private" || TEAM.includes((q.from?.username || "").toLowerCase()));
  const drop = () => tg("editMessageReplyMarkup", { chat_id: c, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  if (d.startsWith("paid:") && fromTeam) {
    let p = byId(d.slice(5)); if (!p || p.paid) return;
    p = upd(p.id, { paid: now() }); drop();
    await say(p.chat, `${first(p)}, оплату получили, место за вами.${when()}${zoom(p) || "\n\nСсылку на Zoom пришлём перед началом."}`, MENU);
    await say(c, `Отметили оплату: ${esc(p.name)}.`); sync(); return;
  }
  if (d.startsWith("send:") && fromTeam) {
    const t = kv("draft"); setkv("draft", ""); drop();
    if (d !== "send:go" || !t) return say(c, "Рассылку отменили.");
    let ok = 0; const all = db.query("SELECT DISTINCT chat FROM leads WHERE registered>0 AND stopped=0").all() as any[];
    for (const r of all) { if ((await say(r.chat, esc(t))).ok) ok++; await sleep(80); }
    return say(c, `Доставлено: ${ok} из ${all.length}.`);
  }
  let l = byChat(c); if (!l) return say(c, "Нажмите /start.");
  l = upd(l.id, { lastmsg: now() });
  if (d === "program") return say(c, PROGRAM, l.registered ? [[["Что подготовить", "prep"], ["Задать вопрос", "ask"]]] : REG);
  if (d === "prep") return say(c, PREP, l.registered ? [[["Программа по дням", "program"], ["Задать вопрос", "ask"]]] : REG);
  if (d === "ask") return say(c, "Напишите вопрос одним сообщением, команда Александра ответит здесь.");
  if (d === "reg") {
    if (!l.phone) { upd(l.id, { step: "phone" }); return say(c, "Оставьте номер телефона: нажмите кнопку внизу или напишите его сообщением.", undefined, { reply_markup: { keyboard: [[{ text: "Отправить мой номер", request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } }); }
    return register(l);
  }
  if (d.startsWith("rz:") && l.step === "razbor") { drop(); upd(l.id, { razbor: d === "rz:1" ? "хочет" : "нет, будет слушать", step: "niche" }); return Q.niche(c); }
  if (d.startsWith("rv:") && l.step === "revenue") { drop(); upd(l.id, { revenue: REV[+d[3]] || "", step: "question" }); return Q.question(c); }
}
async function poll() {
  if (!E.BOT_TOKEN) return console.log("BOT_TOKEN не задан: бот ждёт токен, заявки принимаются");
  for (;;) {
    try {
      if (!BOT) {
        const me = await tg("getMe"); if (!me.ok) throw new Error("getMe " + me.description);
        await tg("deleteWebhook"); await tg("setMyCommands", { commands: [{ command: "start", description: "Начать" }, { command: "program", description: "Программа по дням" }, { command: "stop", description: "Не присылать сообщения" }] });
        BOT = me.result.username; console.log("Бот запущен: @" + BOT);
      }
      const r = await tg("getUpdates", { offset: +(kv("offset") || 0), timeout: +(E.POLL || 40), allowed_updates: ["message", "callback_query"] }, 60000);
      if (!r.ok) throw new Error("getUpdates " + r.description);
      for (const u of r.result) {
        setkv("offset", String(u.update_id + 1));
        try { if (u.message) await onMessage(u.message); else if (u.callback_query) await onButton(u.callback_query); } catch (e) { console.error("update", String(e)); }
      }
    } catch (e) { console.error(String(e).replace(E.BOT_TOKEN || "-", "***")); await sleep(5000); }
  }
}

// ---------- Приём заявок с сайта ----------
const hits = new Map<string, number[]>();
Bun.serve({
  port: +(E.PORT || 3000),
  async fetch(req) {
    const url = new URL(req.url), origin = req.headers.get("origin") || "";
    const h: Record<string, string> = { "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
    const json = (o: any, status = 200) => Response.json(o, { status, headers: h });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (url.pathname === "/" || url.pathname === "/health") return json({ ok: true, bot: BOT || null, amo: !E.AMO_TOKEN ? "нет токена" : amoErr ? "ошибка" : pipe ? "подключена" : "проверяется", team: !!kv("team") });
    if (url.pathname !== "/lead" || req.method !== "POST") return json({ ok: false }, 404);
    if (!ORIGINS.includes(origin)) return json({ ok: false }, 403);
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0] || "?", t = Date.now(), a = (hits.get(ip) || []).filter((x) => t - x < 600e3);
    if (a.length >= 8) return json({ ok: false, error: "много заявок подряд" }, 429);
    a.push(t); hits.set(ip, a); if (hits.size > 5000) hits.clear();
    const raw = await req.text(); if (raw.length > 6000) return json({ ok: false }, 413);
    let b: any; try { b = JSON.parse(raw); } catch { return json({ ok: false }, 400); }
    let phone = String(b.phone || "").replace(/\D/g, ""); if (phone.length === 11 && phone[0] === "8") phone = "7" + phone.slice(1);
    const name = cut(b.name, 80), email = cut(b.email, 120);
    if (!name || phone.length < 10 || phone.length > 15 || !/^\S+@\S+\.\S+$/.test(email) || b.pd !== true) return json({ ok: false, error: "проверьте поля" }, 400);
    const id = newId();
    db.run("INSERT INTO leads(id,created,name,phone,email,tg,mode,biz,news,site) VALUES(?,?,?,?,?,?,?,?,?,?)", [id, now(), name, phone, email, cut(b.tg, 60), cut(b.mode, 60), cut(b.biz, 400), b.news ? 1 : 0, cut(b.site, 200)]);
    sync(); team(`Новая заявка с сайта\n${card(byId(id)!)}`).catch(() => {});
    return json({ ok: true, link: BOT ? `https://t.me/${BOT}?start=${id}` : null });
  },
});
console.log("Приём заявок запущен");
setInterval(() => { runChain().catch((e) => console.error("chain", String(e))); sync().catch(() => {}); }, +(E.TICK || 60000));
sync(); poll();
