import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getFunctions } from "firebase/functions";

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/**
 * 公開用のお試し版（`npm run build:demo` ＝ vite の mode "demo"。2026-12-09）。
 * .env.local があってもつながず、デモモードで動かす。WP の管理画面（imm-web-kit）などに iframe で出す前提
 */
export const PUBLIC_DEMO = import.meta.env.MODE === "demo";

/** .env.local が無いとき（と公開用のお試し版）は「デモモード」：サンプルデータで画面だけ動かす */
export const isDemo = !config.apiKey || PUBLIC_DEMO;

const app: FirebaseApp | null = isDemo ? null : initializeApp(config);
export const auth = app ? getAuth(app) : null;
export const db = app ? getFirestore(app) : null;
export const storage = app ? getStorage(app) : null;
export const functions = app ? getFunctions(app, "asia-northeast1") : null;
