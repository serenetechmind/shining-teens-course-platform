import { showAd } from "./ads.js";
let ctx, inboxTimer, timer, box, chat, list;
const $ = s => box.querySelector(s);
const key = k => `c:${ctx.auth.currentUser.uid}:${k}`;
const read = k => { try { return JSON.parse(localStorage[key(k)]) || []; } catch { return []; } };
const write = (k, v) => { try { localStorage[key(k)] = JSON.stringify(v); } catch {} };
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

async function api(path, body, base = "/api/chats") {
  const r = await fetch(ctx.API_URL + base + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { Authorization: "Bearer " + await ctx.auth.currentUser.getIdToken(), "Content-Type": "application/json" } });
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).detail || `Server error ${r.status}`);
  return r.json();
}

export async function openMessages(context) {
  ctx = context;
  ctx.show(`<div id="inbox"><h2>Messages</h2><input type="search" placeholder="Search learners" aria-label="Search learners"><div id="rows"></div></div>`);
  const root = document.getElementById("inbox"), search = root.querySelector("input");
  let people = read("people");
  list = read("list");
  const row = (id, name, sub, actions) => `<div class="row glass"><b>${ctx.esc(name[0])}</b><span>${ctx.esc(name)}<small>${ctx.esc(sub)}</small></span>${actions}</div>`;
  const btn = (act, id, text) => `<button data-do="${act}" data-id="${id}">${text}</button>`;
  const render = () => {
    const q = search.value.toLowerCase(), match = n => n.toLowerCase().includes(q);
    const incoming = list.filter(c => c.incoming && match(c.name)).map(c => row(c.id, c.name, "Wants to message you", btn("yes", c.id, "Accept") + btn("no", c.id, "Decline") + btn("report", c.other, "Report")));
    const chats = list.filter(c => c.status === "accepted" && match(c.name)).map(c => row(c.id, c.name, c.last || "Say hello", btn("open", c.id, "Open")));
    const others = people.filter(p => match(p.name || "Learner")).map(p => {
      const c = list.find(x => x.other === p.id);
      if (c?.status === "accepted" || c?.incoming) return "";
      const waiting = c?.status === "pending";
      return row(p.id, p.name || "Learner", ctx.tracks[p.track || 0], (waiting ? "<small>Requested</small>" : btn("ask", p.id, "Send request")) + btn("report", p.id, "Report"));
    });
    const section = (title, rows) => rows.join("") ? `<h3>${title}</h3>${rows.join("")}` : "";
    root.querySelector("#rows").innerHTML = section("Requests", incoming) + section("Chats", chats) + section("Learners", others) || `<p class="mute">No learners to show yet.</p>`;
  };
  const refresh = async () => { list = await api(""); write("list", list); render(); };
  search.oninput = render;
  root.onclick = async e => {
    const b = e.target.closest("[data-do]"); if (!b) return;
    e.stopPropagation(); b.disabled = true;
    const { id } = b.dataset, act = b.dataset.do;
    try {
      if (act === "open") return open(list.find(c => c.id === id));
      if (act === "report") {
        const reason = prompt("Why are you reporting this person?")?.trim();
        if (reason?.length >= 3) { await api(`/users/${id}/report`, { reason }, "/api"); ctx.say("Report sent."); }
      }
      else if (act === "ask") await api("", { uid: id });
      else await api(`/${id}/respond`, { accept: act === "yes" });
      await refresh();
    } catch (err) { b.disabled = false; ctx.say(err.message); }
  };
  render();
  try {
    [people] = await Promise.all([api("/users", null, "/api"), refresh()]);
    write("people", people); render();
  } catch (err) { ctx.say(err.message); }
  // Look for new requests while this screen is open.
  clearInterval(inboxTimer);
  inboxTimer = setInterval(() => {
    if (!root.isConnected) return clearInterval(inboxTimer);
    if (!document.hidden && !chat) refresh().catch(() => {});
  }, 15000);
}

const sheetItems = [["Gallery","#3b82f6","M4 5h16v14H4zM4 16l5-5 5 5 2-2 4 4"],["Camera","#e4486f","M4 8h4l2-3h4l2 3h4v11H4zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6"],["Poll","#e8a020","M6 19v-7M12 19V5M18 19v-4"],["Event","#ec4899","M5 6h14v14H5zM5 10h14M9 3v4M15 3v4"],["Book","#16a36a","M6 4h12v16H6zM6 16h12"],["List","#6d5bd0","M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"],["Note","#2f7de1","M5 4h14v10l-6 6H5zM13 20v-6h6M9 9h6"]];
const tool = (act, label, d) => `<button type="button" data-act="${act}" aria-label="${label}">${icon(d)}</button>`;

function open(c) {
  if (chat) close();
  chat = c; ctx.say("");
  box = document.createElement("div"); box.className = "chat";
  box.innerHTML = `<div class="top">${tool("back", "Back", "M15 5l-7 7 7 7")}<b class="avatar">${ctx.esc(c.name[0])}</b><span>${ctx.esc(c.name)}<small>Direct message</small></span>
    ${tool("soon", "Voice call", "M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4C11 20 4 13 5 4")}${tool("soon", "Video call", "M3 7h12v10H3zM15 11l6-4v10l-6-4")}${tool("info", "Chat info", "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M12 11v6M12 7v1")}</div>
    <div class="msgs" aria-live="polite"></div><p class="note" role="status"></p><div class="sheet" hidden></div>
    <form>${tool("emoji", "Emoji", "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18M8 14q4 4 8 0M9 9v1M15 9v1")}<input maxlength="2000" placeholder="Message" aria-label="Message">${tool("attach", "Attach", "M19 11l-8 8a5 5 0 0 1-7-7l9-9a3 3 0 0 1 5 5l-9 9a1 1 0 0 1-2-2l8-8")}${tool("soon", "Camera", sheetItems[1][2])}<button class="send" aria-label="Send">${icon("M4 4l17 8-17 8 3-8zM7 12h14")}</button></form>`;
  document.body.append(box);
  box.onclick = click;
  $("form").onsubmit = e => {
    e.preventDefault();
    const input = $("input"), text = input.value.trim();
    if (!text) return;
    const m = { id: crypto.randomUUID(), text, at: Date.now(), mine: true, state: "sending" };
    input.value = ""; put([m]); deliver(chat.id, m);
  };
  paint(read(c.id)); poll(true);
}

function put(items, id = chat.id) {
  const all = new Map(read(id).map(m => [m.id, m]));
  items.forEach(m => all.set(m.id, m));
  const sorted = [...all.values()].sort((a, b) => a.at - b.at).slice(-100);
  write(id, sorted);
  if (chat?.id === id) paint(sorted);
}
function paint(items) {
  const el = $(".msgs");
  el.innerHTML = items.map(m => `<div class="msg ${m.mine ? "mine" : ""}">${ctx.esc(m.text)}<small>${new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${m.state ? ` · ${m.state === "failed" ? `<button data-retry-id="${m.id}">Not sent. Retry</button>` : "sending"}` : ""}</small></div>`).join("") || `<p>No messages yet. Say hello.</p>`;
  if (items.length) { const slot = document.createElement("div"); el.append(slot); showAd(slot); }
  el.scrollTop = el.scrollHeight;
}
async function deliver(id, m) {
  try { const r = await api(`/${id}/messages`, { id: m.id, text: m.text }); put([{ ...m, at: r.at, state: "" }], id); }
  catch (err) { put([{ ...m, state: "failed" }], id); if (chat?.id === id) $(".note").textContent = err.message; }
}
// Check for new messages every 4 seconds while the chat is open and visible.
async function poll(first) {
  clearTimeout(timer);
  const id = chat?.id; if (!id) return;
  if (!document.hidden) try {
    const sent = read(id).filter(m => !m.state);
    const fresh = await api(`/${id}/messages?after=${first || !sent.length ? 0 : sent.at(-1).at - 5000}`);
    if (chat?.id !== id) return;
    const known = new Set(sent.map(m => m.id));
    if (fresh.some(m => !known.has(m.id))) put(fresh);
  } catch {}
  if (chat?.id === id) timer = setTimeout(poll, 4000);
}
function close() { clearTimeout(timer); chat = null; box.remove(); }

async function click(e) {
  e.stopPropagation();
  const b = e.target.closest("button"), sheet = $(".sheet"), note = $(".note");
  if (!b) return void (sheet.hidden = true);
  const { act, emoji, retryId, menu } = b.dataset;
  try {
    if (act === "back") { close(); openMessages(ctx); }
    if (act === "soon") note.textContent = `${b.getAttribute("aria-label") || b.textContent}: coming soon.`;
    if (act === "attach") { sheet.innerHTML = `<i></i>` + sheetItems.map(([n, col, d]) => `<button data-act="soon"><em style="color:${col}">${icon(d)}</em>${n}</button>`).join(""); sheet.hidden = !sheet.hidden; }
    if (act === "emoji") { sheet.innerHTML = `<i></i>` + [..."😀😂😍🥳👍🙏🔥🎉"].map(x => `<button data-emoji="${x}">${x}</button>`).join(""); sheet.hidden = !sheet.hidden; }
    if (emoji) $("input").value += emoji;
    if (act === "info") { sheet.innerHTML = `<i></i><button data-menu="block">${chat.blocked ? "Unblock" : "Block"}</button><button data-menu="report">Report</button>`; sheet.hidden = false; }
    if (menu === "block") { await api(`/${chat.id}/block`, { blocked: !chat.blocked }); chat.blocked = !chat.blocked; sheet.hidden = true; note.textContent = chat.blocked ? "Blocked." : "Unblocked."; }
    if (menu === "report") {
      sheet.innerHTML = `<i></i><textarea maxlength="500" aria-label="What happened?" placeholder="What happened?"></textarea><button data-menu="submit">Send report</button>`;
    }
    if (menu === "submit") { await api(`/${chat.id}/report`, { reason: $("textarea").value }); sheet.hidden = true; note.textContent = "Report sent."; }
    if (retryId) { const m = read(chat.id).find(x => x.id === retryId); put([{ ...m, state: "sending" }]); deliver(chat.id, m); }
  } catch (err) { note.textContent = err.message; }
}
export function closeChat() { if (chat) close(); }
