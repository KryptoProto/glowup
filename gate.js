/* One sign-in for every site.
   Gate.token()                  -> the current sign-in, or null
   Gate.login(username, password)-> {token} or {error, triesLeft, retryAfter}
   Gate.save(token)              -> remembers a sign-in that was made elsewhere on the page
   Gate.signOut()                -> signs out of every site
   Gate.fetch("/page/a")         -> asks the server for something, with the sign-in attached

   How the sites share it: browsers such as Safari keep each site's storage apart,
   even inside a hidden frame, so every site keeps its own copy. A small note
   (cookie) that all the sites can read says which sign-in is current and which site
   it was made on. It never holds the sign-in itself. A site without a copy goes to
   that site once, gets it, and comes straight back. Signing out removes the note,
   which makes every copy useless to these pages.

   Load this in <head>, before the page's own scripts. */
(() => {
  const SERVER = "https://page-gate.page-gate.workers.dev";
  // Only these sites may get the sign-in. The address is a page that loads this file.
  const SITES = {
    glowup: "/", trans: "/", dashboard: "/", vibe: "/", workout: "/", ytdl: "/", photos: "/edit.html",
  };
  const origin = (site) => "https://" + site + ".alyxyeen.com";
  const here = Object.keys(SITES).find((s) => origin(s) === location.origin);
  const COPY = "gate-login", TRIP = "gate-trip", WEEK = 604800;

  const get = (box, key) => { try { return JSON.parse(box().getItem(key)); } catch { return null; } };
  const put = (box, key, value) => { try { value ? box().setItem(key, JSON.stringify(value)) : box().removeItem(key); return true; } catch { return false; } };
  const local = () => localStorage, tab = () => sessionStorage;

  const setNote = (value, age) => { document.cookie = `gate=${value}; domain=alyxyeen.com; path=/; max-age=${age}; secure; samesite=lax`; };
  function note() {
    const m = document.cookie.match(/(?:^|; )gate=([a-z0-9]+)\.([a-z0-9]+)/);
    return m && SITES[m[2]] ? { id: m[1], site: m[2] } : null;
  }
  const random = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

  function copy() {
    const now = note(), mine = get(local, COPY);
    if (now && mine && mine.id === now.id) return mine.token;
    if (mine) put(local, COPY, null);
    return null;
  }

  let leaving = false, tried = false;
  function go(url) { leaving = true; location.replace(url); }

  // Another site is asking for the sign-in: hand it over, but only to a site on the list.
  const asked = location.hash.match(/^#gate-ask=([a-f0-9]+)&back=(.+)$/);
  if (asked && here && top === window) {
    let back = null;
    try { back = new URL(decodeURIComponent(asked[2])); } catch {}
    if (back && Object.keys(SITES).some((s) => origin(s) === back.origin)) {
      back.hash = "gate-answer=" + asked[1] + "&" + encodeURIComponent(copy() || "");
      go(back.href);
    } else history.replaceState(null, "", location.pathname + location.search);
  }

  // Back from another site with the answer. The number must be the one this tab sent.
  const answer = location.hash.match(/^#gate-answer=([a-f0-9]+)&(.*)$/);
  if (answer) {
    const trip = get(tab, TRIP), now = note();
    put(tab, TRIP, null);
    tried = true;
    const mine = trip && trip.state === answer[1];
    history.replaceState(null, "", location.pathname + location.search + (mine ? trip.hash : ""));
    if (mine && now && now.id === trip.id) {
      const token = decodeURIComponent(answer[2]);
      if (token) put(local, COPY, { id: now.id, token });
      else setNote("", 0);
    }
  }

  // Earlier versions kept the sign-in under this name.
  try { localStorage.removeItem("gate-token"); } catch {}

  const never = new Promise(() => {});
  window.Gate = {
    token() {
      if (leaving) return never;
      const mine = copy(), now = note();
      if (mine || !now) return Promise.resolve(mine);
      if (tried || !here || now.site === here || top !== window) return Promise.resolve(null);
      const state = random();
      if (!put(tab, TRIP, { state, id: now.id, hash: location.hash })) return Promise.resolve(null);
      go(origin(now.site) + SITES[now.site] + "#gate-ask=" + state + "&back=" + encodeURIComponent(location.origin + location.pathname + location.search));
      return never;
    },
    save(token) {
      const id = random();
      if (here && put(local, COPY, { id, token })) setNote(id + "." + here, WEEK);
    },
    async signOut() {
      put(local, COPY, null);
      setNote("", 0);
      // Also hides the tab bar on Photos and Links.
      document.cookie = "tabs=; domain=alyxyeen.com; path=/; max-age=0; secure";
    },
    async login(username, password) {
      const res = await fetch(SERVER + "/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({ error: "server" }));
      if (data.token) Gate.save(data.token);
      return data;
    },
    async fetch(path, token) {
      token = token || (await Gate.token());
      return fetch(SERVER + path, { headers: { Authorization: "Bearer " + token } });
    },
  };
})();
