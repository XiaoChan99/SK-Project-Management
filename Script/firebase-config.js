/* SK Project Monitor – Firebase setup (shared by every page that needs auth or data) */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDY9NWWDfMHiXCMRnoW05yU8J8I8jVJdGk",
  authDomain: "sk-project-management.firebaseapp.com",
  projectId: "sk-project-management",
  storageBucket: "sk-project-management.firebasestorage.app",
  messagingSenderId: "950784233838",
  appId: "1:950784233838:web:3aa6b66f79afd575c3f17f"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);