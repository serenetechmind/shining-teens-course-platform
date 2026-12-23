import config, { API_URL } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import * as A from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const auth = A.getAuth(initializeApp(config)), $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
async function api(path, body) {
  const r = await fetch(API_URL + "/api/admin" + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { Authorization: "Bearer " + await auth.currentUser.getIdToken(), "Content-Type": "application/json" } });
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).detail || `Server error ${r.status}`);
  return r.json();
}
const button = (path, body, text) => `<button data-path="${esc(path)}" data-body='${JSON.stringify(body)}'>${text}</button>`;

async function load() {
  const d = await api("");
  const name = id => esc(d.people.find(p => p.id === id)?.name || id);
  const ban = id => button(`/users/${id}/ban`, { banned: !d.banned.includes(id) }, d.banned.includes(id) ? "Restore" : "Suspend");
  $("msg").textContent = "";
  $("out").innerHTML = `<div class="glass">${d.people.length} accounts · ${d.people.filter(p => p.onboarded).length} onboarded · ${d.reports.length} open reports</div>
    <h2>Reports</h2>${d.reports.map(r => `<div class="cap"><p><b>${r.ad ? "Ad " + esc(d.ads.find(a => a.id === r.ad)?.title) : name(r.user)}</b>, reported by ${name(r.by)}: ${esc(r.reason)}</p>
      ${r.chat ? `<button data-chat="${esc(r.chat)}">View last messages</button><div></div>` : ""}${r.user ? ban(r.user) : ""}${button(`/reports/${r.id}/resolve`, {}, "Resolve")}</div>`).join("") || "<p>None.</p>"}
    <h2>Ads</h2><form class="glass">${["advertiser", "title", "text", "url", "image"].map(f => `<input name="${f}" placeholder="${f}${f === "image" ? " link (optional)" : ""}" ${f === "image" || f === "text" ? "" : "required"}>`).join("")}<button class="primary">Publish ad</button></form>
    ${d.ads.map(a => `<div class="cap">${esc(a.advertiser)}: ${esc(a.title)}${button(`/ads/${a.id}`, { active: !a.active }, a.active ? "Pause" : "Resume")}</div>`).join("")}
    <h2>Learners</h2>${d.people.map(p => `<div class="cap">${name(p.id)}${ban(p.id)}</div>`).join("")}`;
  $("out").querySelector("form").onsubmit = async e => {
    e.preventDefault();
    try { await api("/ads", Object.fromEntries(new FormData(e.target))); await load(); } catch (err) { $("msg").textContent = err.message; }
  };
}
$("out").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return;
  const { path, body, chat } = b.dataset;
  try {
    if (chat) b.nextElementSibling.innerHTML = (await api(`/chats/${chat}`)).map(m => `<p><small>${esc(m.sender)}</small>${esc(m.text)}</p>`).join("");
    if (path && confirm(`${b.textContent}?`)) { await api(path, JSON.parse(body)); await load(); }
  } catch (err) { $("msg").textContent = err.message; }
};
A.onAuthStateChanged(auth, user => {
  if (!user) return;
  $("msg").textContent = `Your user ID: ${user.uid}`;
  load().catch(e => $("msg").textContent = `${e.message}. Your user ID: ${user.uid}`);
});
