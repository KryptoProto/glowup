/* One sign-in for every site.
   Gate.token()                  -> the current sign-in, or null
   Gate.login(username, password)-> {token} or {error, triesLeft, retryAfter}
   Gate.save(token, device)      -> remembers a sign-in that was made elsewhere on the page
   Gate.device()                 -> this browser's device id, to send along with a username and password
   Gate.signOut()                -> signs out of every site
   Gate.signOut(refused)         -> the same, after the server refused that sign-in. Does nothing if a newer one took its place
   Gate.fetch("/page/a")         -> asks the server for something, with the sign-in attached

   How the sites share it: browsers such as Safari keep each site's storage apart,
   even inside a hidden frame, so every site keeps its own copy. A small note
   (cookie) that all the sites can read says which sign-in is current and which site
   it was made on. It never holds the sign-in itself. A site without a copy goes to
   that site once, gets it, and comes straight back. Signing out removes the note and
   tells the server, which makes every copy useless.

   Which sites may get the sign-in is not written here. The list is kept behind the
   sign-in, so the site handing it over asks the server for the list each time.

   Load this in <head>, before the page's own scripts. */
(() => {
  const SERVER = "https://page-gate.page-gate.workers.dev";
  // The page that loads this file, where that isn't the front page.
  const PAGE = { photos: "/edit.html" };
  // Every page that loads this file. The sign-in is only sent back to one of these, because
  // they take it out of the address bar at once. Add a page here when it starts loading this file.
  const FRONT = ["/", "/index.html"];
  const PAGES = { photos: ["/edit", "/edit.html", "/edit-events", "/edit-events.html"], cons: ["/prep", "/prep.html"] };
  const origin = (site) => "https://" + site + ".alyxyeen.com";
  const siteOf = (from) => (/^https:\/\/([a-z0-9]+)\.alyxyeen\.com$/.exec(from) || [])[1];
  const here = siteOf(location.origin);
  const COPY = "gate-login", DEVICE = "gate-device", TRIP = "gate-trip", WEEK = 604800;

  const get = (box, key) => { try { return JSON.parse(box().getItem(key)); } catch { return null; } };
  const put = (box, key, value) => { try { value ? box().setItem(key, JSON.stringify(value)) : box().removeItem(key); return true; } catch { return false; } };
  const local = () => localStorage, tab = () => sessionStorage;

  const setNote = (value, age) => { document.cookie = `gate=${value}; domain=alyxyeen.com; path=/; max-age=${age}; secure; samesite=lax`; };
  function note() {
    const m = document.cookie.match(/(?:^|; )gate=([a-z0-9]+)\.([a-z0-9]+)/);
    return m ? { id: m[1], site: m[2] } : null;
  }
  // Shows the server that this browser has signed in before, so other people's wrong tries can't lock it out.
  // It opens nothing, so all the sites share it, and it stays after signing out.
  // Safari drops cookies made by a page after a week, so each site keeps a copy and renews the cookie when it loads.
  const device = () => (document.cookie.match(/(?:^|; )gate-device=([\w.-]+)/) || [])[1] || get(local, DEVICE) || undefined;
  function keepDevice(value) {
    if (!/^[\w.-]+$/.test(value || "")) return;
    document.cookie = `gate-device=${value}; domain=alyxyeen.com; path=/; max-age=31536000; secure; samesite=lax`;
    put(local, DEVICE, value);
  }
  keepDevice(device());
  const random = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

  function copy() {
    const now = note(), mine = get(local, COPY);
    if (now && mine && mine.id === now.id) return mine.token;
    if (mine) put(local, COPY, null);
    return null;
  }

  let leaving = false, tried = false;
  function go(url) { leaving = true; location.replace(url); }

  // The list of sites that may get the sign-in: an array, "expired" if the server no
  // longer takes this sign-in, or null if it couldn't be read.
  async function allowed(token) {
    try {
      const res = await fetch(SERVER + "/page/a", { headers: { Authorization: "Bearer " + token } });
      if (res.status === 401) return "expired";
      const list = res.ok && (await res.text()).match(/<script type="application\/json" id="gate-sites">(\[[^<]*\])<\/script>/);
      return list ? JSON.parse(list[1]) : null;
    } catch { return null; }
  }

  // Another site is asking for the sign-in: hand it over, but only to a site on the list.
  // "?" means "couldn't check just now". It and an empty answer hold nothing private.
  async function handOver(state, address) {
    let back = null;
    try { back = new URL(decodeURIComponent(address)); } catch {}
    const site = back && siteOf(back.origin);
    if (site && (PAGES[site] || FRONT).includes(back.pathname)) {
      const token = copy(), list = token ? await allowed(token) : "expired";
      const reply = list === "expired" ? "" : !list ? "?" : list.includes(site) ? token : null;
      if (reply !== null) {
        back.hash = "gate-answer=" + state + "&" + encodeURIComponent(reply);
        return go(back.href);
      }
    }
    history.replaceState(null, "", location.pathname + location.search);
  }
  const asked = location.hash.match(/^#gate-ask=([a-f0-9]+)&back=(.+)$/);
  const handing = asked && here && top === window ? handOver(asked[1], asked[2]) : null;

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
      // After "?" the note stays, so the next visit tries again.
      if (token && token !== "?") put(local, COPY, { id: now.id, token });
      else if (!token) setNote("", 0);
    }
  }

  // Earlier versions kept the sign-in under this name.
  try { localStorage.removeItem("gate-token"); } catch {}

  const never = new Promise(() => {});
  window.Gate = {
    async token() {
      if (handing) await handing;
      if (leaving) return never;
      const mine = copy(), now = note();
      if (mine || !now) return mine;
      if (tried || !here || now.site === here || top !== window) return null;
      const state = random();
      if (!put(tab, TRIP, { state, id: now.id, hash: location.hash })) return null;
      go(origin(now.site) + (PAGE[now.site] || "/") + "#gate-ask=" + state + "&back=" + encodeURIComponent(location.origin + location.pathname + location.search));
      return never;
    },
    device,
    save(token, known) {
      keepDevice(known);
      const id = random();
      if (here && put(local, COPY, { id, token })) setNote(id + "." + here, WEEK);
    },
    async signOut(refused) {
      if (refused) {
        const mine = get(local, COPY), now = note();
        if (now && !(mine && mine.id === now.id && mine.token === refused)) return;
      }
      const token = copy();
      put(local, COPY, null);
      setNote("", 0);
      // Also hides the tab bar on Photos and Links.
      document.cookie = "tabs=; domain=alyxyeen.com; path=/; max-age=0; secure";
      // Ends the sign-in on the server too. If it can't be reached, this browser is still signed out.
      if (token) await fetch(SERVER + "/logout", { method: "POST", headers: { Authorization: "Bearer " + token }, keepalive: true, signal: AbortSignal.timeout(5000) }).catch(() => {});
    },
    async login(username, password) {
      const res = await fetch(SERVER + "/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, device: device() }),
      });
      const data = await res.json().catch(() => ({ error: "server" }));
      if (data.token) Gate.save(data.token, data.device);
      return data;
    },
    async fetch(path, token) {
      token = token || (await Gate.token());
      return fetch(SERVER + path, { headers: { Authorization: "Bearer " + token } });
    },
  };
})();
