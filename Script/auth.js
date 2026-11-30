/* SK Project Monitor – Authentication & Account scripts
   FRONT-END ONLY: replace sendRequest() with real API calls when the backend is ready. */
const AUTH_CONFIG = {
    demo: true,                        // set to false once a backend exists
    loginUrl: "login.html",
    resetUrl: "reset-password.html",
    homeAfterLogin: "../Admin/dashboard.html",      // fallback only; the real destination depends on the account's role
    homeAfterRegister: "../Residents/account-verification.html"
};

// ---- Backend hook (replace with fetch() to your API) ----
async function sendRequest(action, data) {
    await new Promise((r) => setTimeout(r, 700));   // simulated latency
    // Demo mode: accounts come from Script/session.js (declared emails + registered residents).
    if (AUTH_CONFIG.demo && window.SKAuth) {
        if (action === "login") {
            const s = SKAuth.signIn(data.email, data.password);
            return s ? { ok: true, role: s.role } : { ok: false, message: "That email and password don't match an account." };
        }
        if (action === "register") {
            const r = SKAuth.register({ name: `${data.firstName} ${data.lastName}`.trim(), email: data.email, password: data.password, phone: data.phone, birthdate: data.birthdate, sex: data.sex, purok: data.purok });
            return r.error ? { ok: false, message: r.error } : { ok: true };
        }
    }
    return { ok: true };                            // e.g. return await (await fetch(`/api/${action}`, {...})).json();
}

document.addEventListener("DOMContentLoaded", () => {
    const $ = (s, r = document) => r.querySelector(s);
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];
    const icons = () => window.lucide && lucide.createIcons();

    // ---- Show / hide password ----
    $$(".toggle-pass").forEach((btn) => {
        const input = document.getElementById(btn.dataset.target);
        btn.addEventListener("click", () => {
            const show = input.type === "password";
            input.type = show ? "text" : "password";
            btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
            btn.innerHTML = `<i data-lucide="${show ? "eye-off" : "eye"}"></i>`;
            icons();
        });
    });

    // ---- Password strength meter ----
    const rules = [
        ["8+ characters", (v) => v.length >= 8],
        ["Uppercase letter", (v) => /[A-Z]/.test(v)],
        ["Lowercase letter", (v) => /[a-z]/.test(v)],
        ["Number", (v) => /\d/.test(v)],
        ["Symbol", (v) => /[^A-Za-z0-9]/.test(v)]
    ];
    const labels = ["Too weak", "Weak", "Fair", "Good", "Strong", "Very strong"];
    const colors = ["#b3261e", "#b3261e", "#d98f1f", "#99BD49", "#518123", "#225808"];

    $$("[data-strength-for]").forEach((box) => {
        const input = document.getElementById(box.dataset.strengthFor);
        box.classList.add("strength");
        box.innerHTML = `<div class="strength-bar"><span></span></div><div class="strength-label"></div><ul class="rules">${rules.map((r) => `<li>${r[0]}</li>`).join("")}</ul>`;
        const update = () => {
            const v = input.value;
            const passed = rules.map((r) => r[1](v));
            const score = passed.filter(Boolean).length;
            $$("li", box).forEach((li, i) => li.classList.toggle("ok", passed[i]));
            const bar = $(".strength-bar span", box);
            bar.style.width = (v ? score * 20 : 0) + "%";
            bar.style.background = colors[score];
            $(".strength-label", box).textContent = v ? labels[score] : "Use at least 8 characters with a mix of types";
            input.setCustomValidity(score >= 4 ? "" : "Password is too weak. Meet at least 4 of the 5 requirements.");
        };
        input.addEventListener("input", update);
        update();
    });

    // ---- Confirm-password match ----
    $$("input[data-match]").forEach((confirm) => {
        const source = document.getElementById(confirm.dataset.match);
        const check = () => confirm.setCustomValidity(confirm.value === source.value ? "" : "Passwords do not match.");
        confirm.addEventListener("input", check);
        source.addEventListener("input", check);
    });

    // ---- Reset page: token check ----
    const resetForm = $('[data-auth-form="reset"]');
    if (resetForm) {
        const token = new URLSearchParams(location.search).get("token");
        if (!token && !AUTH_CONFIG.demo) {
            resetForm.hidden = true;
            $("[data-invalid]").hidden = false;
            $(".auth-heading").hidden = true;
        }
    }

    // ---- Alerts ----
    function alertBox(form, type, html) {
        let box = $(".auth-alert", form.closest(".auth-panel, .panel") || document);
        if (!box) return;
        box.className = `auth-alert ${type}`;
        box.innerHTML = `<i data-lucide="${type === "success" ? "circle-check" : type === "error" ? "circle-alert" : "info"}"></i><div>${html}</div>`;
        box.hidden = false;
        icons();
    }

    // ---- Form handling ----
    $$("form[data-auth-form]").forEach((form) => {
        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const type = form.dataset.authForm;
            if (!form.checkValidity()) { form.reportValidity(); return; }

            const btn = $('button[type="submit"]', form);
            const original = btn.innerHTML;
            btn.disabled = true;
            btn.textContent = "Please wait…";

            try {
                const data = Object.fromEntries(new FormData(form));
                const res = await sendRequest(type, data);
                if (!res.ok) throw new Error(res.message || "Something went wrong.");

                if (type === "login") {
                    alertBox(form, "success", "Signed in successfully. Redirecting…");
                    // admins → Admin/, residents → Resident/
                    const dest = res.role && window.SKAuth ? SKAuth.homeFor(res.role) : AUTH_CONFIG.homeAfterLogin;
                    setTimeout(() => (location.href = dest), 900);
                    return;
                }
                if (type === "register") {
                    alertBox(form, "success", "Account created. Taking you to account verification…");
                    setTimeout(() => (location.href = AUTH_CONFIG.homeAfterRegister), 1000);
                    return;
                }
                if (type === "forgot") {
                    alertBox(form, "success", "If an account exists for that email, a password reset link has been sent." +
                        (AUTH_CONFIG.demo ? ` <br><a href="${AUTH_CONFIG.resetUrl}?token=demo">Open demo reset link</a>` : ""));
                }
                if (type === "reset") {
                    form.hidden = true;
                    $(".auth-heading").hidden = true;
                    $(".auth-alert").hidden = true;
                    $("[data-success]").hidden = false;
                    icons();
                    return;
                }
                if (type === "profile") {
                    alertBox(form, "success", "Profile updated.");
                    updateAvatar();
                }
                if (type === "password") {
                    alertBox(form, "success", "Password changed. Other devices have been signed out.");
                    form.reset();
                    $$("input", form).forEach((el) => el.dispatchEvent(new Event("input")));
                }
            } catch (err) {
                alertBox(form, "error", err.message);
            } finally {
                btn.disabled = false;
                btn.innerHTML = original;
                icons();
            }
        });
    });

    // ---- Account management: tabs, avatar, sessions, sign out ----
    const tabs = $$('[role="tab"]');
    function selectTab(id) {
        tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === id)));
        $$(".panel").forEach((p) => (p.hidden = p.id !== id));
    }
    tabs.forEach((t) => t.addEventListener("click", () => { selectTab(t.dataset.tab); history.replaceState(null, "", "#" + t.dataset.tab); }));
    if (tabs.length) selectTab(tabs.some((t) => "#" + t.dataset.tab === location.hash) ? location.hash.slice(1) : tabs[0].dataset.tab);

    function updateAvatar() {
        const name = $("#fullName");
        if (!name) return;
        const initials = name.value.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "SK";
        $$("[data-avatar]").forEach((el) => (el.textContent = initials));
        $$("[data-display-name]").forEach((el) => (el.textContent = name.value));
    }
    updateAvatar();

    $$('[data-action="revoke"]').forEach((b) => b.addEventListener("click", () => b.closest("li").remove()));
    $$('[data-action="signout"]').forEach((b) => b.addEventListener("click", () => (location.href = AUTH_CONFIG.loginUrl)));

    icons();
});