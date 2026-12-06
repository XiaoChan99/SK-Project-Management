/* SK Project Monitor – demo auth (front-end only, no backend yet)
   Load this BEFORE admin-core.js on every page (and before Script/auth.js on the login/register pages). */
(function () {
  const SESSION = "sk_session", EXTRA = "sk_accounts";
  const HOME  = { admin: "../Admin/dashboard.html", treasurer: "../Treasurer/dashboard.html", secretary: "../Secretary/dashboard.html", resident: "../Residents/dashboard.html" };
  const LOGIN = { admin: "../Auth/login.html",      treasurer: "../Auth/login.html", secretary: "../Auth/login.html", resident: "../Auth/login.html" };

  /* ---- No declared accounts ----
     Who someone is, and which portal they get, comes ONLY from their document in Firestore (Users/<uid>.role).
     Nothing here declares a role for an email address, and nothing falls back to a default role. */
  const ACCOUNTS = {};

  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const key = (e) => String(e || "").trim().toLowerCase();
  const initials = (n) => String(n).split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const find = (email) => ACCOUNTS[key(email)] || read(EXTRA, {})[key(email)] || null;
  const put = (email, acc) => {
    const s = Object.assign({}, acc, { email: key(email), initials: initials(acc.name) });
    delete s.password;
    localStorage.setItem(SESSION, JSON.stringify(s));
    return s;
  };

  /* ---- The role used for every "who sees what" decision ----
     It is the role read from Firestore (Users/<uid>.role) for the signed-in account, and nothing else. Until that read finishes
     SKAuth.role() is null, so no portal-specific menu is shown. The role saved in the browser (sk_session) is never trusted. */
  const ROLES = ["admin", "treasurer", "secretary", "resident"];
  let verifiedRole = null;
  const roleOf = () => verifiedRole;
  const ROLE_LABEL = { admin: "SK Admin", treasurer: "SK Treasurer", secretary: "SK Secretary", resident: "Resident" };   // shown when an account has no position saved

  const SKAuth = {
    accounts: ACCOUNTS,
    homeFor: (role) => HOME[role] || LOGIN.resident,        // an unknown role goes back to sign-in, never to a default portal
    loginFor: (role) => LOGIN[role] || LOGIN.resident,
    current: () => read(SESSION, null),
    role: () => verifiedRole,
    signIn(email, password) {
      const acc = find(email);
      if (!acc || !password) return null;
      if (acc.password && acc.password !== password) return null;
      return put(email, acc);
    },
    register(d) {
      const k = key(d.email), all = read(EXTRA, {});
      if (find(k)) return { error: "An account with that email already exists." };
      all[k] = { role: "resident", title: "Resident", verified: false, name: d.name, phone: d.phone, birthdate: d.birthdate, sex: d.sex, purok: d.purok, password: d.password };
      localStorage.setItem(EXTRA, JSON.stringify(all));
      return { session: put(k, all[k]) };
    },
    update(patch) {
      const s = read(SESSION, null); if (!s) return;
      const n = Object.assign(s, patch); if (patch.name) n.initials = initials(patch.name);
      localStorage.setItem(SESSION, JSON.stringify(n));
    },
    signOut() { localStorage.removeItem(SESSION); },
    /* Called by admin-core.js. Returns false (and redirects) when this page isn't for the signed-in role. */
    guard(pageRole) {
      const s = SKAuth.current();
      if (!s) { location.replace(LOGIN[pageRole] || LOGIN.resident); return false; }
      const role = verifiedRole;
      if (!role) return false;                                   // role not confirmed from Firestore: show nothing
      if (role !== pageRole) { location.replace(HOME[role] || LOGIN.resident); return false; }
      return true;
    }
  };
  window.SKAuth = SKAuth;

  /* ---- Profile photo ----
     Stored per account (key sk_photo:<email>) so it survives sign-out. Any element marked data-user="initials"
     (the header avatar) shows the photo instead of the initials when one exists. */
  const PHOTO = "sk_photo:";
  const photoOf = () => { const c = SKAuth.current(); if (!c) return ""; try { return localStorage.getItem(PHOTO + c.email) || ""; } catch (e) { return ""; } };
  function paint(el) {
    const photo = photoOf();
    if (photo) {
      el.textContent = "";
      el.style.backgroundImage = 'url("' + photo + '")';
      el.style.backgroundSize = "cover";
      el.style.backgroundPosition = "center";
      el.classList.add("has-photo");
    } else {
      el.style.backgroundImage = el.style.backgroundSize = el.style.backgroundPosition = "";
      el.classList.remove("has-photo");
      const c = SKAuth.current(); if (c) el.textContent = c.initials || "";
    }
  }
  SKAuth.photo = photoOf;
  SKAuth.setPhoto = (dataUrl) => {
    const c = SKAuth.current(); if (!c) return false;
    try { dataUrl ? localStorage.setItem(PHOTO + c.email, dataUrl) : localStorage.removeItem(PHOTO + c.email); } catch (e) { return false; }
    document.querySelectorAll('[data-user="initials"]').forEach(paint);
    return true;
  };

  /* ---- Role-based visibility for the shared header/sidebar ----
     Any element marked data-role="admin" / "resident" (space-separated for several) is hidden at once by CSS
     and removed from the DOM as soon as the partial is inserted. This does not depend on admin-core.js. */
  const allowed = (el) => verifiedRole && el.dataset.role.split(/\s+/).indexOf(verifiedRole) >= 0;
  const style = document.createElement("style");
  const paintRoleStyle = () => { style.textContent = verifiedRole ? `[data-role]:not(body):not([data-role~="${verifiedRole}"]){display:none!important}` : `[data-role]:not(body){display:none!important}`; };
  paintRoleStyle();                                               // until the role is confirmed, every role-specific element stays hidden
  (document.head || document.documentElement).appendChild(style);
  const tidy = (root) => {
    const sess = SKAuth.current();
    const nodes = (root.matches && root.matches("[data-role]") ? [root] : []).concat(Array.from(root.querySelectorAll ? root.querySelectorAll("[data-role]") : []));
    nodes.forEach((n) => { if (n.tagName !== "BODY" && !allowed(n)) n.remove(); });
    if (sess) (root.querySelectorAll ? root.querySelectorAll("[data-user]") : []).forEach((n) => { n.textContent = sess[n.dataset.user] || (n.dataset.user === "title" ? ROLE_LABEL[roleOf(sess)] || "" : ""); if (n.dataset.user === "initials") paint(n); });
  };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && tidy(n)))).observe(document.documentElement, { childList: true, subtree: true });
  tidy(document.documentElement);                                  // in case the header/sidebar were already in the page when this script ran
  window.addEventListener("load", () => tidy(document.documentElement));
  SKAuth.tidyNow = () => tidy(document.documentElement);          // re-run the role filter on demand (the uploaded sidebar mentions this hook)
  /* ---- Firebase bridge ----
     Sign-in/registration now happen in Script/auth.js with Firebase; it writes the sk_session record read above.
     Here we make sure signing out also ends the Firebase session, and that a stale local session never outlives it. */
  const fb = () => Promise.all([import("./firebase-config.js"), import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js")]);
  SKAuth.signOutAll = () => { SKAuth.signOut(); return fb().then(([f, a]) => a.signOut(f.auth)).catch(() => {}); };
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-signout]"); if (!el) return;
    e.preventDefault();
    if (window.Swal) {
      const r = await Swal.fire({ icon: "question", title: "Sign out?", text: "You will need to sign in again to continue.", showCancelButton: true,
        confirmButtonText: "Yes, sign out", cancelButtonText: "No, stay", reverseButtons: true, confirmButtonColor: "#225808", cancelButtonColor: "#56664a", heightAuto: false });
      if (!r.isConfirmed) return;
    }
    const h = el.getAttribute("href"), dest = h && h !== "#" ? el.href : LOGIN.resident;
    SKAuth.signOutAll().then(() => { location.href = dest; });
  });
  /* ---- Role from Firestore (the only source) ----
     SKAuth.ready resolves with the account's role after reading Users/<uid>, or with null when it cannot be confirmed
     (no profile, no valid role, offline, or the rules not published). Pages wait for it before drawing their menus or deciding
     where the person belongs, so the portal always matches the role stored in Firestore. */
  SKAuth.syncProfile = (u) => {
    const s = SKAuth.current(); if (!s || !u) return "";
    if (u.status === "Disabled") return "disabled";
    const role = ROLES.indexOf(u.role) >= 0 ? u.role : "";        // a missing or unknown role is NOT turned into a default
    if (!role) return "";
    const patch = {};
    if (s.role !== role) patch.role = role;
    if (u.title && s.title !== u.title) patch.title = u.title;
    if (u.name && s.name !== u.name) patch.name = u.name;
    if ((u.verified === true) !== (s.verified === true)) patch.verified = u.verified === true;
    if (Object.keys(patch).length) SKAuth.update(patch);
    return role;
  };
  SKAuth.ready = new Promise((resolve) => {
    if (!SKAuth.current()) return resolve(null);
    let done = false, timer;
    const finish = (r, why) => { if (done) return; done = true; clearTimeout(timer); if (!r && why) console.warn("[SKAuth] role not confirmed: " + why); resolve(r); };
    timer = setTimeout(() => finish(null, "Firestore did not answer in time"), 10000);
    fb().then(([f, a]) => a.onAuthStateChanged(f.auth, async (user) => {
      if (!user) { SKAuth.signOut(); finish(null, "not signed in to Firebase"); location.replace(LOGIN.resident); return; }
      if (done) return;
      try {
        const fs = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
        const snap = await fs.getDoc(fs.doc(fs.getFirestore(f.auth.app), "Users", user.uid));
        if (!snap.exists()) return finish(null, "no Users/" + user.uid + " document");
        const role = SKAuth.syncProfile(snap.data());
        if (role === "disabled") { SKAuth.signOutAll().then(() => location.replace(LOGIN.resident)); return finish(null, "account disabled"); }
        if (!role) return finish(null, "the Users document has no valid role");
        verifiedRole = role; paintRoleStyle(); tidy(document.documentElement);
        finish(role);
      } catch (e) { finish(null, (e && e.code) || (e && e.message) || "read failed"); }
    })).catch((e) => finish(null, "Firebase could not be loaded"));
  });
})();

/* ===== Voting data layer (shared by the resident Voting Station and the admin Voting page) ===== */
/* SK Project Monitor – Voting data layer (demo: localStorage, no backend yet)
   Shared by the resident Voting Station and the admin Voting Management page.
   Load AFTER session.js and BEFORE resident.js / voting-admin.js.

   Data model
     sk_polls   : [{ id, title, desc, status: "open" | "closed", closes: "YYYY-MM-DD", options: [{ id, label, desc }] }]
     sk_ballots : { [pollId]: { [voterEmail]: optionId } }     -> one vote per resident per poll

   When the backend exists, replace the bodies of the functions below with API calls
   (GET /polls, POST /polls/:id/vote, ...) and nothing else needs to change. */
(function () {
  "use strict";
  const POLLS = "sk_polls", BALLOTS = "sk_ballots";
  const pad = (n) => String(n).padStart(2, "0");
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } };
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  /* ---------- First-run sample data ---------- */
  function seed() {
    const polls = [
      { id: "poll-2027", title: "2027 Priority Programs", desc: "Which programs should the SK fund first next year? Pick the one that would help you and your fellow youth the most.", status: "open", closes: day(14),
        options: [
          { id: "o1", label: "SK Educational Assistance", desc: "Tuition, books and school projects" },
          { id: "o2", label: "Skills Training Voucher", desc: "Free short courses in partner training centers" },
          { id: "o3", label: "Youth Livelihood Starter Kit", desc: "Starter equipment and business orientation" },
          { id: "o4", label: "Sports Development Clinic", desc: "Weekend coaching and league support" },
          { id: "o5", label: "Mental Health and Wellness Program", desc: "Counseling days, forums and peer support" },
          { id: "o6", label: "Environmental Clean-Up Drive", desc: "Tree planting and waste segregation campaigns" }
        ] },
      { id: "poll-youth-month", title: "Youth Month 2026 Main Activity", desc: "The community chose the headline activity for Youth Month 2026.", status: "closed", closes: day(-60),
        options: [
          { id: "o1", label: "Fun Run" }, { id: "o2", label: "Talent Night" }, { id: "o3", label: "Inter-Purok Basketball League" }
        ] }
    ];
    // Sample past ballots from other (made-up) residents so the results are not empty.
    const spread = { "poll-2027": [34, 21, 15, 18, 27, 12], "poll-youth-month": [58, 41, 66] };
    const ballots = {};
    polls.forEach((p) => {
      ballots[p.id] = {};
      let n = 0;
      p.options.forEach((o, i) => { for (let k = 0; k < spread[p.id][i]; k++) ballots[p.id]["sample" + ++n + "@example.ph"] = o.id; });
    });
    write(POLLS, polls); write(BALLOTS, ballots);
  }
  const polls = () => { let p = read(POLLS, null); if (!p) { seed(); p = read(POLLS, []); } return p; };
  const ballots = () => read(BALLOTS, {});
  const isOpen = (p) => p.status === "open" && p.closes >= day(0);

  const SKVotes = {
    today: () => day(0),
    list: () => polls(),
    get: (id) => polls().find((p) => p.id === id) || null,
    isOpen,

    /* The option this resident picked in a poll, or null. */
    myVote: (pollId, email) => (ballots()[pollId] || {})[String(email).toLowerCase()] || null,

    /* { counts: {optionId: n}, total } */
    tally(pollId) {
      const p = SKVotes.get(pollId), b = ballots()[pollId] || {}, counts = {};
      if (p) p.options.forEach((o) => (counts[o.id] = 0));
      Object.values(b).forEach((oid) => { if (oid in counts) counts[oid]++; });
      return { counts, total: Object.values(counts).reduce((a, c) => a + c, 0) };
    },

    /* One vote per resident per poll. A resident may change their pick while the poll is open. */
    vote(pollId, email, optionId) {
      const p = SKVotes.get(pollId);
      if (!p) return { ok: false, error: "That poll no longer exists." };
      if (!isOpen(p)) return { ok: false, error: "Voting for this poll is closed." };
      if (!p.options.some((o) => o.id === optionId)) return { ok: false, error: "Please choose one of the options." };
      const b = ballots(); b[pollId] = b[pollId] || {};
      const k = String(email).toLowerCase(), changed = !!b[pollId][k];
      b[pollId][k] = optionId; write(BALLOTS, b);
      return { ok: true, changed };
    },

    /* ---- Admin ---- */
    create({ title, desc, closes, options }) {
      const labels = options.map((s) => String(s).trim()).filter(Boolean);
      if (!title || !String(title).trim()) return { ok: false, error: "Please enter a poll title." };
      if (labels.length < 2) return { ok: false, error: "Add at least two options (one per line)." };
      if (!closes || closes < day(0)) return { ok: false, error: "Pick a closing date that is today or later." };
      const all = polls();
      const poll = { id: uid("poll-"), title: String(title).trim(), desc: String(desc || "").trim(), status: "open", closes,
        options: labels.map((label, i) => ({ id: "o" + (i + 1), label })) };
      all.unshift(poll); write(POLLS, all);
      if (window.SKNotify) SKNotify.broadcast("resident", { key: "poll-new-" + poll.id, icon: "vote", type: "vote", href: "voting-station.html", text: `New poll: “${poll.title}”. Voting closes ${closes}.` });
      return { ok: true, poll };
    },
    setStatus(id, status) { const all = polls(), p = all.find((x) => x.id === id); if (!p) return; p.status = status; write(POLLS, all); if (status === "closed" && window.SKNotify) { const q = SKVotes.get(id); if (q) SKNotify.broadcast("resident", { icon: "vote", type: "vote", href: "voting-station.html#results", text: `Voting closed: “${q.title}”. See the results.` }); } },
    extend(id, closes) { const all = polls(), p = all.find((x) => x.id === id); if (!p) return; p.closes = closes; p.status = "open"; write(POLLS, all); if (window.SKNotify) SKNotify.broadcast("resident", { icon: "vote", type: "vote", href: "voting-station.html", text: `Voting reopened: “${p.title}”. You can vote until ${closes}.` }); },
    resetVotes(id) { const b = ballots(); b[id] = {}; write(BALLOTS, b); },
    remove(id) { write(POLLS, polls().filter((p) => p.id !== id)); const b = ballots(); delete b[id]; write(BALLOTS, b); },
    /* Number of real accounts' votes is not separable in this demo, so turnout = total ballots cast. */
    totalVotes: () => polls().reduce((s, p) => s + SKVotes.tally(p.id).total, 0)
  };
  window.SKVotes = SKVotes;
})();