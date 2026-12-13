import fs from "node:fs";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const DEFAULT_SA_PATH = path.resolve(import.meta.dirname, "../firebase-service-account.json");

let cachedFirestore = null;
let initAttempted = false;

function resolveServiceAccount() {
  const envPath = (process.env.FIREBASE_SERVICE_ACCOUNT_PATH || "").trim();
  const candidatePath = envPath ? path.resolve(envPath) : DEFAULT_SA_PATH;

  if (fs.existsSync(candidatePath)) {
    return JSON.parse(fs.readFileSync(candidatePath, "utf-8"));
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || "").trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || "").trim();
  const privateKey = (process.env.FIREBASE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();

  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

function getFirestoreDb() {
  if (cachedFirestore) return cachedFirestore;
  if (initAttempted) return null;
  initAttempted = true;

  const serviceAccount = resolveServiceAccount();
  if (!serviceAccount) {
    return null;
  }

  if (getApps().length === 0) {
    initializeApp({ credential: cert(serviceAccount) });
  }
  cachedFirestore = getFirestore();
  return cachedFirestore;
}

/**
 * Return true when Firebase Firestore credentials are configured and ready.
 */
export function isFirestoreEnabled() {
  return getFirestoreDb() !== null;
}

function progressionDocRef(db, googleSub, videoId) {
  return db
    .collection("users")
    .doc(String(googleSub))
    .collection("progressions")
    .doc(String(videoId));
}

function formatDoc(docSnap) {
  if (!docSnap.exists) return null;
  const data = docSnap.data() || {};
  return {
    videoId: data.videoId || docSnap.id,
    youtubeUrl: data.youtubeUrl || null,
    key: data.key || "",
    progressionName: data.progressionName || "",
    progressionDegrees: Array.isArray(data.progressionDegrees) ? data.progressionDegrees : [],
    notes: data.notes || "",
    analyzedAt: data.analyzedAt || null,
  };
}

/**
 * Fetch a single saved progression for a user by YouTube videoId.
 */
export async function getFirestoreProgression(googleSub, videoId) {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await progressionDocRef(db, googleSub, videoId).get();
  return formatDoc(snap);
}

/**
 * List all saved progressions for a user, newest first.
 */
export async function listFirestoreProgressions(googleSub) {
  const db = getFirestoreDb();
  if (!db) return [];
  const snap = await db
    .collection("users")
    .doc(String(googleSub))
    .collection("progressions")
    .orderBy("analyzedAt", "desc")
    .get();
  return snap.docs.map(formatDoc).filter(Boolean);
}

/**
 * Create or update a user's progression document keyed by YouTube videoId.
 */
export async function upsertFirestoreProgression({
  googleSub,
  videoId,
  youtubeUrl,
  keyName,
  progressionName,
  progressionDegrees,
  notes = "",
}) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }

  const record = {
    videoId: String(videoId),
    youtubeUrl: youtubeUrl || null,
    key: keyName || "",
    progressionName: progressionName || "",
    progressionDegrees: Array.isArray(progressionDegrees) ? progressionDegrees : [],
    notes: notes || "",
    analyzedAt: new Date().toISOString(),
  };

  await progressionDocRef(db, googleSub, videoId).set(record, { merge: true });
  return record;
}
