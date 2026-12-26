// Стратсессия 2027: приём заявок с сайтов + Telegram-бот + Google Таблица + amoCRM
import { Database } from "bun:sqlite";

const E = Bun.env;
const TG = `${E.TG_API || "https://api.telegram.org"}/bot${E.BOT_TOKEN || ""}`;
const AMO = E.AMO_API || `https://${E.AMO_DOMAIN || "aleksandrkomiagin.amocrm.ru"}`;
const SHEET = E.SHEET_URL || "";
const TEAM = (E.TEAM_USERNAMES || "").toLowerCase().split(",").map((s) => s.trim().replace(/^@/, "")).filter(Boolean);
const ORIGINS = (E.ORIGINS || "https://alexandrkomiagin-lgtm.github.io,https://stratsession1.aleksandrkomyagin.ru,https://stratsession2.aleksandrkomyagin.ru,https://stratsession3.aleksandrkomyagin.ru").split(",").map((s) => s.trim());
const SITE = E.SITE_URL || "https://stratsession3.aleksandrkomyagin.ru/";
const OFFER = "https://aleksandrkomyagin.ru/oferta", POLICY = "https://aleksandrkomyagin.ru/politic", CONSENT = "https://aleksandrkomyagin.ru/soglasie";
const PRICE = +(E.PRICE || 10000), CP_ID = E.CP_PUBLIC_ID || "", LIVE = E.CP_MODE === "live"; // в тестовом режиме окно оплаты открывается всем, но доступ даёт только проверочной заявке (?probe=1)
const canPay = (l: any) => !!CP_ID && !l.paid;
const PUB = (E.PUBLIC_URL || "https://bot-production-e0baa4fe.up.railway.app").replace(/\/$/, "");
const home = (l: any) => (l?.site && ORIGINS.some((o) => String(l.site).startsWith(o + "/")) ? String(l.site).split(/[?#]/)[0] : SITE); // сайт, с которого пришёл человек
const payLink = (l: any) => `${PUB}/pay?id=${l.id}`;
const now = () => (E.FAKE_NOW ? Date.parse(E.FAKE_NOW) : Date.now());

const db = new Database(E.DB || "/data/bot.sqlite", { create: true });
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS leads(id TEXT PRIMARY KEY, created INTEGER, name TEXT, phone TEXT, email TEXT, tg TEXT, mode TEXT, biz TEXT, news INTEGER, site TEXT,
 chat INTEGER, username TEXT, opened INTEGER, registered INTEGER, paid INTEGER, stopped INTEGER DEFAULT 0, razbor TEXT, niche TEXT, revenue TEXT, question TEXT,
 step TEXT, lastmsg INTEGER DEFAULT 0, sheet INTEGER DEFAULT 0, sheetpaid INTEGER DEFAULT 0, offer INTEGER, media INTEGER, tx TEXT, amount TEXT, test INTEGER, invite TEXT, joined INTEGER, done INTEGER, probe INTEGER DEFAULT 0, payurl TEXT, refcode TEXT, refby TEXT, refpaid INTEGER DEFAULT 0, amo INTEGER, amofail INTEGER DEFAULT 0, amostage TEXT, amonote TEXT);
CREATE INDEX IF NOT EXISTS leads_chat ON leads(chat);
CREATE TABLE IF NOT EXISTS sent(lead TEXT, key TEXT, at INTEGER, PRIMARY KEY(lead,key));
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS relay(chat INTEGER, msg INTEGER, target INTEGER, PRIMARY KEY(chat,msg));`);
// База на сервере могла быть создана прошлой версией: добавляем недостающие колонки
{ const have = new Set((db.query("PRAGMA table_info(leads)").all() as any[]).map((c) => c.name));
  for (const [c, t] of Object.entries({ sheetpaid: "INTEGER DEFAULT 0", offer: "INTEGER", media: "INTEGER", tx: "TEXT", amount: "TEXT", test: "INTEGER", invite: "TEXT", joined: "INTEGER", done: "INTEGER", probe: "INTEGER DEFAULT 0", payurl: "TEXT", refcode: "TEXT", refby: "TEXT", refpaid: "INTEGER DEFAULT 0" })) if (!have.has(c)) db.exec(`ALTER TABLE leads ADD COLUMN ${c} ${t}`); }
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
  l.razbor && `Разбор: ${esc(l.razbor)}`, (l.niche || l.biz) && `Бизнес: ${esc(l.niche || l.biz)}`, l.revenue && `Выручка в месяц: ${esc(l.revenue)}`, l.question && `Вопрос на 2027: ${esc(l.question)}`, l.refby && `Пригласил: ${esc(byId(l.refby)?.name || "")}`].filter(Boolean).join("\n");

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
// Рефералка: личная ссылка на сайт, 10% с каждой оплаты друга
const PCT = +(E.REF_PCT || 10), rub = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, " ") + " ₽";
const cutOf = (f: Lead) => Math.round((+f.amount || PRICE) * PCT / 100);
const friends = (l: Lead) => db.query("SELECT * FROM leads WHERE refby=? AND paid>0 AND COALESCE(test,0)=0").all(l.id) as Lead[];
function refLink(l: Lead) {
  if (!l.refcode) { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let k = ""; do { k = Array.from(crypto.getRandomValues(new Uint8Array(6)), (x) => a[x % a.length]).join(""); } while (db.query("SELECT 1 FROM leads WHERE refcode=?").get(k)); l = upd(l.id, { refcode: k }); }
  return `${home(l)}?ref=${l.refcode}`;
}
async function refMsg(l: Lead) {
  if (!l.paid) return say(l.chat, "Личная ссылка для друзей появится сразу после оплаты участия.", startKb(l));
  const u = refLink(l), f = friends(l), sum = f.reduce((a, x) => a + cutOf(x), 0);
  return say(l.chat, `<b>Пригласите друга и получите ${PCT}%</b>\n\nЗа каждого, кто оплатит участие по вашей ссылке, вам начислим ${PCT}%: ${rub(PRICE * PCT / 100)}.\n\nВаша личная ссылка:\n${esc(u)}\n\nОплатили по ней: ${f.length}\nНачислено: ${rub(sum)}`,
    [[["Отправить другу", `https://t.me/share/url?url=${encodeURIComponent(u)}&text=${encodeURIComponent("Иду на стратегическую сессию с Александром Комягиным: 8, 9 и 10 января, онлайн. За три дня соберём итоги года, цели и план на 2027. Пойдём вместе?")}`]]]);
}
async function reward(f: Lead) {
  const l = f.refby && !f.test ? byId(f.refby) : null; if (!l) return;
  const fr = friends(l), sum = fr.reduce((a, x) => a + cutOf(x), 0);
  if (l.chat) await say(l.chat, `${first(l)}, по вашей ссылке оплатили участие. Начислили вам ${rub(cutOf(f))}.\n\nВсего оплатили: ${fr.length}, начислено: ${rub(sum)}. По выплате вам напишет команда.`);
  await team(`Рефералка: ${esc(l.name)}, +${esc(l.phone)} привёл участника ${esc(f.name)}. Начислено ${rub(cutOf(f))}, список: /refs`, undefined, l.chat || undefined);
}
const DOORS = (l: Lead): Btn[] => [...(l.joined ? [] : [[["Попасть в канал стратсессии", l.invite || "reg"]] as Btn]), [["Пригласить друга", "ref"]], ...MENU];
const FACTS = "8, 9 и 10 января, онлайн в Zoom";
const when = () => (kv("time") ? `\nНачало: ${esc(kv("time"))}` : "");
const zoom = (l: Lead) => (l.paid && kv("zoom") ? `\n\nСсылка на Zoom: ${esc(kv("zoom"))}` : "");

const WELCOME = (l: Lead) => l.paid
  ? `${first(l)}, оплату получили, место за вами.\n\n${FACTS}${when()}\n\n${l.joined ? "Вы уже в закрытом канале, все ссылки и материалы там." : "Зайдите в закрытый канал по кнопке ниже. Там будут время начала, ссылка на Zoom и материалы. Ссылка личная и сработает один раз."}`
  : `${first(l)}, здравствуйте! Это бот стратегической сессии с Александром Комягиным. Вашу заявку получили.\n\n${FACTS}\n\n${canPay(l) ? "Осталось оплатить участие. Как только оплата пройдёт, здесь появится кнопка в закрытый канал." : "Кнопка оплаты придёт сюда, в этот чат. После оплаты здесь же откроется закрытый канал."}`;
const startKb = (l: Lead): Btn[] => (l.paid ? DOORS(l) : !canPay(l) ? MENU : [[["Оплатить участие", payLink(l)]], ...MENU]);

// Цепочка сообщений. who: new = оплатил, но ещё не в канале; reg = в канале
const msk = (d: string) => Date.parse(d + "+03:00");
const H = 3600e3;
type Step = { key: string; who: "unpaid" | "new" | "reg"; at: (l: Lead) => number; until: number; text: (l: Lead) => string; rows?: Btn[] | ((l: Lead) => Btn[]) };
const CHAIN: Step[] = [
  { key: "go", who: "unpaid", at: (l) => (+kv("live_at") > l.opened ? +kv("live_at") : Infinity), until: msk("2027-01-08T09:00:00"), rows: startKb,
    text: (l) => `${first(l)}, оплата открылась. Нажмите кнопку, чтобы закрепить место. Сразу после оплаты здесь появится кнопка в закрытый канал.` },
  { key: "u1", who: "unpaid", at: (l) => l.opened + H, until: msk("2027-01-07T18:00:00"), rows: startKb,
    text: (l) => `${first(l)}, заявка есть, оплаты пока не вижу. Место закрепляется после оплаты, кнопка ниже. Если что-то не получилось, напишите сюда, команда поможет.` },
  { key: "u2", who: "unpaid", at: (l) => l.opened + 24 * H, until: msk("2027-01-07T18:00:00"), rows: startKb,
    text: () => `Три дня сессии коротко:\n\n8 января считаем итоги 2026 года.\n9 января ставим цели и собираем систему показателей.\n10 января пишем план 2027, Александр разбирает участников.\n\nПойдёте с нами?` },
  { key: "u3", who: "unpaid", at: () => msk("2027-01-07T12:00:00"), until: msk("2027-01-08T09:00:00"), rows: startKb,
    text: (l) => `${first(l)}, завтра начинается стратегическая сессия. Если планируете участвовать, оплатите сегодня, чтобы успеть попасть в канал.` },
  { key: "n1", who: "new", at: (l) => Math.max(l.opened, l.paid) + H, until: msk("2027-01-10T20:00:00"), rows: startKb,
    text: (l) => `${first(l)}, вы ещё не зашли в закрытый канал. Там будут время начала, ссылка на Zoom и материалы. Кнопка ниже.` },
  { key: "n2", who: "new", at: (l) => Math.max(l.opened, l.paid) + 24 * H, until: msk("2027-01-10T20:00:00"), rows: startKb,
    text: (l) => `${first(l)}, место за вами, остался один шаг: зайти в закрытый канал. Если кнопка не открывается, напишите сюда.` },
  { key: "r1", who: "reg", at: () => msk("2027-01-02T12:00:00"), until: msk("2027-01-07T12:00:00"),
    text: (l) => `${first(l)}, начинаем готовиться к сессии. Шаг 1 из 2: цифры 2026 года.\n\nСоберите по месяцам выручку, расходы и то, что осталось вам. Хватит выписки из банка и часа времени. С этими цифрами мы начнём 8 января.`, rows: [[["Полный список", "prep"], ["Задать вопрос", "ask"]]] },
  { key: "r2", who: "reg", at: () => msk("2027-01-05T12:00:00"), until: msk("2027-01-08T08:00:00"),
    text: () => `Шаг 2 из 2: заготовка для системы показателей.\n\nЗапишите по одной цифре, которую хотите видеть к концу 2027 года:\n\nДеньги: чистая прибыль за год.\nКлиенты: сколько их и сколько возвращаются.\nПроцессы: что должно работать быстрее.\nКоманда: что делают без вас.\n\n9 января превратим это в таблицу с ответственными и сроками.`, rows: [[["Задать вопрос", "ask"]]] },
  { key: "r3", who: "reg", at: () => msk("2027-01-07T18:00:00"), until: msk("2027-01-08T08:00:00"),
    text: (l) => `${first(l)}, завтра начинаем. Первый день про итоги 2026 года, держите под рукой цифры по месяцам.${when()}${zoom(l)}`, rows: startKb },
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
    if (t - l.lastmsg < 50 * 60e3) continue; // не перебиваем живой разговор
    for (const s of CHAIN) {
      if (s.who !== (!l.paid ? "unpaid" : l.joined ? "reg" : "new") && !(s.who === "reg" && l.paid && s.key[0] !== "f")) continue;
      if (s.who === "unpaid" && !canPay(l)) continue;
      if (t < s.at(l) || t >= s.until) continue;
      if (db.query("SELECT 1 FROM sent WHERE lead=? AND key=?").get(l.id, s.key)) continue;
      db.run("INSERT INTO sent VALUES(?,?,?)", [l.id, s.key, t]);
      upd(l.id, { lastmsg: t });
      const x = await door(l); await say(l.chat, s.text(x), typeof s.rows === "function" ? s.rows(x) : s.rows);
      await sleep(E.FAKE_NOW ? 0 : 400);
      break;
    }
  }
}

// ---------- Google Таблица и amoCRM ----------
const srcLine = (l: Lead) => ["Стратсессия 8-10 января", l.mode, l.tg && `Telegram: ${l.tg}`, l.biz && `Бизнес: ${l.biz}`, l.refby && `Пригласил: ${byId(l.refby)?.name || ""}`, l.site].filter(Boolean).join(" | ");
async function toSheet(l: Lead, paid = false) {
  if (!SHEET) return;
  const r = await fetch(SHEET, { method: "POST", body: JSON.stringify({ name: String(l.name).replace(/^[=+\-@\s]+/, ""), phone: l.phone, email: l.email, offerAgreement: !!l.offer, personalDataAgreement: true, mailingAgreement: !!l.news, mediaAgreement: !!l.media, source: paid ? `ОПЛАТА ${l.amount || PRICE} ₽${l.test ? " (ТЕСТ)" : ""} | операция ${l.tx} | ${srcLine(l)}` : srcLine(l) }), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error("sheet " + r.status);
  upd(l.id, paid ? { sheetpaid: 1 } : { sheet: 1 });
}
const STAGES: Record<string, string> = { new: "Заявка, не оплачена", paid: "Оплачено", joined: "В закрытом канале" };
async function amo(method: string, path: string, body?: any) {
  const r = await fetch(`${AMO}/api/v4${path}`, { method, headers: { Authorization: `Bearer ${E.AMO_TOKEN}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  if (!r.ok) throw new Error(`amo ${method} ${path.split("?")[0]} ${r.status} ${t.slice(0, 300)}`);
  return t ? JSON.parse(t) : {};
}
let pipe: { id: number; st: Record<string, number>; f: Record<string, number> } | null = null, amoErr = "";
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
  if (!st.new) throw new Error("amo: нет этапа «Заявка, не оплачена»");
  // Согласия: поля, которые меняются только через API, руками в карточке их не поправить
  const have = (await amo("GET", "/leads/custom_fields?limit=250"))._embedded?.custom_fields as any[] || [], f: Record<string, number> = {}, add: any[] = [];
  for (const [k, [name, type]] of Object.entries(FIELDS)) { const x = have.find((q) => q.name === name && q.type === type && q.is_api_only); if (x) f[k] = x.id; else add.push({ name, type, is_api_only: true }); }
  if (add.length) for (const x of (await amo("POST", "/leads/custom_fields", add))._embedded.custom_fields as any[]) f[Object.keys(FIELDS).find((k) => FIELDS[k][0] === x.name)!] = x.id;
  return (pipe = { id: p.id, st, f });
}
const FIELDS: Record<string, [string, string]> = {
  offer: ["Согласие: оферта (с сайта)", "checkbox"], pd: ["Согласие: персональные данные и политика (с сайта)", "checkbox"], news: ["Согласие: рассылки (с сайта)", "checkbox"], media: ["Согласие: использование кейса (с сайта)", "checkbox"],
  when: ["Согласия получены (с сайта)", "text"], tx: ["Оплата CloudPayments", "text"] };
const mskTime = (t: number) => new Date(t + 3 * H).toISOString().slice(0, 16).replace("T", " ") + " МСК";
const cf = (l: Lead, f: Record<string, number>) => Object.entries({ offer: !!l.offer, pd: true, news: !!l.news, media: !!l.media, when: `${mskTime(l.created)}, ${l.site || ""}`, ...(l.paid ? { tx: `${l.amount || PRICE} ₽, операция ${l.tx || "вручную"}, ${mskTime(l.paid)}${l.test ? ", ТЕСТ" : ""}` } : {}) }).filter(([k]) => f[k]).map(([k, value]) => ({ field_id: f[k], values: [{ value }] }));
const stageOf = (l: Lead) => (!l.paid ? "new" : l.joined ? "joined" : "paid");
const noteOf = (l: Lead) => [l.mode && `Формат: ${l.mode}`, l.razbor && `Разбор: ${l.razbor}`, l.tg && `Telegram с сайта: ${l.tg}`, l.username && `Telegram: @${l.username}`, l.biz && `С сайта: ${l.biz}`, l.niche && `Ниша: ${l.niche}`, l.revenue && `Выручка в месяц: ${l.revenue}`, l.question && `Вопрос на 2027: ${l.question}`, l.site && `Источник: ${l.site}`, `Ссылка на оплату для клиента: ${payLink(l)}`].filter(Boolean).join("\n");
async function toAmo(l: Lead) {
  if (!E.AMO_TOKEN) return;
  const p = await pipeline(), stage = stageOf(l);
  if (!l.amo) {
    const fields = [l.phone && { field_code: "PHONE", values: [{ value: "+" + l.phone, enum_code: "MOB" }] }, l.email && { field_code: "EMAIL", values: [{ value: l.email, enum_code: "WORK" }] }].filter(Boolean);
    const r = await amo("POST", "/leads/complex", [{ name: `Стратсессия 2027: ${l.name}`, price: PRICE, pipeline_id: p.id, status_id: p.st[stage] || p.st.new, custom_fields_values: cf(l, p.f), _embedded: { tags: [{ name: "Стратсессия 2027" }], contacts: [{ first_name: l.name, custom_fields_values: fields }] } }]);
    l = upd(l.id, { amo: r[0].id, amostage: stage });
  } else if (l.amostage !== stage && p.st[stage]) {
    await amo("PATCH", `/leads/${l.amo}`, { pipeline_id: p.id, status_id: p.st[stage], custom_fields_values: cf(l, p.f) });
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
    for (const l of db.query("SELECT * FROM leads WHERE paid>0 AND sheetpaid=0 AND sheet>0 ORDER BY paid LIMIT 20").all() as Lead[]) await toSheet(l, true).catch((e) => console.error(String(e)));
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
// Личная одноразовая ссылка в закрытый канал: создаём заранее, чтобы кнопка сразу вела в канал
async function door(l: Lead): Promise<Lead> {
  const ch = +kv("channel");
  if (!l.paid || l.joined || l.invite || !ch) return l;
  const r = await tg("createChatInviteLink", { chat_id: ch, name: l.id, member_limit: 1 }).catch((e) => ({ ok: false, description: String(e) }));
  if (r.ok) return upd(l.id, { invite: r.result.invite_link });
  console.error("invite", r.description); return l;
}
async function enter(l: Lead) { // запасная кнопка, если ссылки ещё не было
  if (!l.paid) return say(l.chat, "Канал откроется сразу после оплаты.", startKb(l));
  l = await door(l);
  if (l.joined || l.invite) return say(l.chat, WELCOME(l), startKb(l));
  await team(`Не смог выдать ссылку в закрытый канал, пришлите её вручную\n${card(l)}`, undefined, l.chat);
  return say(l.chat, "Ссылку в закрытый канал команда пришлёт сюда чуть позже.", MENU);
}
// Оплата подтверждена (CloudPayments или команда)
async function markPaid(l: Lead, o: Lead) {
  if (l.paid) return l;
  l = upd(l.id, { paid: now(), ...o });
  sync();
  team(`${l.test ? "ТЕСТОВАЯ оплата" : "Оплата"} ${l.amount || PRICE} ₽\n${card(l)}`, undefined, l.chat || undefined).catch(() => {});
  if (l.chat) { l = await door(l); await say(l.chat, WELCOME(l), startKb(l)); }
  await reward(l).catch((e) => console.error("ref", String(e)));
  return l;
}
const isTeam = (m: any) => m.chat.type === "private" ? TEAM.includes((m.from?.username || "").toLowerCase()) : String(m.chat.id) === kv("team");
async function teamCmd(m: any): Promise<boolean> {
  const c = m.chat.id, [cmd, ...rest] = (m.text || "").split(/\s+/), arg = (m.text || "").slice(cmd.length).trim(), name = cmd.split("@")[0];
  if (m.reply_to_message) {
    const r = db.query("SELECT target FROM relay WHERE chat=? AND msg=?").get(c, m.reply_to_message.message_id) as any;
    if (r && !name.startsWith("/")) { const s = await say(r.target, esc(m.text || "")); db.run("UPDATE leads SET lastmsg=? WHERE chat=?", [now(), r.target]); await say(c, s.ok ? "Ответ отправлен." : "Не доставлено: человек остановил бота."); return true; }
  }
  if (name === "/team") { setkv("team", String(c)); await say(c, "Уведомления о заявках, оплатах и вопросах будут приходить сюда.\n\nОтветить участнику: ответьте (Reply) на его карточку.\n/stats сколько заявок и оплат\n/list список заявок и оплат\n/refs кто привёл друзей и сколько к выплате\n/payout 79991234567 отметить, что вознаграждение выплатили\n/demo Имя: пробная ссылка, чтобы пройти путь после оплаты\n/paid 79991234567 отметить оплату, которая пришла мимо сайта\n/time 11:00 по Москве\n/zoom ссылка (уходит только тем, у кого отмечена оплата)\n/send текст: рассылка тем, кто оплатил"); return true; }
  if (name === "/demo") { // пробный проход воронки: как будто человек уже оплатил; в таблицу, amo и статистику не попадает
    const id = newId(); db.run("INSERT INTO leads(id,created,name,phone,email,news,site,offer,media,probe,test,paid,amount,tx,sheet,sheetpaid,amofail) VALUES(?,?,?,?,?,0,?,1,0,1,1,?,?,'проба',1,1,99)", [id, now(), arg.slice(0, 40) || "Проба", "70000000000", "demo@demo.ru", SITE, now(), String(PRICE)]);
    await say(c, `Пробная ссылка, работает для одного человека. Бот поведёт его так, будто он только что оплатил:\nhttps://t.me/${BOT}?start=${id}`); return true;
  }
  if (name === "/channel") { // привязать закрытый канал вручную, если бот стал администратором до запуска
    const me = await tg("getMe", {}), ch = await tg("getChat", { chat_id: arg }), mb = me.ok && ch.ok ? await tg("getChatMember", { chat_id: arg, user_id: me.result.id }) : { ok: false };
    if (!mb.ok || mb.result.status !== "administrator" || !mb.result.can_invite_users || ch.result.type !== "channel") { await say(c, "Не вижу такой канал или у меня нет права добавлять участников."); return true; }
    setkv("channel", String(ch.result.id)); setkv("channelname", ch.result.title || "канал"); await say(c, `Закрытый канал подключён: ${esc(ch.result.title)}`); return true;
  }
  if (name === "/refs") {
    const r = db.query("SELECT DISTINCT refby FROM leads WHERE refby IS NOT NULL AND paid>0 AND COALESCE(test,0)=0").all() as any[];
    const lines = r.map((x) => byId(x.refby)).filter(Boolean).map((l: any) => { const f = friends(l), due = f.filter((x) => !x.refpaid).reduce((a, x) => a + cutOf(x), 0); return `${esc(l.name)}, +${esc(l.phone)}${l.username ? ", @" + esc(l.username) : ""}: привёл ${f.length}, к выплате ${rub(due)}`; });
    for (let i = 0; i < Math.max(1, lines.length); i += 40) await say(c, lines.slice(i, i + 40).join("\n") || "По реферальным ссылкам оплат пока нет."); return true;
  }
  if (name === "/payout") {
    const d = arg.replace(/\D/g, "").slice(-10), l = d.length === 10 ? (db.query("SELECT * FROM leads WHERE phone LIKE ? AND id IN (SELECT refby FROM leads) ORDER BY created DESC LIMIT 1").get("%" + d) as Lead) : null, due = l ? friends(l).filter((x) => !x.refpaid) : [];
    if (!l || !due.length) { await say(c, "Нет начислений к выплате на этот телефон. Список: /refs"); return true; }
    db.run("UPDATE leads SET refpaid=1 WHERE refby=? AND paid>0", [l.id]); await say(c, `Отметили выплату: ${esc(l.name)}, ${rub(due.reduce((a, x) => a + cutOf(x), 0))}.`); return true;
  }
  if (name === "/stats") {
    const s = db.query("SELECT COUNT(*) a, SUM(opened>0) o, SUM(joined>0) j, SUM(paid>0) p, SUM(sheet=0) ns, SUM(amo IS NULL) na FROM leads WHERE probe=0").get() as any;
    await say(c, `Заявок: ${s.a}\nОткрыли бота: ${s.o || 0}\nОплатили: ${s.p || 0}\nВ закрытом канале: ${s.j || 0}${s.ns ? `\nНе дошли до таблицы: ${s.ns}` : ""}${s.na ? `\nНе дошли до amoCRM: ${s.na}` : ""}\n\nНачало: ${esc(kv("time") || "не задано")}\nZoom: ${esc(kv("zoom") || "не задан")}\nЗакрытый канал: ${esc(kv("channelname") || "не подключён")}`); return true;
  }
  if (name === "/list") {
    const r = db.query("SELECT * FROM leads WHERE probe=0 ORDER BY paid IS NULL, created").all() as Lead[];
    const lines = r.map((l, i) => `${i + 1}. ${esc(l.name)}, +${esc(l.phone)}${l.username ? ", @" + esc(l.username) : ""}${l.paid ? ", оплачено" : ", не оплачено"}`);
    for (let i = 0; i < Math.max(1, lines.length); i += 40) await say(c, lines.slice(i, i + 40).join("\n") || "Заявок пока нет."); return true;
  }
  if (name === "/time" || name === "/zoom") {
    if (!arg) { await say(c, `Напишите значение после команды, например: ${name === "/time" ? "/time 11:00 по Москве" : "/zoom https://zoom.us/j/..."}`); return true; }
    if (name === "/zoom" && !/^https:\/\/\S+$/.test(arg)) { await say(c, "Нужна ссылка, которая начинается с https://"); return true; }
    setkv(name.slice(1), arg); await say(c, "Сохранено, попадёт в напоминания."); return true;
  }
  if (name === "/paid") {
    const d = arg.replace(/\D/g, ""), p = d.length >= 10 ? (db.query("SELECT * FROM leads WHERE phone LIKE ? AND paid IS NULL ORDER BY created DESC LIMIT 1").get("%" + d.slice(-10)) as Lead) : null;
    await say(c, p ? `Отметить оплату вручную?\n${card(p)}` : "Не нашёл неоплаченную заявку с таким телефоном.", p ? [[["Да, оплата пришла", "paid:" + p.id]]] : undefined); return true;
  }
  if (name === "/send") {
    if (!arg) { await say(c, "Напишите текст после /send."); return true; }
    const n = (db.query("SELECT COUNT(DISTINCT chat) n FROM leads WHERE paid>0 AND stopped=0 AND chat IS NOT NULL").get() as any).n;
    setkv("draft", arg); await say(c, `Получат ${n} чел.:\n\n${esc(arg)}`, [[["Отправить", "send:go"], ["Отменить", "send:no"]]]); return true;
  }
  return false;
}
async function onMessage(m: any) {
  const c = m.chat.id, text = (m.text || "").trim();
  if (m.chat.type === "channel") return;
  if (m.chat.type !== "private" && !/^\/team/.test(text) && String(c) !== kv("team")) return;
  if (/^\/team/.test(text) ? TEAM.includes((m.from?.username || "").toLowerCase()) : isTeam(m)) { if (await teamCmd(m)) return; }
  if (m.chat.type !== "private") return;
  const uname = m.from?.username || null;
  let l = byChat(c);
  if (text.startsWith("/start")) {
    const id = text.split(/\s+/)[1], hit = id && /^[a-f0-9]{16}$/.test(id) ? byId(id) : null;
    if (hit && (!hit.chat || hit.chat === c)) {
      const old = l && l.id !== hit.id ? l : null;
      l = upd(hit.id, { chat: c, username: uname, opened: hit.opened || now(), stopped: 0, lastmsg: now(), ...(old?.paid && !hit.paid ? { registered: old.registered, paid: old.paid, tx: old.tx, amount: old.amount, test: old.test, sheetpaid: 1, done: old.done, invite: old.invite, joined: old.joined, razbor: old.razbor, niche: old.niche, revenue: old.revenue, question: old.question } : {}) });
      sync();
    }
    if (!l) return say(c, `Здравствуйте! Это бот стратегической сессии с Александром Комягиным.\n\n${FACTS}\n\nЧтобы участвовать, оставьте заявку на сайте: после оплаты вы вернётесь сюда, и я открою доступ в закрытый канал. Если уже оплатили, откройте бота по кнопке на странице после оплаты.`, [[["Присоединиться к стратсессии", SITE + "#zayavka"]], [["Программа по дням", "program"]]]);
    upd(l.id, { stopped: 0 });
    l = await door(l); return say(c, WELCOME(l), startKb(l));
  }
  if (!l) return say(c, "Нажмите /start, и я расскажу про стратегическую сессию.");
  l = upd(l.id, { lastmsg: now(), username: uname });
  if (text === "/stop") { upd(l.id, { stopped: 1 }); return say(c, "Больше писать не буду. Чтобы вернуться, нажмите /start."); }
  if (text === "/program") return say(c, PROGRAM, startKb(l));
  if (!text) return say(c, "Я читаю только текст. Напишите словами, пожалуйста.");
  // всё остальное считаем вопросом команде
  await team(`Вопрос от участника\n${card(l)}\n\n${esc(cut(text, 3000))}\n\nЧтобы ответить, нажмите Reply на это сообщение.`, undefined, c);
  return say(c, "Передали команде Александра, ответ придёт сюда.", l.paid ? undefined : startKb(l));
}
async function onButton(q: any) {
  tg("answerCallbackQuery", { callback_query_id: q.id }).catch(() => {});
  if (!q.message) return;
  const c = q.message.chat.id, d = q.data || "", fromTeam = String(c) === kv("team") && (q.message.chat.type !== "private" || TEAM.includes((q.from?.username || "").toLowerCase()));
  const drop = () => tg("editMessageReplyMarkup", { chat_id: c, message_id: q.message.message_id, reply_markup: { inline_keyboard: [] } }).catch(() => {});
  if (d.startsWith("paid:") && fromTeam) {
    let p = byId(d.slice(5)); if (!p || p.paid) return;
    drop(); p = await markPaid(p, { tx: "отмечено командой", amount: String(PRICE), test: 0 });
    await say(c, `Отметили оплату: ${esc(p.name)}.`); sync(); return;
  }
  if (d.startsWith("send:") && fromTeam) {
    const t = kv("draft"); setkv("draft", ""); drop();
    if (d !== "send:go" || !t) return say(c, "Рассылку отменили.");
    let ok = 0; const all = db.query("SELECT DISTINCT chat FROM leads WHERE paid>0 AND stopped=0 AND chat IS NOT NULL").all() as any[];
    for (const r of all) { if ((await say(r.chat, esc(t))).ok) ok++; await sleep(80); }
    return say(c, `Доставлено: ${ok} из ${all.length}.`);
  }
  let l = byChat(c); if (!l) return d === "program" ? say(c, PROGRAM, [[["Присоединиться к стратсессии", SITE + "#zayavka"]]]) : say(c, "Нажмите /start.");
  l = upd(l.id, { lastmsg: now() });
  l = await door(l);
  if (d === "program") return say(c, PROGRAM, startKb(l));
  if (d === "prep") return say(c, PREP, startKb(l));
  if (d === "ask") return say(c, "Напишите вопрос одним сообщением, команда Александра ответит здесь.");
  if (d === "reg") return enter(l);
  if (d === "ref") return refMsg(l);
}
// Бота сделали админом канала: запоминаем канал, если это сделала команда
async function onAdmin(m: any) {
  if (m.chat.type !== "channel") return;
  if (m.new_chat_member.status !== "administrator") { if (String(m.chat.id) === kv("channel")) { setkv("channel", ""); setkv("channelname", ""); await team("Бота убрали из закрытого канала, ссылки выдавать не смогу."); } return; }
  if (!TEAM.includes((m.from?.username || "").toLowerCase())) return;
  setkv("channel", String(m.chat.id)); setkv("channelname", m.chat.title || "канал");
  await team(m.new_chat_member.can_invite_users ? `Закрытый канал «${esc(m.chat.title)}» подключён, буду выдавать личные ссылки.` : `Канал «${esc(m.chat.title)}» вижу, но нет права «Пригласительные ссылки». Включите его в настройках админа.`);
}
async function onMember(m: any) {
  if (String(m.chat.id) !== kv("channel") || !["member", "administrator"].includes(m.new_chat_member.status) || !["left", "kicked"].includes(m.old_chat_member.status)) return;
  const l = (m.invite_link?.name && byId(m.invite_link.name)) || byChat(m.new_chat_member.user.id);
  if (l && !l.joined) { upd(l.id, { joined: now() }); sync(); }
}
// Аватарка и описание бота: ставим сами, один раз на каждую новую версию
async function face() {
  const about = "Бот стратегической сессии с Александром Комягиным.\n\n8, 9 и 10 января, онлайн в Zoom: итоги 2026 года, цели, система показателей и план на 2027.\n\nЗдесь участники получают доступ в закрытый канал, программу по дням и ответы команды.", short = "Стратегическая сессия с Александром Комягиным. 8, 9 и 10 января, онлайн. Доступ в канал и вопросы команде.";
  if (kv("about") !== about) { const a = await tg("setMyDescription", { description: about }), b = await tg("setMyShortDescription", { short_description: short }); if (a.ok && b.ok) setkv("about", about); else console.error("описание", a.description, b.description); }
  const file = Bun.file(import.meta.dir + "/avatar.jpg"); if (!(await file.exists())) return;
  const bytes = await file.arrayBuffer(), h = Bun.hash(bytes).toString(); if (kv("avatar") === h) return;
  const fd = new FormData(); fd.set("photo", JSON.stringify({ type: "static", photo: "attach://ava" })); fd.set("ava", new Blob([bytes], { type: "image/jpeg" }), "avatar.jpg");
  const r: any = await (await fetch(`${TG}/setMyProfilePhoto`, { method: "POST", body: fd, signal: AbortSignal.timeout(30000) })).json();
  if (r.ok) setkv("avatar", h); console.log("аватарка", r.ok ? "поставлена" : r.description);
}
async function poll() {
  if (!E.BOT_TOKEN) return console.log("BOT_TOKEN не задан: бот ждёт токен, заявки принимаются");
  for (;;) {
    try {
      if (!BOT) {
        const me = await tg("getMe"); if (!me.ok) throw new Error("getMe " + me.description);
        await tg("deleteWebhook"); await tg("setMyCommands", { commands: [{ command: "start", description: "Начать" }, { command: "program", description: "Программа по дням" }, { command: "stop", description: "Не присылать сообщения" }] });
        BOT = me.result.username; console.log("Бот запущен: @" + BOT); face().catch((e) => console.error("оформление", String(e)));
      }
      const r = await tg("getUpdates", { offset: +(kv("offset") || 0), timeout: +(E.POLL || 40), allowed_updates: ["message", "callback_query", "my_chat_member", "chat_member"] }, 60000);
      if (!r.ok) throw new Error("getUpdates " + r.description);
      for (const u of r.result) {
        setkv("offset", String(u.update_id + 1));
        try { if (u.message) await onMessage(u.message); else if (u.callback_query) await onButton(u.callback_query); else if (u.my_chat_member) await onAdmin(u.my_chat_member); else if (u.chat_member) await onMember(u.chat_member); } catch (e) { console.error("update", String(e)); }
      }
    } catch (e) { console.error(String(e).replace(E.BOT_TOKEN || "-", "***")); await sleep(5000); }
  }
}

// ---------- Приём заявок с сайта ----------
const WHAT = "Участие в стратегической сессии 8, 9 и 10 января 2027";
const pay = (l: Lead) => ({ link: BOT ? `https://t.me/${BOT}?start=${l.id}` : null, pay: canPay(l) ? { publicId: CP_ID, amount: PRICE, currency: "RUB", invoiceId: l.id, description: WHAT, url: E.CP_SECRET ? payLink(l) : undefined } : null });
// Спрашиваем CloudPayments напрямую, прошла ли оплата заявки: работает и без уведомлений
const API_CP = E.CP_API || "https://api.cloudpayments.ru";
async function verify(l: Lead): Promise<Lead> {
  if (l.paid || !CP_ID || !E.CP_SECRET) return l;
  try {
    const r = await fetch(API_CP + "/v2/payments/find", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Basic " + btoa(`${CP_ID}:${E.CP_SECRET.trim()}`) }, body: JSON.stringify({ InvoiceId: l.id }), signal: AbortSignal.timeout(10000) });
    const j: any = await r.json(), p = j.Model;
    if (!j.Success || !p || p.InvoiceId !== l.id || +p.Amount !== PRICE || p.Currency !== "RUB" || !["Completed", "Authorized"].includes(p.Status) || (p.TestMode && !l.probe)) return byId(l.id)!;
    return await markPaid(byId(l.id)!, { tx: String(p.TransactionId), amount: String(+p.Amount), test: p.TestMode ? 1 : 0 });
  } catch (e) { console.error("CloudPayments find", String(e).slice(0, 200)); return byId(l.id)!; }
}
// Отдельная страница оплаты на стороне CloudPayments: создаём заказ один раз и ведём человека на его адрес
async function payPage(l: Lead): Promise<string> {
  if (l.paid) return `${home(l)}?pay=${l.id}&ok=1`;
  if (l.payurl) return l.payurl;
  try {
    const back = `${home(l)}?pay=${l.id}`;
    const r = await fetch(API_CP + "/orders/create", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Basic " + btoa(`${CP_ID}:${(E.CP_SECRET || "").trim()}`) }, body: JSON.stringify({ Amount: PRICE, Currency: "RUB", Description: WHAT, InvoiceId: l.id, AccountId: l.id, Email: l.email, Phone: "+" + l.phone, RequireConfirmation: false, SendEmail: false, OfferUri: "https://aleksandrkomyagin.ru/oferta", CultureName: "ru-RU", SuccessRedirectUrl: back + "&ok=1", FailRedirectUrl: back + "&ok=0" }), signal: AbortSignal.timeout(12000) });
    const j: any = await r.json();
    if (j.Success && /^https:\/\//.test(j.Model?.Url || "")) { upd(l.id, { payurl: j.Model.Url }); return j.Model.Url; }
    console.error("CloudPayments заказ", r.status, String(j.Message || "").slice(0, 200));
  } catch (e) { console.error("CloudPayments заказ", String(e).slice(0, 200)); }
  return `${home(l)}?pay=${l.id}&w=1`; // запасной путь: окно оплаты на сайте
}
// Уведомления CloudPayments. Подпись: HMAC-SHA256 тела запроса с паролем API, base64
async function cloud(kind: string, req: Request) {
  const raw = await req.text(), code = (c: number) => Response.json({ code: c });
  if (!E.CP_SECRET) { console.error("CloudPayments: нет CP_SECRET"); return code(13); }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(E.CP_SECRET.trim()), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sign = async (h: string | null, body: string) => { try { return !!h && (await crypto.subtle.verify("HMAC", key, Buffer.from(h, "base64"), new TextEncoder().encode(body))); } catch { return false; } };
  let plain = raw; try { plain = decodeURIComponent(raw.replace(/\+/g, " ")); } catch {}
  if (!(await sign(req.headers.get("Content-HMAC"), raw)) && !(await sign(req.headers.get("X-Content-HMAC"), plain))) { console.error("CloudPayments: неверная подпись", kind); return new Response("bad signature", { status: 403 }); }
  const p: Record<string, any> = raw.trim().startsWith("{") ? JSON.parse(raw) : Object.fromEntries(new URLSearchParams(raw)), id = String(p.InvoiceId || p.ExternalId || ""), l = byId(id), test = String(p.TestMode) === "1" || String(p.TestMode) === "true";
  console.log("CloudPayments", kind, id, p.Amount, p.Currency, p.Status || p.Reason || "", test ? "тест" : "");
  const okSum = +p.Amount === PRICE && p.Currency === "RUB";
  if (kind === "check") return code(!l ? 10 : !okSum ? 12 : l.paid || (test && !l.probe) ? 13 : 0);
  if (test && l && !l.probe) return code(0); // тестовая оплата не открывает доступ обычной заявке
  if (kind === "pay") {
    if (!l || !okSum) { await team(`Пришла оплата, которую не к чему привязать: ${esc(p.Amount)} ${esc(p.Currency)}, операция ${esc(p.TransactionId)}. Проверьте в CloudPayments.`); return code(0); }
    if (l.paid && l.tx !== String(p.TransactionId)) await team(`Повторная оплата от ${esc(l.name)}: операция ${esc(p.TransactionId)}. Возможно, нужен возврат.`, undefined, l.chat || undefined);
    await markPaid(l, { tx: String(p.TransactionId), amount: String(+p.Amount), test: test ? 1 : 0 });
  }
  if (kind === "fail" && l && !l.paid) await team(`Оплата не прошла: ${esc(p.Reason)}\n${card(l)}`, undefined, l.chat || undefined);
  return code(0);
}
const hits2 = new Map<string, number>();
const hits = new Map<string, number[]>();
Bun.serve({
  port: +(E.PORT || 3000),
  async fetch(req) {
    const url = new URL(req.url), origin = req.headers.get("origin") || "";
    const h: Record<string, string> = { "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0], "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" };
    const json = (o: any, status = 200) => Response.json(o, { status, headers: h });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (url.pathname === "/" || url.pathname === "/health") return json({ ok: true, bot: BOT || null, amo: !E.AMO_TOKEN ? "нет токена" : amoErr ? "ошибка" : pipe ? "подключена" : "проверяется", team: !!kv("team"), channel: !!kv("channel"), pay: CP_ID ? (E.CP_SECRET ? (LIVE ? "боевая" : "тестовая") : "нет пароля API") : "нет" });
    if (url.pathname.startsWith("/cp/") && req.method === "POST") return cloud(url.pathname.slice(4), req);
    if (url.pathname === "/pay") { let l = byId(cut(url.searchParams.get("id"), 20)); if (l && !l.paid) l = await verify(l); return new Response(null, { status: 302, headers: { Location: l ? await payPage(l) : SITE, "Cache-Control": "no-store" } }); }
    if (url.pathname === "/status") { let l = byId(cut(url.searchParams.get("id"), 20)); if (l && !l.paid && (hits2.get(l.id) || 0) < Date.now() - 1500) { hits2.set(l.id, Date.now()); l = await verify(l); } return l ? json({ ok: true, paid: !!l.paid, ...pay(l) }) : json({ ok: false }, 404); }
    if (url.pathname !== "/lead" || req.method !== "POST") return json({ ok: false }, 404);
    if (!ORIGINS.includes(origin)) return json({ ok: false }, 403);
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0] || "?", t = Date.now(), a = (hits.get(ip) || []).filter((x) => t - x < 600e3);
    if (a.length >= 8) return json({ ok: false, error: "много заявок подряд" }, 429);
    a.push(t); hits.set(ip, a); if (hits.size > 5000) hits.clear();
    const raw = await req.text(); if (raw.length > 6000) return json({ ok: false }, 413);
    let b: any; try { b = JSON.parse(raw); } catch { return json({ ok: false }, 400); }
    let phone = String(b.phone || "").replace(/\D/g, ""); if (phone.length === 11 && phone[0] === "8") phone = "7" + phone.slice(1);
    const name = cut(b.name, 80), email = cut(b.email, 120);
    if (!name || phone.length < 10 || phone.length > 15 || !/^\S+@\S+\.\S+$/.test(email) || b.pd !== true || b.offer !== true) return json({ ok: false, error: "проверьте поля" }, 400);
    const id = newId();
    db.run("INSERT INTO leads(id,created,name,phone,email,tg,mode,biz,news,site,offer,media,probe) VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)", [id, now(), name, phone, email, cut(b.tg, 60), cut(b.mode, 60), cut(b.biz, 400), b.news ? 1 : 0, cut(b.site, 200), b.media ? 1 : 0, b.probe === true ? 1 : 0]);
    const rc = String(b.ref || "").toLowerCase(), by = /^[a-z0-9]{6}$/.test(rc) ? (db.query("SELECT * FROM leads WHERE refcode=?").get(rc) as Lead) : null;
    if (by && by.phone !== phone && String(by.email).toLowerCase() !== email.toLowerCase()) upd(id, { refby: by.id }); // сам себя не приглашает
    sync(); team(`Новая заявка с сайта, ещё не оплачена\n${card(byId(id)!)}`).catch(() => {});
    return json({ ok: true, id, paid: false, ...pay(byId(id)!) });
  },
});
console.log("Приём заявок запущен");
// Сами перепроверяем неоплаченные заявки: уведомления боевого терминала могут уходить на другой адрес, а человек мог закрыть страницу после оплаты
let sweeping = false; const swept = new Map<string, number>();
async function sweep() {
  if (sweeping || !CP_ID || !E.CP_SECRET) return;
  sweeping = true;
  try {
    const t = now();
    for (const l of db.query("SELECT * FROM leads WHERE paid IS NULL OR paid=0 ORDER BY created DESC LIMIT 500").all() as Lead[]) {
      const age = t - l.created;
      if (age > 21 * 24 * H || t - (swept.get(l.id) || 0) < (age < 2 * H ? 0 : 0.5 * H)) continue;
      swept.set(l.id, t); await verify(l); await sleep(150);
    }
  } finally { sweeping = false; }
}
setInterval(() => { sweep().catch((e) => console.error("sweep", String(e))); runChain().catch((e) => console.error("chain", String(e))); sync().catch(() => {}); }, +(E.TICK || 60000));
db.run("UPDATE leads SET step=NULL WHERE step IS NOT NULL"); // анкеты больше нет
if (LIVE && !kv("live_at")) setkv("live_at", String(now()));
sync(); poll();
