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

/**
 * Upsert a Google user profile in Firestore (`users/{googleSub}`).
 */
export async function upsertFirestoreUser({ googleSub, email, name, avatarUrl }) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }

  const now = new Date().toISOString();
  const userRef = db.collection("users").doc(String(googleSub));
  const snap = await userRef.get();
  const existing = snap.exists ? snap.data() : null;

  const userDoc = {
    id: String(googleSub),
    google_sub: String(googleSub),
    email: String(email),
    name: name || String(email).split("@")[0],
    avatar_url: avatarUrl || null,
    created_at: existing?.created_at || now,
    updated_at: now,
  };

  await userRef.set(userDoc, { merge: true });
  return userDoc;
}

/**
 * Fetch a user profile from Firestore by Google sub.
 */
export async function getFirestoreUser(googleSub) {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await db.collection("users").doc(String(googleSub)).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  return {
    id: data.google_sub || snap.id,
    google_sub: data.google_sub || snap.id,
    email: data.email || "",
    name: data.name || "",
    avatar_url: data.avatar_url || null,
    created_at: data.created_at || null,
  };
}

/**
 * Get cached MIR analysis for a YouTube videoId from Firestore.
 */
export async function getFirestoreMirCache(videoId) {
  const db = getFirestoreDb();
  if (!db) return null;
  const snap = await db.collection("mir_audio_cache").doc(String(videoId)).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  return {
    videoId: data.videoId || snap.id,
    key: data.key || "",
    progressionName: data.progressionName || "",
    progressionDegrees: Array.isArray(data.progressionDegrees) ? data.progressionDegrees : [],
    analyzedAt: data.analyzedAt || null,
  };
}

/**
 * Store MIR analysis in Firestore cache (`mir_audio_cache/{videoId}`).
 */
export async function upsertFirestoreMirCache({
  videoId,
  keyName,
  progressionName,
  progressionDegrees,
}) {
  const db = getFirestoreDb();
  if (!db) return null;
  const record = {
    videoId: String(videoId),
    key: keyName || "",
    progressionName: progressionName || "",
    progressionDegrees: Array.isArray(progressionDegrees) ? progressionDegrees : [],
    analyzedAt: new Date().toISOString(),
  };
  await db.collection("mir_audio_cache").doc(String(videoId)).set(record, { merge: true });
  return record;
}

/**
 * List all song lists (with their songs) for a user from Firestore.
 */
export async function listFirestoreSongLists(googleSub) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }

  const listsSnap = await db
    .collection("users")
    .doc(String(googleSub))
    .collection("lists")
    .orderBy("createdAt", "asc")
    .get();

  const lists = await Promise.all(
    listsSnap.docs.map(async (listDoc) => {
      const listData = listDoc.data() || {};
      const songsSnap = await listDoc.ref.collection("songs").orderBy("createdAt", "asc").get();
      const songs = songsSnap.docs.map((sDoc) => {
        const s = sDoc.data() || {};
        return {
          id: sDoc.id,
          title: s.title || "",
          artist: s.artist || "",
          key: s.key || "",
          youtubeUrl: s.youtubeUrl || "",
          sections: Array.isArray(s.sections) ? s.sections : [],
          lyrics: s.lyrics || "",
          createdAt: s.createdAt || null,
        };
      });
      return {
        id: listDoc.id,
        name: listData.name || "Listă",
        createdAt: listData.createdAt || null,
        songs,
      };
    })
  );

  return lists;
}

/**
 * Create a new named song list for a user in Firestore.
 */
export async function createFirestoreSongList(googleSub, name) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }
  const cleanedName = String(name || "").trim();
  if (!cleanedName) {
    throw new Error("Numele listei este obligatoriu.");
  }

  const now = new Date().toISOString();
  const listRef = db.collection("users").doc(String(googleSub)).collection("lists").doc();
  const docData = {
    name: cleanedName,
    createdAt: now,
    updatedAt: now,
  };
  await listRef.set(docData);
  return { id: listRef.id, name: cleanedName, createdAt: now, songs: [] };
}

function extractYtId(url) {
  if (!url) return null;
  const shortMatch = String(url).match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
  if (shortMatch) return shortMatch[1];
  const watchMatch = String(url).match(/[?&]v=([A-Za-z0-9_-]{6,})/);
  if (watchMatch) return watchMatch[1];
  return null;
}

/**
 * Add (or overwrite if same YouTube link exists) a song in a user's Firestore list.
 */
export async function addSongToFirestoreList(googleSub, listId, song) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }

  const listRef = db
    .collection("users")
    .doc(String(googleSub))
    .collection("lists")
    .doc(String(listId));

  const listSnap = await listRef.get();
  if (!listSnap.exists) {
    return null;
  }

  const now = new Date().toISOString();
  const incomingYtId = extractYtId(song.youtubeUrl);

  let existingDoc = null;
  if (incomingYtId) {
    const existingSnap = await listRef.collection("songs").get();
    existingDoc = existingSnap.docs.find((d) => extractYtId(d.data()?.youtubeUrl) === incomingYtId) || null;
  }

  const songRef = existingDoc ? existingDoc.ref : listRef.collection("songs").doc();
  const createdAt = existingDoc?.data()?.createdAt || now;
  const songDoc = {
    title: String(song.title || "").trim(),
    artist: song.artist ? String(song.artist).trim() : "",
    key: song.key ? String(song.key).trim() : "",
    youtubeUrl: song.youtubeUrl ? String(song.youtubeUrl).trim() : "",
    sections: Array.isArray(song.sections) ? song.sections : [],
    lyrics: song.lyrics ? String(song.lyrics) : "",
    createdAt,
    updatedAt: now,
  };
  await songRef.set(songDoc, { merge: true });
  return { id: songRef.id, ...songDoc };
}

/**
 * Find a song by YouTube ID across all of a user's Firestore lists.
 */
export async function findFirestoreSongByYoutubeId(googleSub, ytId) {
  const db = getFirestoreDb();
  if (!db || !googleSub || !ytId) return null;

  const listsSnap = await db
    .collection("users")
    .doc(String(googleSub))
    .collection("lists")
    .get();

  for (const listDoc of listsSnap.docs) {
    const songsSnap = await listDoc.ref.collection("songs").get();
    const match = songsSnap.docs.find((d) => extractYtId(d.data()?.youtubeUrl) === ytId);
    if (match) {
      const s = match.data() || {};
      return {
        id: match.id,
        listId: listDoc.id,
        title: s.title || "",
        artist: s.artist || "",
        key: s.key || "",
        youtubeUrl: s.youtubeUrl || "",
        sections: Array.isArray(s.sections) ? s.sections : [],
        lyrics: s.lyrics || "",
      };
    }
  }
  return null;
}

/**
 * Delete a song from a user's Firestore list.
 */
export async function deleteSongFromFirestoreList(googleSub, listId, songId) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }
  const songRef = db
    .collection("users")
    .doc(String(googleSub))
    .collection("lists")
    .doc(String(listId))
    .collection("songs")
    .doc(String(songId));

  const snap = await songRef.get();
  if (!snap.exists) return false;
  await songRef.delete();
  return true;
}

/**
 * Delete an entire song list (and its songs) for a user in Firestore.
 */
export async function deleteFirestoreSongList(googleSub, listId) {
  const db = getFirestoreDb();
  if (!db) {
    throw new Error("Firestore is not configured.");
  }
  const listRef = db
    .collection("users")
    .doc(String(googleSub))
    .collection("lists")
    .doc(String(listId));

  const listSnap = await listRef.get();
  if (!listSnap.exists) return false;

  const songsSnap = await listRef.collection("songs").get();
  await Promise.all(songsSnap.docs.map((d) => d.ref.delete()));
  await listRef.delete();
  return true;
}
