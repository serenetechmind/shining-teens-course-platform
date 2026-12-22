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
const save = patch => { Object.entries(patch).forEach(([k, v]) => S[k] = typeof v === "object" ? { ...S[k], ...v } : v);
  return api("PATCH", patch).catch(e => say(e.message)); };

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

function home() {
  const weeks = plan[S.track].w, n = weeks.filter((_, i) => done("w" + i)).length;
  const caps = [0, 1, 2].filter(i => done("c" + i)).length;
  const day = Math.floor((Date.now() - new Date(S.start + "T00:00")) / 864e5) + 1;
  const next = weeks.findIndex((_, i) => !done("w" + i));
  show(`<h2>Hi ${esc(S.name)}</h2><p>${day < 1 ? "Your plan starts soon." : day > 90 ? "Time for your Day 90 retake." : `Day ${day} of 90`}</p>
    <div class="glass"><div class="ring">${Math.round(n / 12 * 100)}%</div><p>${n} of 12 weeks and ${caps} of 3 projects done</p></div>
    <div class="glass">${next < 0 ? "<h3>All weeks done. Get ready for your retake.</h3>" : `<h3>Up next: week ${next + 1}</h3><p>${esc(weeks[next][1])}</p>`}
    <button class="primary" data-go="plan">Continue learning</button></div>
    <select id="track" aria-label="Your track">${options()}</select><button data-out>Sign out</button>`);
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector(".ring")?.style.setProperty("--p", n / 12 * 100)));
}

const box = (key, text) => `<label><input type="checkbox" data-done="${key}" ${S.done[key] ? "checked" : ""}>${text}</label>`;
function lessons() {
  const t = plan[S.track];
  show(`<button data-go="home">Back to dashboard</button>` + t.w.map(([n, topic, note, title, url]) => {
    const id = videoId(url);
    return `<details data-video="${id}"><summary>Week ${n}: ${esc(topic)}</summary><p>${esc(note)}</p><p>${esc(title)}</p>
      <div><div id="p${n}"></div></div><p>Watched <span data-pct="${id}">${percent(id)}</span>%</p>
      <a href="${esc(url)}" target="_blank" rel="noopener">Video not playing? Open it on YouTube</a>${box(`${S.track}w${n - 1}`, "I finished this week")}</details>`
      + (n % 4 ? "" : `<div class="cap"><h3>Month ${n / 4} project</h3><p>${esc(t.c[n / 4 - 1])}</p>${box(`${S.track}c${n / 4 - 1}`, "I built this project")}
      <input data-link="${S.track}p${n / 4 - 1}" placeholder="Link to your work" value="${esc(S.links[`${S.track}p${n / 4 - 1}`] || "")}"></div>`);
  }).join(""));
  document.querySelectorAll("details").forEach((d, i) => d.ontoggle = () => d.open && load(d, i + 1));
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
    if (++ticks % 6 === 0) save({ videos: { [id]: v } });
  }, 5000);
}
function flush() {
  clearInterval(timer);
  if (current && S.videos[current]) save({ videos: { [current]: S.videos[current] } });
  current = null;
}
function stopVideos() { flush(); players.forEach(p => p.destroy()); players = []; }


$("screen").onclick = async e => {
  const b = e.target.closest("button"); if (!b) return;
  const { provider, email, go, step, mode } = b.dataset;
  if (mode) return signIn(mode);
  if ("retry" in b.dataset) return start();
  try {
    say("");
    if (provider) await A.signInWithPopup(auth, new A[provider + "AuthProvider"]());
    if (email) await A[email](auth, $("email").value, $("pass").value);
    if ("reset" in b.dataset) { await A.sendPasswordResetEmail(auth, $("email").value); say("Check your email for a reset link."); }
    if ("out" in b.dataset) { await A.signOut(auth); location.reload(); }
    if (go) go === "home" ? home() : lessons();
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
  if (key) save({ done: { [key]: e.target.checked } });
  if (link) save({ links: { [link]: e.target.value } });
};

async function start() {
  show(`<div class="glass"><h2>You're signed in</h2><p>Loading your progress. The server can take a minute to wake up.</p></div>`);
  try { S = { track: 0, start: "", done: {}, links: {}, videos: {}, ...await api("GET") }; }
  catch (e) {
    return show(`<div class="glass"><h2>We couldn't load your progress</h2><p>You're signed in, but the server didn't respond properly.</p>
      <p class="mute">${esc(e.message)}</p><button class="primary" data-retry>Try again</button><button data-out>Sign out</button></div>`);
  }
  S.onboarded ? home() : onboard();
}
A.onAuthStateChanged(auth, user => user ? start() : signIn());
