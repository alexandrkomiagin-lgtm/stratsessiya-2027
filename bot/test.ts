// Мок Telegram, amoCRM и таблицы + вся цепочка: заявка, оплата, анкета, канал
import { rmSync } from "fs";
let found = ""; const out: any[] = [], amoLog: any[] = [], sheet: any[] = []; let q: any[] = [], uid = 1, mid = 100, pipes: any[] = [], fields: any[] = [];
Bun.serve({ port: 4001, async fetch(r) {
  const p = new URL(r.url).pathname, b: any = r.method === "GET" ? {} : await r.json().catch(() => ({}));
  if (p.startsWith("/bot")) { const m = p.split("/")[2];
    if (m === "getMe") return Response.json({ ok: true, result: { username: "test_bot" } });
    if (m === "getUpdates") { await Bun.sleep(60); const x = q; q = []; return Response.json({ ok: true, result: x }); }
    if (m === "sendMessage") { out.push(b); return Response.json({ ok: true, result: { message_id: ++mid } }); }
    if (m === "createChatInviteLink") return Response.json({ ok: true, result: { invite_link: "https://t.me/+INV" + b.name } });
    return Response.json({ ok: true, result: {} }); }
  if (p === "/orders/create") { orders.push(b); return Response.json(b.AccountId === "" ? { Success: false } : { Success: true, Model: { Id: "o1", Url: "https://orders.cloudpayments.ru/d/" + orders.length } }); }
  if (p === "/v2/payments/find") return Response.json(b.InvoiceId === found ? { Success: true, Model: { InvoiceId: found, Amount: 10000, Currency: "RUB", Status: "Completed", TransactionId: 999, TestMode: true } } : { Success: false });
  if (p === "/sheet") { sheet.push(b); return Response.json({ ok: true }); }
  if (p === "/api/v4/leads/pipelines") { if (r.method === "POST") pipes.push({ id: 7, name: b[0].name, _embedded: { statuses: b[0]._embedded.statuses.map((s: any, i: number) => ({ id: 70 + i, name: s.name })) } }); return Response.json({ _embedded: { pipelines: pipes } }); }
  if (p === "/api/v4/leads/custom_fields") { if (r.method === "POST") { const a = b.map((x: any, i: number) => ({ ...x, id: 900 + i })); fields.push(...a); return Response.json({ _embedded: { custom_fields: a } }); } return Response.json({ _embedded: { custom_fields: fields } }); }
  amoLog.push([r.method, p, b]); return Response.json(p.endsWith("complex") ? [{ id: 555, contact_id: 1 }] : {});
} });
let proc: any; const orders: any[] = [];
let mode = "test"; const run = (fake: string, amo = "y") => { proc = Bun.spawn([process.execPath, "index.ts"], { env: { ...process.env, TG_API: "http://localhost:4001", AMO_API: "http://localhost:4001", SHEET_URL: "http://localhost:4001/sheet", BOT_TOKEN: "x", AMO_TOKEN: amo, CP_PUBLIC_ID: "pk_x", CP_API: "http://localhost:4001", CP_SECRET: "sek", CP_MODE: mode, TEAM_USERNAMES: "teamuser", DB: "/tmp/t.sqlite", PORT: "4002", POLL: "0", TICK: "400", FAKE_NOW: fake }, stdout: "inherit", stderr: "inherit" }); return Bun.sleep(900); };
for (const s of ["", "-wal", "-shm"]) rmSync("/tmp/t.sqlite" + s, { force: true });
const msg = (chat: number, text: string, un = "vasya", x: any = {}) => { q.push({ update_id: uid++, message: { message_id: ++mid, chat: { id: chat, type: "private" }, from: { username: un, first_name: "Имя" }, text, ...x } }); return Bun.sleep(250); };
const btn = (chat: number, data: string, un = "vasya") => { q.push({ update_id: uid++, callback_query: { id: "1", data, from: { username: un }, message: { message_id: 1, chat: { id: chat, type: "private" } } } }); return Bun.sleep(300); };
const flush = (t: string) => { console.log(`\n### ${t}`); for (const o of out.splice(0)) console.log(`→${o.chat_id}: ${o.text.replace(/\n/g, " / ").slice(0, 400)} ${o.reply_markup?.inline_keyboard ? JSON.stringify(o.reply_markup.inline_keyboard.flat().map((k: any) => k.text + (k.url ? "→" + k.url : ""))) : ""}`); };
const post = (b: any, origin = "https://alexandrkomiagin-lgtm.github.io") => fetch("http://localhost:4002/lead", { method: "POST", headers: { origin }, body: JSON.stringify(b) }).then(async (r) => [r.status, await r.json()] as any);
const cp = async (kind: string, o: any, secret = "sek") => { const body = new URLSearchParams(o).toString(), k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); const h = Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body))).toString("base64"); const r = await fetch("http://localhost:4002/cp/" + kind, { method: "POST", headers: { "Content-HMAC": h, "Content-Type": "application/x-www-form-urlencoded" }, body }); return r.status + " " + (await r.text()); };
await run("2026-12-27T12:00:00+03:00", "");
await msg(9, "/team", "teamuser"); await msg(666, "/team", "hacker"); flush("команда");
q.push({ update_id: uid++, my_chat_member: { chat: { id: -100, type: "channel", title: "Чужой" }, from: { username: "hacker" }, new_chat_member: { status: "administrator", can_invite_users: true } } });
q.push({ update_id: uid++, my_chat_member: { chat: { id: -200, type: "channel", title: "Стратсессия 2027" }, from: { username: "teamuser" }, new_chat_member: { status: "administrator", can_invite_users: true } } }); await Bun.sleep(300); flush("канал");
const good = { name: "Иван Петров", phone: "+7 900 111-22-33", email: "a@b.ru", tg: "@ivan", mode: "Хочу на разбор", biz: "кофейни", pd: true, offer: true, news: true, media: false, site: "https://x" };
console.log("без оферты", (await post({ ...good, offer: false }))[0], "без перс. данных", (await post({ ...good, pd: false }))[0], "чужой сайт", (await post(good, "https://evil"))[0]);
const nb = (await post({ ...good, name: "Обычный" }))[1]; console.log("обычная заявка при тестовом терминале", JSON.stringify(nb.pay), await cp("check", { InvoiceId: nb.id, Amount: "10000.00", Currency: "RUB", TestMode: "1" }), await cp("pay", { InvoiceId: nb.id, Amount: "10000.00", Currency: "RUB", TestMode: "1", TransactionId: "1" }), (await (await fetch("http://localhost:4002/status?id=" + nb.id)).json()).paid); await msg(4, "/start " + nb.id); flush("обычная заявка в боте");
const [, r] = await post({ ...good, probe: true }); console.log("заявка", JSON.stringify(r)); await Bun.sleep(700); flush("заявка");
const pd = { InvoiceId: r.id, Amount: "10000.00", Currency: "RUB", TransactionId: "777", TestMode: "1", Status: "Completed", Name: "Иван П" };
console.log("check чужая подпись", await cp("check", pd, "bad")); console.log("check нет заказа", await cp("check", { ...pd, InvoiceId: "zz" })); console.log("check 1 рубль", await cp("check", { ...pd, Amount: "1.00" })); console.log("check ок", await cp("check", pd));
await msg(5, "/start " + r.id); await btn(5, "reg"); flush("бот до оплаты");
console.log("pay", await cp("pay", pd)); await Bun.sleep(700); flush("оплата"); console.log("повторный pay", await cp("pay", pd)); await Bun.sleep(300); flush("повтор (пусто)"); console.log("check после оплаты", await cp("check", pd));
console.log("status", JSON.stringify(await (await fetch("http://localhost:4002/status?id=" + r.id)).json()));
console.log("таблица", sheet.map((s) => `${s.name}|оф ${s.offerAgreement}|пд ${s.personalDataAgreement}|рас ${s.mailingAgreement}|кейс ${s.mediaAgreement}|${s.source}`).join("\n"));
await btn(5, "reg"); await btn(5, "rz:1"); await msg(5, "Кофейни в Питере"); await btn(5, "rv:2"); await msg(5, "Как нанять управляющего"); await Bun.sleep(300); flush("анкета");
q.push({ update_id: uid++, chat_member: { chat: { id: -200 }, invite_link: { name: r.id }, old_chat_member: { status: "left" }, new_chat_member: { status: "member", user: { id: 5 } } } }); await Bun.sleep(300);
await msg(5, "А запись будет?"); const cm = mid - 1; await msg(9, "Да", "teamuser", { reply_to_message: { message_id: cm } }); flush("вопрос и ответ");
const pp = (await post({ ...good, name: "Страница оплаты", phone: "+7 900 555 33 44", site: "https://alexandrkomiagin-lgtm.github.io/strategy2027/" }))[1]; for (const n of [1, 2]) { const x = await fetch("http://localhost:4002/pay?id=" + pp.id, { redirect: "manual" }); console.log("страница оплаты", n, pp.pay.url, x.status, x.headers.get("location"), "заказов", orders.length); } console.log(JSON.stringify(orders[0])); console.log("нет заявки", (await fetch("http://localhost:4002/pay?id=zz", { redirect: "manual" })).headers.get("location"));
const nf = (await post({ ...good, name: "Без уведомления", probe: true }))[1]; const st = async (id: string) => (await (await fetch("http://localhost:4002/status?id=" + id)).json()).paid; const a0 = await st(nf.id); found = nf.id; await Bun.sleep(50); console.log("find: до", a0, "сразу", await st(nf.id)); await Bun.sleep(1600); console.log("после", await st(nf.id)); found = nb.id; await Bun.sleep(1600); console.log("обычная заявка с тестовой оплатой через find", await st(nb.id)); out.splice(0);
await msg(9, "/demo Александр", "teamuser"); const dl = out.splice(0).map((o) => o.text).join(" ").match(/start=(\w+)/)![1]; const sh0 = sheet.length; await msg(12, "/start " + dl); await btn(12, "reg"); await btn(12, "rz:1"); await msg(12, "Кофейни"); await btn(12, "rv:2"); await msg(12, "Как расти"); await Bun.sleep(900); flush("пробная ссылка"); console.log("в таблицу ушло", sheet.length - sh0);
const sw = (await post({ ...good, name: "Закрыл страницу", phone: "+7 900 444 33 44", probe: true }))[1]; await msg(11, "/start " + sw.id); out.splice(0); found = sw.id; await Bun.sleep(2500); console.log("закрыл страницу после оплаты, сам нашёл:", out.some((o) => o.chat_id === 11 && /оплату получили/.test(o.text))); found = ""; out.splice(0);
await btn(5, "paid:x"); await msg(6, "/start"); flush("пришёл без заявки");
const b2 = (await post({ ...good, name: "Анна", phone: "+7 900 222 33 44" }))[1]; await msg(7, "/start " + b2.id);
const b3 = (await post({ ...good, name: "Пётр", phone: "+7 900 333 33 44" }))[1]; await msg(8, "/start " + b3.id); await msg(9, "/paid 79003333344", "teamuser"); await btn(9, "paid:" + b3.id, "teamuser"); flush("ручная оплата");
await msg(9, "/stats", "teamuser"); await msg(9, "/list", "teamuser"); await msg(9, "/time 11:00 по Москве", "teamuser"); await msg(9, "/send Привет", "teamuser"); await btn(9, "send:go", "teamuser"); flush("команды");
console.log("amo без ключа:", amoLog.length);
mode = "live"; for (const d of ["2026-12-27T13:30", "2026-12-27T14:30", "2026-12-28T15:00", "2026-12-28T23:00", "2027-01-02T12:30", "2027-01-07T12:30", "2027-01-07T18:30", "2027-01-08T09:30", "2027-01-11T12:30"]) { proc.kill(); await proc.exited; await run(d + ":00+03:00", ""); await Bun.sleep(900); flush(d); }
proc.kill(); await proc.exited; await run("2027-01-12T12:30:00+03:00"); await Bun.sleep(2500); console.log("\n### amo подключили позже, перенос:"); console.log("поля", JSON.stringify(fields.map((f) => [f.name, f.is_api_only]))); for (const x of amoLog) console.log(JSON.stringify(x).slice(0, 900));
proc.kill(); process.exit(0);
