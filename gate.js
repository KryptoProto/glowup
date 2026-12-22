/* One sign-in for every site.
   Gate.token()                  -> the current sign-in, or null
   Gate.login(username, password)-> {token} or {error, triesLeft, retryAfter}
   Gate.signOut()                -> signs out of every site
   Gate.fetch("/page/a")         -> asks the server for something, with the sign-in attached */
(() => {
  const SERVER = "https://page-gate.page-gate.workers.dev";
  const HOME = "https://glowup.alyxyeen.com";
  let frame = null, count = 0;

  // Showing a page replaces the whole document, which removes the frame, so
  // check that it is still there each time.
  function ready() {
    if (!frame || !frame.el.isConnected) {
      const el = document.createElement("iframe");
      el.src = HOME + "/session.html";
      el.hidden = true;
      el.title = "Sign-in";
      const loaded = new Promise((resolve) => el.addEventListener("load", () => resolve(el)));
      document.documentElement.appendChild(el);
      frame = { el, loaded };
    }
    return frame.loaded;
  }

  function ask(op, token) {
    return new Promise((resolve) => {
      const id = "g" + ++count;
      const done = (value) => { clearTimeout(timer); removeEventListener("message", hear); resolve(value); };
      const hear = (e) => {
        if (e.origin === HOME && e.data && e.data.type === "gate" && e.data.id === id) done(e.data.token || null);
      };
      const timer = setTimeout(() => done(null), 10000);
      addEventListener("message", hear);
      ready().then((f) => f.contentWindow && f.contentWindow.postMessage({ type: "gate", id, op, token }, HOME));
    });
  }

  window.Gate = {
    token: () => ask("get"),
    signOut() {
      // Also hides the tab bar on Photos and Links.
      document.cookie = "tabs=; domain=alyxyeen.com; path=/; max-age=0; secure";
      return ask("clear");
    },
    async login(username, password) {
      const res = await fetch(SERVER + "/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({ error: "server" }));
      if (data.token) await ask("set", data.token);
      return data;
    },
    async fetch(path, token) {
      token = token || (await ask("get"));
      return fetch(SERVER + path, { headers: { Authorization: "Bearer " + token } });
    },
  };
})();
