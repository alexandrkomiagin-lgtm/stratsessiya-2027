// Мок Telegram, amoCRM и таблицы + сценарий
import { rmSync } from "fs";
const out: any[] = [], amoLog: any[] = [], sheet: any[] = []; let q: any[] = [], uid = 1, mid = 100, pipes: any[] = [];
Bun.serve({ port: 4001, async fetch(r) {
  const p = new URL(r.url).pathname, b: any = r.method === "GET" ? {} : await r.json().catch(() => ({}));
  if (p.startsWith("/bot")) { const m = p.split("/")[2];
    if (m === "getMe") return Response.json({ ok: true, result: { username: "test_bot" } });
    if (m === "getUpdates") { await Bun.sleep(60); const x = q; q = []; return Response.json({ ok: true, result: x }); }
    if (m === "sendMessage") { out.push(b); return Response.json({ ok: true, result: { message_id: ++mid } }); }
    return Response.json({ ok: true, result: {} }); }
  if (p === "/sheet") { sheet.push(b); return Response.json({ ok: true }); }
  if (p === "/api/v4/leads/pipelines") { if (r.method === "POST") { pipes.push({ id: 7, name: b[0].name, _embedded: { statuses: b[0]._embedded.statuses.map((s: any, i: number) => ({ id: 70 + i, name: s.name })) } }); } return Response.json({ _embedded: { pipelines: pipes } }); }
  amoLog.push([r.method, p, b]); return Response.json(p.endsWith("complex") ? [{ id: 555, contact_id: 1 }] : {});
} });
let proc: any;
const run = (fake: string) => { proc = Bun.spawn(["./node_modules/.bin/bun", "index.ts"], { env: { ...process.env, TG_API: "http://localhost:4001", AMO_API: "http://localhost:4001", SHEET_URL: "http://localhost:4001/sheet", BOT_TOKEN: "x", AMO_TOKEN: "y", TEAM_USERNAMES: "teamuser", DB: "/tmp/t.sqlite", PORT: "4002", POLL: "0", TICK: "400", FAKE_NOW: fake }, stdout: "inherit", stderr: "inherit" }); return Bun.sleep(900); };
for (const s of ["", "-wal", "-shm"]) rmSync("/tmp/t.sqlite" + s, { force: true });
const msg = (chat: number, text: string, un = "vasya", x: any = {}) => { q.push({ update_id: uid++, message: { message_id: ++mid, chat: { id: chat, type: "private" }, from: { username: un, first_name: "Имя" }, text, ...x } }); return Bun.sleep(250); };
const btn = (chat: number, data: string, un = "vasya") => { q.push({ update_id: uid++, callback_query: { id: "1", data, from: { username: un }, message: { message_id: 1, chat: { id: chat, type: "private" } } } }); return Bun.sleep(300); };
const flush = (t: string) => { console.log(`\n### ${t}`); for (const o of out.splice(0)) console.log(`→${o.chat_id}: ${o.text.replace(/\n/g, " / ").slice(0, 330)} ${o.reply_markup?.inline_keyboard ? JSON.stringify(o.reply_markup.inline_keyboard.flat().map((k: any) => k.text)) : ""}`); };
const post = (b: any, origin = "https://alexandrkomiagin-lgtm.github.io") => fetch("http://localhost:4002/lead", { method: "POST", headers: { origin }, body: JSON.stringify(b) }).then(async (r) => [r.status, await r.json()] as any);
await run("2026-12-27T12:00:00+03:00");
await msg(9, "/team", "teamuser"); await msg(666, "/team", "hacker"); flush("команда и чужой /team");
const good = { name: "Иван Петров", phone: "+7 900 111-22-33", email: "a@b.ru", tg: "@ivan", mode: "Хочу на разбор", biz: "кофейни <b>", pd: true, site: "https://x" };
console.log("плохой origin", await post(good, "https://evil"), "без согласия", await post({ ...good, pd: false }));
const [, r] = await post(good); console.log("ok", r); await Bun.sleep(700); flush("заявка");
console.log("sheet", sheet.length, sheet[0]?.phone, "amo", JSON.stringify(amoLog.splice(0)));
await msg(5, "/start " + r.link.split("=")[1]); flush("start");
await btn(5, "reg"); await btn(5, "rz:1"); await msg(5, "Кофейни в Питере"); await btn(5, "rv:2"); await msg(5, "Как нанять управляющего"); await Bun.sleep(700); flush("анкета");
console.log("amo", JSON.stringify(amoLog.splice(0)));
await msg(5, "А запись будет?"); const cardMid = mid - 1; flush("вопрос");
await msg(9, "Да", "teamuser", { reply_to_message: { message_id: cardMid } }); flush("ответ команды");
await btn(5, "paid:" + r.link.split("=")[1]); flush("участник сам жмёт оплату (должно быть пусто)");
await btn(9, "paid:" + r.link.split("=")[1], "teamuser"); await msg(9, "/time 11:00 по Москве", "teamuser"); await msg(9, "/zoom https://zoom.us/j/1", "teamuser"); flush("оплата, время, zoom");
await msg(6, "/start"); await btn(6, "reg"); await msg(6, "", "olya", { contact: { phone_number: "+79005556677" } }); await Bun.sleep(600); flush("без сайта"); console.log("sheet", sheet.length, "amo", amoLog.splice(0).length);
await msg(7, "/start " + (await post({ ...good, name: "Анна" }))[1].link.split("=")[1]); out.splice(0);
await msg(9, "/stats", "teamuser"); await msg(9, "/list", "teamuser"); await msg(9, "/send Привет", "teamuser"); await btn(9, "send:go", "teamuser"); flush("команды");
await btn(6, "rz:0"); await msg(6, "Одежда"); await btn(6, "rv:0"); await msg(6, "Рост"); out.splice(0);
for (const d of ["2026-12-27T14:00", "2026-12-28T13:00", "2026-12-28T23:00", "2027-01-02T12:30", "2027-01-05T12:30", "2027-01-07T12:30", "2027-01-07T18:30", "2027-01-08T09:30", "2027-01-09T09:30", "2027-01-10T09:30", "2027-01-11T12:30"]) { proc.kill(); await proc.exited; await run(d + ":00+03:00"); await Bun.sleep(900); flush(d); }
proc.kill(); process.exit(0);
