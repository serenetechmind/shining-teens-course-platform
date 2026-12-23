// Sponsored cards: labelled, kept apart from content, never based on chat messages.
let ctx, list = [];
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const hidden = () => { try { return JSON.parse(localStorage["ads-hidden:" + ctx.uid]); } catch { return []; } };
const call = async (path, body) => (await fetch(ctx.API_URL + "/api/ads" + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
  headers: { Authorization: "Bearer " + await ctx.auth.currentUser.getIdToken(), "Content-Type": "application/json" } })).json();

export async function initAds(context) {
  ctx = context;
  try { const found = await call(""); list = Array.isArray(found) ? found : []; } catch {}
}
export function showAd(slot) {
  const ad = ctx && list.find(a => !hidden().includes(a.id));
  if (!slot || !ad) return;
  slot.innerHTML = `<aside class="ad" aria-label="Sponsored"><div class="adhead"><b>${esc(ad.advertiser[0])}</b><span>${esc(ad.advertiser)}<small>Sponsored</small></span>
    <details><summary aria-label="Ad options">⋯</summary><button data-hide>Hide ad</button><button data-flag>Report ad</button></details></div>
    <a href="${esc(ad.url)}" target="_blank" rel="noopener sponsored"><span><strong>${esc(ad.title)}</strong><small>${esc(ad.text)}</small></span>${ad.image ? `<img src="${esc(ad.image)}" alt="">` : ""}</a></aside>`;
  slot.onclick = async e => {
    e.stopPropagation();
    const flag = e.target.closest("[data-flag]");
    if (!flag && !e.target.closest("[data-hide]")) return;
    if (flag) { const reason = prompt("What's wrong with this ad?")?.trim(); if (!(reason?.length >= 3)) return; call(`/${ad.id}/report`, { reason }).catch(() => {}); }
    try { localStorage["ads-hidden:" + ctx.uid] = JSON.stringify([...hidden(), ad.id]); } catch {}
    slot.innerHTML = "";
  };
}
