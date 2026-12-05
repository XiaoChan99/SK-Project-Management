/* SK Project Monitor – Authentication & Account scripts (Firebase Auth + Firestore + SweetAlert2) */
import { auth, db } from "./firebase-config.js";
import {
    signInWithEmailAndPassword, createUserWithEmailAndPassword, updateProfile, sendEmailVerification,
    sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset, signOut,
    setPersistence, browserLocalPersistence, browserSessionPersistence,
    EmailAuthProvider, reauthenticateWithCredential, updatePassword
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Firestore collection that holds every account. Each document's "role" field decides access.
const USERS = "Users";

// Every role the app understands. Anything else is coerced to "resident".
const VALID_ROLES = ["admin", "treasurer", "secretary", "resident"];
const normalizeRole = (r) => {
    const v = String(r || "").trim().toLowerCase();
    return VALID_ROLES.includes(v) ? v : "resident";
};
const roleLabel = (role) =>
    ({ admin: "SK Admin", treasurer: "SK Treasurer", secretary: "SK Secretary", resident: "Resident" }[role] || "Resident");

const AUTH_CONFIG = {
    loginUrl: "login.html",
    homeByRole: {
        admin:     "../Admin/dashboard.html",
        treasurer: "../Treasurer/dashboard.html",
        secretary: "../Secretary/dashboard.html",
        resident:  "../Residents/dashboard.html"
    },
    homeAfterRegister: "../Residents/account-verification.html"
};

// ---- Friendly error messages ----
const ERRORS = {
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/user-not-found": "Incorrect email or password.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/weak-password": "That password is too weak. Use at least 8 characters with a mix of types.",
    "auth/too-many-requests": "Too many attempts. Please wait a few minutes and try again.",
    "auth/network-request-failed": "Network error. Check your internet connection and try again.",
    "auth/user-disabled": "This account has been disabled. Contact your administrator.",
    "auth/expired-action-code": "This reset link has expired. Please request a new one.",
    "auth/invalid-action-code": "This reset link is invalid or has already been used.",
    "auth/requires-recent-login": "Please sign in again before changing your password.",
    "permission-denied": "Your account profile can't be read. Check that your Firestore rules allow reading the Users collection and are published.",
    "account-disabled": "This account has been disabled. Contact your administrator.",
    "profile-missing": "No profile was found for this account in the Users collection. The document ID must be exactly the account's UID."
};
const friendly = (e) => ERRORS[e.code] || e.message || "Something went wrong. Please try again.";

// ---- SweetAlert2 helpers ----
const SWAL_BASE = { confirmButtonColor: "#225808", cancelButtonColor: "#56664a", heightAuto: false };
const swalSuccess = (title, text, opts = {}) => Swal.fire({ ...SWAL_BASE, icon: "success", title, html: text, ...opts });
const swalError = (text, title = "Oops!") => Swal.fire({ ...SWAL_BASE, icon: "error", title, text });
const swalRedirect = (title, text, url, ms = 1600) =>
    Swal.fire({ ...SWAL_BASE, icon: "success", title, text, timer: ms, timerProgressBar: true, showConfirmButton: false, allowOutsideClick: false })
        .then(() => (location.href = url));

// ---- Firestore profile ----
async function getProfile(uid) {
    const snap = await getDoc(doc(db, USERS, uid));     // throws "permission-denied" if the rules block the read
    return snap.exists() ? snap.data() : null;           // null = no document with this UID in the collection
}

// Local session record read by Script/session.js (guards, header name/initials, voting).
const initialsOf = (n) => String(n).split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
function writeSession(user, p) {
    const role = normalizeRole(p.role);
    const name = p.name || user.displayName || user.email.split("@")[0];
    const s = {
        role,
        name,
        initials: initialsOf(name),
        email: user.email.toLowerCase(),
        title: p.title || roleLabel(role),
        verified: !!p.verified,
        phone: p.phone || "",
        birthdate: p.birthdate || "",
        sex: p.sex || "",
        purok: p.purok || ""
    };
    localStorage.setItem("sk_session", JSON.stringify(s));
    return s;
}

// ---- Backend actions ----
async function sendRequest(action, data) {
    switch (action) {
        case "login": {
            localStorage.removeItem("sk_session");          // never keep an older (e.g. demo admin) session
            await setPersistence(auth, data.remember ? browserLocalPersistence : browserSessionPersistence);
            const cred = await signInWithEmailAndPassword(auth, data.email.trim(), data.password);
            let profile;
            try { profile = await getProfile(cred.user.uid); }
            catch (e) { await signOut(auth); throw e; }
            if (!profile) { await signOut(auth); throw { code: "profile-missing", uid: cred.user.uid }; }
            if (profile.status === "Disabled") { await signOut(auth); throw { code: "account-disabled" }; }
            const s = writeSession(cred.user, profile);
            console.log("[auth] signed in", cred.user.uid, "role raw:", profile.role, "→ normalized:", s.role);
            return { ok: true, role: s.role, name: s.name };
        }
        case "register": {
            localStorage.removeItem("sk_session");
            const cred = await createUserWithEmailAndPassword(auth, data.email.trim(), data.password);
            const fullName = `${data.firstName} ${data.lastName}`.trim();
            await updateProfile(cred.user, { displayName: fullName });
            const profile = {
                firstName: data.firstName.trim(), lastName: data.lastName.trim(), name: fullName,
                email: data.email.trim().toLowerCase(), phone: data.phone, birthdate: data.birthdate,
                sex: data.sex, purok: data.purok,
                role: "resident", status: "Active", verified: false
            };
            await setDoc(doc(db, USERS, cred.user.uid), { ...profile, createdAt: serverTimestamp() });
            writeSession(cred.user, profile);
            try { await sendEmailVerification(cred.user); } catch { /* non-blocking */ }
            return { ok: true };
        }
        case "forgot": {
            try { await sendPasswordResetEmail(auth, data.email.trim(), { url: new URL("login.html", location.href).href }); }
            catch (e) { if (e.code !== "auth/user-not-found") throw e; }   // don't reveal which emails exist
            return { ok: true };
        }
        case "reset": {
            const code = new URLSearchParams(location.search).get("oobCode");
            if (!code) throw { code: "auth/invalid-action-code" };
            await confirmPasswordReset(auth, code, data.newPassword);
            return { ok: true };
        }
        case "password": {
            const user = auth.currentUser;
            if (!user) throw { code: "auth/requires-recent-login" };
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, data.currentPassword));
            await updatePassword(user, data.newPassword);
            return { ok: true };
        }
        case "profile": {
            const user = auth.currentUser;
            if (!user) throw { code: "auth/requires-recent-login" };
            const { fullName, phone, purok } = data;
            if (fullName) await updateProfile(user, { displayName: fullName });
            const patch = {};
            if (fullName) patch.name = fullName;
            if (phone !== undefined) patch.phone = phone;
            if (purok !== undefined) patch.purok = purok;
            if (Object.keys(patch).length) await updateDoc(doc(db, USERS, user.uid), patch);
            if (window.SKAuth) SKAuth.update(patch);
            return { ok: true };
        }
    }
    return { ok: true };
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

    // ---- Reset page: validate the emailed link ----
    const resetForm = $('[data-auth-form="reset"]');
    if (resetForm) {
        const showInvalid = () => {
            resetForm.hidden = true;
            $("[data-invalid]").hidden = false;
            $(".auth-heading").hidden = true;
            icons();
        };
        const code = new URLSearchParams(location.search).get("oobCode");
        if (!code) showInvalid();
        else verifyPasswordResetCode(auth, code).catch(showInvalid);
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
                const raw = Object.fromEntries(new FormData(form));
                const res = await sendRequest(type, raw);

                if (type === "login") {
                    const role = normalizeRole(res.role);
                    const dest = AUTH_CONFIG.homeByRole[role] || AUTH_CONFIG.homeByRole.resident;
                    if (!AUTH_CONFIG.homeByRole[role]) {
                        console.warn(`[auth] Unknown role "${res.role}" — falling back to resident dashboard.`);
                    }
                    await swalRedirect("Welcome back!", res.name ? `Signed in as ${res.name}.` : "Signed in successfully.", dest);
                    return;
                }
                if (type === "register") {
                    await swalRedirect("Account created!", "We sent a verification link to your email. Taking you to account verification…", AUTH_CONFIG.homeAfterRegister, 2200);
                    return;
                }
                if (type === "forgot") {
                    await swalSuccess("Check your email", "If an account exists for that email, a password reset link has been sent.");
                    form.reset();
                    return;
                }
                if (type === "reset") {
                    form.hidden = true;
                    $(".auth-heading").hidden = true;
                    $("[data-success]").hidden = false;
                    icons();
                    await swalSuccess("Password updated", "You can now sign in with your new password.");
                    return;
                }
                if (type === "profile") {
                    await swalSuccess("Profile updated", "Your changes have been saved.", { timer: 1800, timerProgressBar: true, showConfirmButton: false });
                    updateAvatar();
                }
                if (type === "password") {
                    await swalSuccess("Password changed", "Your password has been updated.", { timer: 1800, timerProgressBar: true, showConfirmButton: false });
                    form.reset();
                    $$("input", form).forEach((el) => el.dispatchEvent(new Event("input")));
                }
            } catch (err) {
                await swalError(friendly(err));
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
    $$('[data-action="signout"]').forEach((b) => b.addEventListener("click", async () => {
        localStorage.removeItem("sk_session");
        await signOut(auth);
        location.href = AUTH_CONFIG.loginUrl;
    }));

    icons();
});