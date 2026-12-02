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
  if (!read(POLLS, null)) seed();

  const polls = () => read(POLLS, []);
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