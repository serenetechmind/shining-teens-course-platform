import { openMessages, closeChat } from "./chat.js";
import { initAds, showAd } from "./ads.js";
import config, { API_URL } from "./config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import * as A from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const auth = A.getAuth(initializeApp(config)), $ = id => document.getElementById(id);
const plan = await (await fetch("plan.json")).json();
let S, players = [], timer;
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const videoId = url => url.match(/(?:v=|youtu\.be\/)([\w-]{11})/)?.[1];
const say = t => $("msg").textContent = t;
const percent = id => { const v = S.videos[id]; return v ? Math.min(100, Math.round(100 * v.seen.length / v.total)) : 0; };

async function api(method, body) {
  const r = await fetch(API_URL + "/api/progress", { method, body: body && JSON.stringify(body),
    headers: { Authorization: "Bearer " + await auth.currentUser.getIdToken(), "Content-Type": "application/json" } });
  if (!r.ok) throw Error(`Server error ${r.status}`);
  return r.json();
}
const read = k => { try { return JSON.parse(localStorage[k]); } catch { return null; } };
const write = (k, v) => { try { localStorage[k] = JSON.stringify(v); } catch {} };
const fresh = () => ({ days: {}, track: 0, start: "", done: {}, links: {}, videos: {} });
const merge = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === "object" ? { ...a[k], ...v } : v; return a; };
let uid, sending = false;
// Save on the device first, then send to the server in the background.
function save(patch) {
  merge(S, patch); write("s:" + uid, S);
  write("q:" + uid, merge(read("q:" + uid) || {}, patch));
  sync();
}
async function sync() {
  const q = uid && read("q:" + uid);
  if (sending || !q) return;
  sending = true;
  const sent = JSON.stringify(q), key = "q:" + uid;
  try {
    await api("PATCH", q);
    if (localStorage[key] === sent) localStorage.removeItem(key);
    say("");
  } catch { say("Saved on this device. It will sync when the server is reachable."); sending = false; return; }
  sending = false; sync();
}
addEventListener("online", sync);

function show(html) {
  stopVideos();
  const swap = () => { $("screen").innerHTML = `<div class="enter">${html}</div>`; scrollTo(0, 0); };
  swap();
}
const options = () => plan.map((t, i) => `<option value="${i}" ${i === S.track ? "selected" : ""}>${esc(t.n)}</option>`).join("");

function signIn(mode = "in") {
  const up = mode === "up";
  show(`<div class="glass login"><h2>${up ? "Create your account" : "Welcome back"}</h2><p class="mute">Your 90-day plan, saved as you go.</p>
    <button class="social" data-provider="Google"><b>G</b>Continue with Google</button>
    <button class="social" data-provider="Facebook"><b>f</b>Continue with Facebook</button>
    <button class="social" data-provider="Twitter"><b>X</b>Continue with X</button>
    <p class="or">or use email</p>
    <input id="email" type="email" autocomplete="email" placeholder="Email" aria-label="Email">
    <input id="pass" type="password" autocomplete="${up ? "new" : "current"}-password" placeholder="Password" aria-label="Password">
    <button class="primary" data-email="${up ? "createUserWithEmailAndPassword" : "signInWithEmailAndPassword"}">${up ? "Create account" : "Sign in"}</button>
    <button class="text" data-mode="${up ? "in" : "up"}">${up ? "I already have an account" : "New here? Create an account"}</button>
    ${up ? "" : '<button class="text" data-reset>Forgot password?</button>'}</div>`);
}

function onboard(step = 0) {
  const steps = [
    `<h2>What should we call you?</h2><input id="name" maxlength="40" value="${esc(S.name || auth.currentUser.displayName || "")}">
     <label><input type="checkbox" id="ok">I am 18 or older, or my parent or guardian agrees to me joining</label>`,
    `<h2>Pick your track</h2><select id="pick">${options()}</select>`,
    `<h2>When do you start?</h2><input id="date" type="date" value="${S.start || new Date().toLocaleDateString("en-CA")}">`];
  show(`<div class="glass"><p>Step ${step + 1} of 3</p>${steps[step]}<button class="primary" data-step="${step}">${step < 2 ? "Continue" : "Open my dashboard"}</button></div>`);
}

const done = key => S.done[`${S.track}${key}`];

let view = "home";
const today = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return d.toLocaleDateString("en-CA"); };
const mark = () => { if (!S.days?.[today()]) save({ days: { [today()]: true } }); };
const complete = t => [...Array(12).keys()].every(i => S.done[`${t}w${i}`]) && [0, 1, 2].every(i => S.done[`${t}c${i}`]);
const allowed = i => i === S.track || complete(i) || [...new Set([S.track, ...Object.keys(S.done).map(k => +k[0])])].every(t => t === i || complete(t));
function streak() {
  const days = S.days || {};
  let now = 0, best = 0, run = 0, previous = 0;
  for (let i = days[today()] ? 0 : 1; days[today(i)]; i++) now++;
  for (const d of Object.keys(days).sort()) { const t = Date.parse(d); run = t - previous === 864e5 ? run + 1 : 1; previous = t; best = Math.max(best, run); }
  return `<div class="glass"><h3>🔥 ${now}-day streak</h3><p class="mute">Best: ${best}. Watch a lesson or finish a task each day.</p>
    <div class="streak">${[...Array(14).keys()].reverse().map(i => `<i class="${days[today(i)] ? "on" : ""}" title="${today(i)}"></i>`).join("")}</div></div>`;
}
function home() {
  const weeks = plan[S.track].w, n = weeks.filter((_, i) => done("w" + i)).length;
  const caps = [0, 1, 2].filter(i => done("c" + i)).length;
  const day = Math.floor((Date.now() - new Date(S.start + "T00:00")) / 864e5) + 1;
  const next = weeks.findIndex((_, i) => !done("w" + i));
  show(`<h2>Hi ${esc(S.name)}</h2><p>${day < 1 ? "Your plan starts soon." : day > 90 ? "Time for your Day 90 retake." : `Day ${day} of 90`}</p>
    <div class="dash">${streak()}<div class="glass"><div class="ring">${Math.round(n / 12 * 100)}%</div><p>${n} of 12 weeks and ${caps} of 3 projects done</p></div>
    <div class="glass">${next < 0 ? "<h3>All weeks done. Get ready for your retake.</h3>" : `<h3>Up next: week ${next + 1}</h3><p>${esc(weeks[next][1])}</p>`}
    <button class="primary" data-go="plan">Continue learning</button></div>
    <div class="wide"><select id="track" aria-label="Your track">${plan.map((t, i) => `<option value="${i}" ${i === S.track ? "selected" : ""} ${allowed(i) ? "" : "disabled"}>${allowed(i) ? "" : "🔒 "}${esc(t.n)}</option>`).join("")}</select>
    <p class="mute">${complete(S.track) ? "Course complete. You can start another." : "Finish all weeks and projects to unlock other courses."}</p><div id="ad"></div></div></div>`);
  showAd($("ad"));
  view = "home"; active("home");
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(".ring")?.style.setProperty("--p", n / 12 * 100)));
}
const active = tab => document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === tab));
function soon(tab, title) {
  show(`<div class="glass soon"><h2>${title}</h2><p>Coming soon.</p></div>`);
  view = tab; active(tab);
}
function profile() {
  show(`<div class="glass soon"><h2>${esc(S.name || "Your profile")}</h2><p>${esc(auth.currentUser.email || "")}</p><p class="mute">${esc(plan[S.track].n)}</p><button data-out>Sign out</button></div>`);
  view = "profile"; active();
}

const box = (key, text) => `<label><input type="checkbox" data-done="${key}" ${S.done[key] ? "checked disabled" : ""}>${text}</label>`;
function lessons() {
  const t = plan[S.track], open = i => i === 0 || done("w" + (i - 1));
  show(`<button data-go="home">Back to dashboard</button>` + t.w.map(([n, topic, note, title, url]) => {
    const id = videoId(url), i = n - 1, key = `${S.track}w${i}`, m = n / 4 - 1;
    const week = !open(i) ? `<div class="cap locked">🔒 Week ${n}: ${esc(topic)}</div>`
      : `<details data-video="${id}" data-n="${n}" class="${S.done[key] ? "done" : ""}"><summary>Week ${n}: ${esc(topic)}</summary><p>${esc(note)}</p><p>${esc(title)}</p>
      <div><div id="p${n}"></div></div><p>Watched <span data-pct="${id}">${percent(id)}</span>%</p>
      <a href="${esc(url)}" target="_blank" rel="noopener">Video not playing? Open it on YouTube</a>${box(key, "I finished this week")}</details>`;
    const link = `${S.track}p${m}`;
    return week + (n % 4 || !open(i) ? "" : `<div class="cap"><h3>Month ${n / 4} project</h3><p>${esc(t.c[m])}</p>${box(`${S.track}c${m}`, "I built this project")}
      <input data-link="${link}" placeholder="Link to your work" value="${esc(S.links[link] || "")}"></div>`);
  }).join(""));
  view = "plan";
  document.querySelectorAll("details").forEach(d => d.ontoggle = () => d.open && load(d, d.dataset.n));
}
function load(details, n) {
  if (details.player || !window.YT?.Player) return;
  const id = details.dataset.video;
  details.player = new YT.Player(`p${n}`, { videoId: id, playerVars: { playsinline: 1, rel: 0 },
    events: { onStateChange: e => e.data === YT.PlayerState.PLAYING ? track(e.target, id) : flush() } });
  players.push(details.player);
}

let current;
function track(player, id) {
  flush();
  players.forEach(p => p !== player && p.pauseVideo?.());
  current = id;
  let ticks = 0;
  timer = setInterval(() => {
    const total = Math.ceil(player.getDuration() / 10);
    if (!total) return;
    const v = S.videos[id] ||= { seen: [], total }, block = Math.floor(player.getCurrentTime() / 10);
    if (!v.seen.includes(block)) v.seen.push(block);
    document.querySelectorAll(`[data-pct="${id}"]`).forEach(x => x.textContent = percent(id));
    if (++ticks % 6 === 0) { save({ videos: { [id]: v } }); mark(); }
  }, 5000);
}
function flush() {
  clearInterval(timer);
  if (current && S.videos[current]) save({ videos: { [current]: S.videos[current] } });
  current = null;
}
function stopVideos() { flush(); players.forEach(p => p.destroy()); players = []; }


document.onclick = async e => {
  const b = e.target.closest("button"); if (!b) return;
  const { provider, email, go, step, mode, tab } = b.dataset;
  if (tab) closeChat();
  if (tab === "home") return S.onboarded ? home() : onboard();
  if (tab === "profile") return profile();
  if (tab === "messages") { view = tab; active(tab); return openMessages({ tracks: plan.map(t => t.n), show, esc, say, auth, API_URL }); }
  if (tab) return soon(tab, b.getAttribute("aria-label") || b.textContent.trim());
  if (mode) return signIn(mode);
  if ("retry" in b.dataset) return start();
  try {
    say("");
    if (provider) await A.signInWithPopup(auth, new A[provider + "AuthProvider"]());
    if (email) await A[email](auth, $("email").value, $("pass").value);
    if ("reset" in b.dataset) { await A.sendPasswordResetEmail(auth, $("email").value); say("Check your email for a reset link."); }
    if ("out" in b.dataset) { await sync(); localStorage.removeItem("s:" + uid); Object.keys(localStorage).filter(k => k.startsWith("c:")).forEach(k => localStorage.removeItem(k)); await A.signOut(auth); location.reload(); }
    if (go === "home") home();
    if (go === "plan") lessons();
    if (step === "0") {
      if (!$("name").value.trim() || !$("ok").checked) return say("Add your name and tick the box to continue.");
      save({ name: $("name").value.trim(), consent: true }); onboard(1);
    }
    if (step === "1") { save({ track: +$("pick").value }); onboard(2); }
    if (step === "2") { save({ start: $("date").value, onboarded: true }); home(); }
  } catch (err) {
    say(err.code === "auth/account-exists-with-different-credential" ? "That email already uses another sign-in method. Use that one." : err.message);
  }
};
$("screen").onchange = e => {
  const { done: key, link } = e.target.dataset;
  if (e.target.id === "track") { save({ track: +e.target.value }); home(); }
  if (key) {
    if (!confirm("Mark this as finished? You can't undo it.")) return void (e.target.checked = false);
    save({ done: { [key]: true } }); mark(); lessons();
  }
  if (link) save({ links: { [link]: e.target.value } });
};

async function start() {
  const user = auth.currentUser; uid = user.uid;
  const cached = read("s:" + uid), isNew = user.metadata.creationTime === user.metadata.lastSignInTime;
  S = cached || fresh();
  initAds({ auth, API_URL, uid }).then(() => view === "home" && $("ad") && showAd($("ad")));
  document.body.classList.add("in");
  const open = () => S.onboarded ? home() : onboard();
  if (cached || isNew) open();
  else { document.body.classList.add("busy"); show(`<div class="glass skeleton"></div><div class="glass skeleton"></div>`); }
  try {
    const before = JSON.stringify(S), server = await api("GET");
    if (auth.currentUser?.uid !== uid) return;
    S = merge(merge(fresh(), server), read("q:" + uid) || {}); write("s:" + uid, S);
    document.body.classList.remove("busy");
    if (!cached && !isNew) open();
    else if (before !== JSON.stringify(S) && S.onboarded && view === "home") home();
    sync();
  } catch (e) {
    if (cached || isNew) return say("Working from this device. We'll sync when the server is reachable.");
    show(`<div class="glass"><h2>We couldn't load your progress</h2><p class="mute">${esc(e.message)}</p>
      <button class="primary" data-retry>Try again</button><button data-out>Sign out</button></div>`);
  }
}
A.onAuthStateChanged(auth, user => {
  if (user) return start();
  closeChat(); uid = null; document.body.classList.remove("in", "busy"); signIn();
});
navigator.serviceWorker?.register("sw.js");
