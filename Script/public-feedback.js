/* SK Project Monitor – Website (index.html) feedback -> Firestore + admin notification
   Load on index.html as a module:  <script type="module" src="Script/public-feedback.js"></script>   (adjust the path to where index.html lives)

   Visitors are NOT signed in, so this only ever creates two things:
     1) Feedback/<auto id>        the message itself (shows up in the admin's Feedback Management page, status "Pending")
     2) Notifications/<auto id>   one alert for the SK admins only (role "admin"); nobody else is notified

   Usage – call it from your existing feedback form's submit handler:
     import { sendWebsiteFeedback } from "./Script/public-feedback.js";
     await sendWebsiteFeedback({ name, email, category, subject, message });

   If your form ALREADY saves to the Feedback collection itself, call only the alert instead:
     import { notifyAdminsOfWebsiteFeedback } from "./Script/public-feedback.js";
     await notifyAdminsOfWebsiteFeedback({ name, category, subject });                                  */
import { auth } from "./firebase-config.js";
import { getFirestore, collection, addDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const db = getFirestore(auth.app);
const clip = (s, n) => String(s == null ? "" : s).trim().slice(0, n);
const CATS = ["Suggestion", "Concern", "Question", "Other"];   // the categories your Firestore rules accept
const cat = (c) => (CATS.indexOf(c) >= 0 ? c : "Other");

/* Alert every SK admin (they read it from the Notifications collection in their bell and Notifications page). */
export async function notifyAdminsOfWebsiteFeedback({ name, category, subject }) {
  const who = clip(name, 60) || "A website visitor", what = clip(category, 30).toLowerCase() || "feedback";
  return addDoc(collection(db, "Notifications"), {
    to: null, role: "admin", icon: "message-square", type: "submission", href: "feedback-management.html",
    text: clip(`New ${what} from ${who}: ${clip(subject, 120) || "(no subject)"}`, 300),
    at: new Date().toISOString(), by: "website"
  });
}

/* Save the feedback AND alert the admins. */
export async function sendWebsiteFeedback({ name, email, category, subject, message }) {
  await addDoc(collection(db, "Feedback"), {
    sender: clip(name, 80) || "Anonymous", email: clip(email, 120).toLowerCase(), category: cat(category),
    type: "Website feedback", subject: clip(subject, 150), message: clip(message, 2000), status: "Pending", source: "website", createdAt: serverTimestamp()
  });
  try { await notifyAdminsOfWebsiteFeedback({ name, category, subject }); } catch (e) { console.warn("[feedback] saved, but the admin alert failed:", e && e.code || e); }
}