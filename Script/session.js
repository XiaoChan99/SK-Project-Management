/* SK Project Monitor – session & role bridge (Firebase-only, no demo auth)
   Load this BEFORE admin-core.js on every page, and BEFORE Script/auth.js on the login/register pages. */
(function () {
  "use strict";

  const SESSION = "sk_session";
  const PHOTO   = "sk_photo:";
  const HOME    = {
    admin:     "../Admin/dashboard.html",
    treasurer: "../Treasurer/dashboard.html",
    secretary: "../Secretary/dashboard.html",
    resident:  "../Residents/dashboard.html"
  };
  const LOGIN = {
    admin:     "../Auth/login.html",
    treasurer: "../Auth/login.html",
    secretary: "../Auth/login.html",
    resident:  "../Auth/login.html"
  };
  const ROLES = ["admin", "treasurer", "secretary", "resident"];
  const ROLE_LABEL = { admin: "SK Admin", treasurer: "SK Treasurer", secretary: "SK Secretary", resident: "Resident" };

  const read  = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const key   = (e) => String(e || "").trim().toLowerCase();
  const initials = (n) => String(n).split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();

  const normalizeRole = (r) => {
    const v = String(r || "").trim().toLowerCase();
    return ROLES.indexOf(v) >= 0 ? v : "resident";
  };

  const roleOf = (s) => (s ? normalizeRole(s.role) : null);

  const SKAuth = {
    homeFor:  (role) => HOME[normalizeRole(role)]  || HOME.resident,
    loginFor: (role) => LOGIN[normalizeRole(role)] || LOGIN.resident,

    current: () => read(SESSION, null),
    role:    () => roleOf(read(SESSION, null)),

    setSession(profile) {
      if (!profile) { localStorage.removeItem(SESSION); return null; }
      const role = normalizeRole(profile.role);
      const name = profile.name || profile.displayName || (profile.email ? profile.email.split("@")[0] : "");
      const s = {
        role,
        name,
        initials: initials(name),
        email:    key(profile.email),
        title:    profile.title || ROLE_LABEL[role],
        verified: profile.verified === true,
        phone:    profile.phone || "",
        birthdate:profile.birthdate || "",
        sex:      profile.sex || "",
        purok:    profile.purok || "",
        uid:      profile.uid || null
      };
      localStorage.setItem(SESSION, JSON.stringify(s));
      return s;
    },

    update(patch) {
      const s = read(SESSION, null); if (!s || !patch) return;
      const n = Object.assign({}, s, patch);
      if (patch.name) n.initials = initials(patch.name);
      if (patch.role) n.role = normalizeRole(patch.role);
      localStorage.setItem(SESSION, JSON.stringify(n));
    },

    signOut() { localStorage.removeItem(SESSION); },

    guard(pageRole) {
      const s = SKAuth.current();
      const target = normalizeRole(pageRole);
      if (!s) { location.replace(LOGIN[target] || LOGIN.resident); return false; }
      if (roleOf(s) !== target) { location.replace(HOME[roleOf(s)] || HOME.resident); return false; }
      return true;
    },

    syncProfile(u) {
      const s = SKAuth.current(); if (!s || !u) return "";
      if (String(u.status || "").toLowerCase() === "disabled") return "disabled";
      const role = normalizeRole(u.role);
      const patch = {};
      if (roleOf(s) !== role) patch.role = role;
      if (u.title && s.title !== u.title) patch.title = u.title;
      if (u.name  && s.name  !== u.name)  patch.name  = u.name;
      if ((u.verified === true) !== (s.verified === true)) patch.verified = u.verified === true;
      if (Object.keys(patch).length) {
        SKAuth.update(patch);
        try { window.dispatchEvent(new Event("sk-role-changed")); } catch (e) {}
      }
      return role;
    }
  };
  window.SKAuth = SKAuth;

  /* ---- Profile photo ---- */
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

  /* ==========================================================================
     ROLE-BASED VISIBILITY
     ========================================================================== */
  let viewer  = SKAuth.role();
  let styleEl = null;

  function writeRoleCss() {
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "sk-role-visibility";
      (document.head || document.documentElement).appendChild(styleEl);
    }
    if (viewer) {
      styleEl.textContent =
        `[data-role]:not(body){display:none!important}` +
        `[data-role~="${viewer}"]:not(body){display:revert!important}`;
    } else {
      styleEl.textContent = `[data-role]:not(body){display:none!important}`;
    }
  }
  writeRoleCss();

  const allowed = (el) => !!viewer && el.dataset.role.split(/\s+/).indexOf(viewer) >= 0;

  const tidy = (root) => {
    if (!root || root.nodeType !== 1) return;
    const sess = SKAuth.current();
    const nodes = (root.matches && root.matches("[data-role]") ? [root] : [])
      .concat(Array.from(root.querySelectorAll ? root.querySelectorAll("[data-role]") : []));
    nodes.forEach((n) => {
      if (n.tagName === "BODY") return;
      if (!allowed(n)) n.remove();
    });
    if (sess) {
      (root.querySelectorAll ? root.querySelectorAll("[data-user]") : []).forEach((n) => {
        const k = n.dataset.user;
        if (k === "initials") { paint(n); return; }
        if (k === "title") { n.textContent = sess.title || ROLE_LABEL[roleOf(sess)] || ""; return; }
        n.textContent = sess[k] || "";
      });
    }
  };

  function refreshViewer() {
    const next = SKAuth.role();
    if (next === viewer) { tidy(document.body); return; }
    viewer = next;
    writeRoleCss();
    tidy(document.body);
  }

  tidy(document.body);

  new MutationObserver((ms) =>
    ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && tidy(n)))
  ).observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("sk-role-changed", refreshViewer);
  SKAuth.tidyNow = () => { writeRoleCss(); tidy(document.body); };

  const wrap = (name) => {
    const orig = SKAuth[name];
    SKAuth[name] = function (...args) {
      const r = orig.apply(this, args);
      try { window.dispatchEvent(new Event("sk-role-changed")); } catch (e) {}
      return r;
    };
  };
  ["update", "signOut", "setSession"].forEach(wrap);

  /* ==========================================================================
     FIREBASE BRIDGE
     ========================================================================== */
  const fb = () => Promise.all([
    import("./firebase-config.js"),
    import("https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js")
  ]);

  SKAuth.signOutAll = () =>
    fb().then(([f, a]) => a.signOut(f.auth)).catch(() => {}).finally(() => SKAuth.signOut());

  document.addEventListener("click", async (e) => {
    const el = e.target.closest("[data-signout]"); if (!el) return;
    e.preventDefault();
    if (window.Swal) {
      const r = await Swal.fire({
        icon: "question", title: "Sign out?", text: "You will need to sign in again to continue.",
        showCancelButton: true, confirmButtonText: "Yes, sign out", cancelButtonText: "No, stay",
        reverseButtons: true, confirmButtonColor: "#225808", cancelButtonColor: "#56664a", heightAuto: false
      });
      if (!r.isConfirmed) return;
    }
    const h = el.getAttribute("href");
    const dest = h && h !== "#" ? el.href : LOGIN.resident;
    SKAuth.signOutAll().then(() => { location.href = dest; });
  });

  if (SKAuth.current()) {
    fb().then(([f, a]) => a.onAuthStateChanged(f.auth, async (user) => {
      if (!user) { SKAuth.signOut(); location.replace(LOGIN.resident); return; }
      try {
        const fs = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js");
        const snap = await fs.getDoc(fs.doc(fs.getFirestore(f.auth.app), "Users", user.uid));
        if (!snap.exists()) {
          SKAuth.signOutAll().then(() => location.replace(LOGIN.resident));
          return;
        }
        const role = SKAuth.syncProfile(snap.data());
        if (role === "disabled") {
          SKAuth.signOutAll().then(() => location.replace(LOGIN.resident));
          return;
        }
        const pageRole = document.body && document.body.dataset.role;
        if (pageRole && role && pageRole !== role) {
          location.replace(HOME[role] || HOME.resident);
        } else {
          tidy(document.body);
        }
      } catch (e) { /* offline or rules not published: keep local session */ }
    })).catch(() => {});
  }
})();

/* ==========================================================================
   VOTING DATA LAYER (demo, localStorage)
   ========================================================================== */
(function () {
  "use strict";
  const POLLS = "sk_polls", BALLOTS = "sk_ballots";
  const pad = (n) => String(n).padStart(2, "0");
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const read  = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

  function seed() {
    const polls = [
      { id: "poll-2027", title: "2027 Priority Programs", desc: "Which programs should the SK fund first next year?", status: "open", closes: day(14),
        options: [
          { id: "o1", label: "SK Educational Assistance" }, { id: "o2", label: "Skills Training Voucher" },
          { id: "o3", label: "Youth Livelihood Starter Kit" }, { id: "o4", label: "Sports Development Clinic" },
          { id: "o5", label: "Mental Health and Wellness Program" }, { id: "o6", label: "Environmental Clean-Up Drive" }
        ] },
      { id: "poll-youth-month", title: "Youth Month 2026 Main Activity", desc: "The community chose the headline activity for Youth Month 2026.", status: "closed", closes: day(-60),
        options: [ { id: "o1", label: "Fun Run" }, { id: "o2", label: "Talent Night" }, { id: "o3", label: "Inter-Purok Basketball League" } ] }
    ];
    const spread = { "poll-2027": [34, 21, 15, 18, 27, 12], "poll-youth-month": [58, 41, 66] };
    const ballots = {};
    polls.forEach((p) => {
      ballots[p.id] = {};
      let n = 0;
      p.options.forEach((o, i) => { for (let k = 0; k < spread[p.id][i]; k++) ballots[p.id]["sample" + ++n + "@example.ph"] = o.id; });
    });
    write(POLLS, polls); write(BALLOTS, ballots);
  }
  const polls    = () => { let p = read(POLLS, null); if (!p) { seed(); p = read(POLLS, []); } return p; };
  const ballots  = () => read(BALLOTS, {});
  const isOpen   = (p) => p.status === "open" && p.closes >= day(0);

  const SKVotes = {
    today: () => day(0),
    list:  () => polls(),
    get:   (id) => polls().find((p) => p.id === id) || null,
    isOpen,
    myVote: (pollId, email) => (ballots()[pollId] || {})[String(email).toLowerCase()] || null,
    tally(pollId) {
      const p = SKVotes.get(pollId), b = ballots()[pollId] || {}, counts = {};
      if (p) p.options.forEach((o) => (counts[o.id] = 0));
      Object.values(b).forEach((oid) => { if (oid in counts) counts[oid]++; });
      return { counts, total: Object.values(counts).reduce((a, c) => a + c, 0) };
    },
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
    create({ title, desc, closes, options }) {
      const labels = options.map((s) => String(s).trim()).filter(Boolean);
      if (!title || !String(title).trim()) return { ok: false, error: "Please enter a poll title." };
      if (labels.length < 2) return { ok: false, error: "Add at least two options (one per line)." };
      if (!closes || closes < day(0)) return { ok: false, error: "Pick a closing date that is today or later." };
      const all = polls();
      const poll = { id: uid("poll-"), title: String(title).trim(), desc: String(desc || "").trim(), status: "open", closes,
        options: labels.map((label, i) => ({ id: "o" + (i + 1), label })) };
      all.unshift(poll); write(POLLS, all);
      return { ok: true, poll };
    },
    setStatus(id, status) { const all = polls(), p = all.find((x) => x.id === id); if (!p) return; p.status = status; write(POLLS, all); },
    extend(id, closes) { const all = polls(), p = all.find((x) => x.id === id); if (!p) return; p.closes = closes; p.status = "open"; write(POLLS, all); },
    resetVotes(id) { const b = ballots(); b[id] = {}; write(BALLOTS, b); },
    remove(id) { write(POLLS, polls().filter((p) => p.id !== id)); const b = ballots(); delete b[id]; write(BALLOTS, b); },
    totalVotes: () => polls().reduce((s, p) => s + SKVotes.tally(p.id).total, 0)
  };
  window.SKVotes = SKVotes;
})();