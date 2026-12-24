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
const plan = await (await fetch("plan.json")).json();
const button = (path, body, text, cls = "") => `<button class="${cls}" data-path="${esc(path)}" data-body='${JSON.stringify(body)}'>${text}</button>`;
const pill = (ok, yes, no) => `<span class="pill ${ok ? "" : "off"}">${ok ? yes : no}</span>`;
let d, tab = "Overview", picture = "";
const person = id => d.people.find(p => p.id === id);
const name = id => esc(person(id)?.name || id);
const ban = id => d.banned.includes(id) ? button(`/users/${id}/ban`, { banned: false }, "Restore") : button(`/users/${id}/ban`, { banned: true }, "Suspend", "danger");

const views = {
  Overview() {
    const joined = d.people.filter(p => p.onboarded);
    const stat = (n, label) => `<div class="card"><b>${n}</b><span class="mute">${label}</span></div>`;
    const counts = plan.map((t, i) => [t.n, joined.filter(p => (p.track || 0) === i).length]);
    const max = Math.max(1, ...counts.map(c => c[1]));
    return `<div class="stats">${stat(d.people.length, "Accounts")}${stat(joined.length, "Onboarded")}${stat(d.reports.length, "Open reports")}${stat(d.ads.filter(a => a.active).length, "Live ads")}${stat(d.banned.length, "Suspended")}</div>
      <div class="card"><h2>Learners by track</h2>${counts.map(([t, n]) => `<div class="bar"><span>${esc(t)}</span><div><i style="display:block;width:${n / max * 100}%"></i></div><b>${n}</b></div>`).join("")}</div>`;
  },
  Reports: () => d.reports.map(r => `<div class="card"><h2>${r.ad ? "Ad: " + esc(d.ads.find(a => a.id === r.ad)?.title) : name(r.user)}</h2><p>${esc(r.reason)}</p><p><small>Reported by ${name(r.by)} · ${new Date(r.at).toLocaleString()}</small></p>
      <div class="actions">${r.chat ? `<button data-chat="${esc(r.chat)}">View messages</button>` : ""}${r.user ? ban(r.user) : ""}${button(`/reports/${r.id}/resolve`, {}, "Resolve", "primary")}</div><div></div></div>`).join("") || `<div class="card">No open reports.</div>`,
  Learners: () => `<div class="card"><input type="search" placeholder="Search by name" aria-label="Search by name"><div class="scroll"><table><tr><th>Name</th><th>Track</th><th>Status</th><th></th></tr>
      ${d.people.map(p => `<tr data-name="${esc((p.name || p.id).toLowerCase())}"><td>${name(p.id)}</td><td>${p.onboarded ? esc(plan[p.track || 0].n) : "Not onboarded"}</td><td>${pill(!d.banned.includes(p.id), "Active", "Suspended")}</td><td>${ban(p.id)}</td></tr>`).join("")}</table></div></div>`,
  Ads: () => `<div class="two"><form class="card"><h2>New ad</h2><input name="advertiser" placeholder="Advertiser" maxlength="40" required><input name="title" placeholder="Title" maxlength="60" required><textarea name="text" placeholder="Short description" maxlength="140"></textarea><input name="url" type="url" placeholder="https://link" pattern="https://.*" required>
      <label>Image (optional)<input type="file" accept="image/*"></label><button class="primary">Publish ad</button></form>
      <div class="card"><h2>Preview</h2><small>Sponsored · <span data-p="advertiser">Advertiser</span></small><div class="preview"><div><b data-p="title">Title</b><br><span data-p="text" class="mute">Short description</span></div><img id="shot" alt=""></div></div></div>
      <div class="card scroll"><table><tr><th></th><th>Ad</th><th>Status</th><th></th></tr>${d.ads.map(a => `<tr><td><img src="${esc(a.image)}" alt=""></td><td><b>${esc(a.title)}</b><br><small>${esc(a.advertiser)}</small></td><td>${pill(a.active, "Live", "Paused")}</td><td>${button(`/ads/${a.id}`, { active: !a.active }, a.active ? "Pause" : "Resume")}</td></tr>`).join("")}</table></div>`
};

function render() {
  $("title").textContent = tab; picture = "";
  document.querySelector("nav").innerHTML = Object.keys(views).map(k => `<button data-tab="${k}" aria-current="${k === tab}">${k}${k === "Reports" && d.reports.length ? ` <span class="pill off">${d.reports.length}</span>` : ""}</button>`).join("");
  $("out").innerHTML = views[tab]();
}
async function load() { d = await api(""); $("msg").textContent = ""; render(); }
const fail = e => $("msg").textContent = e.message;

// Shrink the picture in the browser so it fits inside the ad's Firestore document.
async function shrink(file) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 400 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const paint = canvas.getContext("2d");
  paint.fillStyle = "#fff"; paint.fillRect(0, 0, canvas.width, canvas.height); paint.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (let quality = 0.8; quality > 0.2; quality -= 0.15) {
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.length <= 60000) return data;
  }
  throw Error("That image is too detailed. Try a simpler one.");
}

document.querySelector("nav").onclick = e => { const b = e.target.closest("[data-tab]"); if (b && d) { tab = b.dataset.tab; render(); } };
$("refresh").onclick = () => load().catch(fail);
$("out").oninput = e => {
  if (e.target.type === "search") document.querySelectorAll("tr[data-name]").forEach(r => r.hidden = !r.dataset.name.includes(e.target.value.toLowerCase()));
  const preview = document.querySelector(`[data-p="${e.target.name}"]`);
  if (preview) preview.textContent = e.target.value;
};
$("out").onchange = async e => {
  if (e.target.type !== "file") return;
  try { picture = e.target.files[0] ? await shrink(e.target.files[0]) : ""; $("shot").src = picture; $("msg").textContent = ""; }
  catch (err) { picture = ""; e.target.value = ""; $("shot").src = ""; fail(Error(err.message || "Could not read that image.")); }
};
$("out").onsubmit = async e => {
  e.preventDefault();
  const { advertiser, title, text, url } = Object.fromEntries(new FormData(e.target));
  const send = e.target.querySelector(".primary"); send.disabled = true;
  try { await api("/ads", { advertiser, title, text, url, image: picture }); await load(); }
  catch (err) { send.disabled = false; fail(err); }
};
$("out").onclick = async e => {
  const b = e.target.closest("button[data-path], button[data-chat]"); if (!b) return;
  const { path, body, chat } = b.dataset;
  try {
    if (chat) b.parentElement.nextElementSibling.innerHTML = (await api(`/chats/${chat}`)).map(m => `<p><small>${name(m.sender)}</small><br>${esc(m.text)}</p>`).join("");
    else if (confirm(`${b.textContent}?`)) { await api(path, JSON.parse(body)); await load(); }
  } catch (err) { fail(err); }
};
A.onAuthStateChanged(auth, user => {
  if (!user) return;
  $("msg").textContent = "Loading…";
  load().catch(e => $("msg").textContent = `${e.message}. Your user ID: ${user.uid}`);
});
