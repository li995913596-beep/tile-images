import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getFirestore } from "./d1_store.js?v=safe29";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyDuhQD3bhkFmvZ2OIfJldYwtznX_2PVtIk",
  authDomain: "kucunguanli-13d73.firebaseapp.com",
  projectId: "kucunguanli-13d73",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
