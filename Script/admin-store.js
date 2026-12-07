/* SK Project Monitor – Firestore data layer for the admin area.
   SKStore("Projects") → { subscribe(onData, onError), add(data), update(id, data), remove(id) }
   SKDoc("Settings", "portal") → { get(), save(data) } */
import { app, auth, db } from "./firebase-config.js";
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, updateProfile, sendPasswordResetEmail, signOut, deleteUser } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
    collection, doc, addDoc, updateDoc, deleteDoc, getDoc, setDoc, onSnapshot, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const ready = () => auth.authStateReady();                 // wait until Firebase has restored the signed-in user
const uid = () => (auth.currentUser ? auth.currentUser.uid : null);
const stamp = (r) => (r.createdAt && r.createdAt.toMillis ? r.createdAt.toMillis() : r.createdAt === undefined ? 0 : Date.now());

const MESSAGES = {
    "permission-denied": "You don't have permission to do that. Check your Firestore rules and that your account has the admin role.",
    "unauthenticated": "Your session has expired. Please sign in again.",
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/network-request-failed": "Network error. Check your internet connection and try again.",
    "auth/email-already-in-use": "An account with this email already exists. To make an existing resident an SK member, edit their role in the table instead.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/network-request-failed": "Network error. Check your internet connection and try again.",
    "auth/operation-not-allowed": "Email/password sign-in isn't enabled in the Firebase console.",
    "unavailable": "Can't reach the server. Check your internet connection and try again.",
    "failed-precondition": "This request isn't supported yet. Check the Firebase console for a required index."
};
export const friendly = (e) => MESSAGES[e && e.code && String(e.code).replace("firestore/", "")] || (e && e.message) || "Something went wrong. Please try again.";

export function SKStore(name) {
    const col = collection(db, name);
    return {
        subscribe(onData, onError) {
            let unsub = () => {}, dead = false;
            ready().then(() => {
                if (dead) return;
                if (!auth.currentUser) { onError && onError({ code: "unauthenticated" }); return; }
                unsub = onSnapshot(col,
                    (snap) => onData(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => stamp(b) - stamp(a))),
                    (err) => onError && onError(err));
            });
            return () => { dead = true; unsub(); };
        },
        async add(data) {
            await ready();
            return addDoc(col, { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: uid() });
        },
        async update(id, data) {
            await ready();
            return updateDoc(doc(db, name, id), { ...data, updatedAt: serverTimestamp(), updatedBy: uid() });
        },
        async remove(id) {
            await ready();
            return deleteDoc(doc(db, name, id));
        }
    };
}

export function SKDoc(name, id) {
    const ref = doc(db, name, id);
    return {
        async get() { await ready(); const s = await getDoc(ref); return s.exists() ? s.data() : null; },
        async save(data) { await ready(); return setDoc(ref, { ...data, updatedAt: serverTimestamp(), updatedBy: uid() }, { merge: true }); }
    };
}

/* ---------- Create an SK member account (admin only) ----------
   Creating an Auth user normally signs you in as that user. To keep the admin signed in, the account is created through
   a second, separate Firebase app instance. The member gets an email to set their own password; nobody ever sees one. */
const STAFF_APP = "staff-creator";
const randomPassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
    const a = new Uint32Array(20); crypto.getRandomValues(a);
    return Array.from(a, (n) => chars[n % chars.length]).join("");
};

export async function createStaffAccount({ name, email, title, phone = "", role = "admin", photoURL = "" }) {
    await ready();
    const secondary = getApps().some((a) => a.name === STAFF_APP) ? getApp(STAFF_APP) : initializeApp(app.options, STAFF_APP);
    const sAuth = getAuth(secondary);
    const cleanEmail = email.trim().toLowerCase();
    const cred = await createUserWithEmailAndPassword(sAuth, cleanEmail, randomPassword());
    try {
        await updateProfile(cred.user, { displayName: name });
        await setDoc(doc(db, "Users", cred.user.uid), {
            name, email: cleanEmail, title, phone: String(phone || "").trim(), photoURL: String(photoURL || ""), role: role === "treasurer" ? "treasurer" : "admin", skMember: true, status: "Active", verified: true,
            createdAt: serverTimestamp(), createdBy: uid()
        });
    } catch (e) {
        try { await deleteUser(cred.user); } catch { /* best effort */ }
        await signOut(sAuth).catch(() => {});
        throw e;
    }
    let emailed = true;
    try { await sendPasswordResetEmail(sAuth, cleanEmail, { url: new URL("../Auth/login.html", location.href).href }); }
    catch { emailed = false; }
    await signOut(sAuth).catch(() => {});
    return { uid: cred.user.uid, emailed };
}