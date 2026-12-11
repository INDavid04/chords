import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const DEFAULT_DB_PATH = path.resolve(import.meta.dirname, "../data/chords.db");

let cachedDb = null;

/**
 * Initialize and return a SQLite DatabaseSync instance with schema applied.
 */
export function initSqlite(dbPath = process.env.SQLITE_PATH || DEFAULT_DB_PATH) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_sub TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      name TEXT,
      avatar_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_progressions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id TEXT NOT NULL,
      youtube_url TEXT,
      key_name TEXT,
      progression_name TEXT,
      progression_degrees TEXT,
      notes TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, video_id)
    );

    CREATE TABLE IF NOT EXISTS user_songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cosmos_id TEXT,
      visibility TEXT NOT NULL CHECK(visibility IN ('private', 'public')) DEFAULT 'private',
      title TEXT NOT NULL,
      artist TEXT,
      key_name TEXT,
      youtube_url TEXT,
      sections_json TEXT NOT NULL,
      lyrics TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mir_audio_cache (
      video_id TEXT PRIMARY KEY,
      key_name TEXT,
      progression_name TEXT,
      progression_degrees TEXT,
      analyzed_at TEXT NOT NULL
    );
  `);

  return db;
}

export function getDb() {
  if (!cachedDb) {
    cachedDb = initSqlite();
  }
  return cachedDb;
}

export function upsertGoogleUser({ googleSub, email, name, avatarUrl }, db = getDb()) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (google_sub, email, name, avatar_url, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(google_sub) DO UPDATE SET
      email = excluded.email,
      name = COALESCE(excluded.name, users.name),
      avatar_url = COALESCE(excluded.avatar_url, users.avatar_url)
  `).run(googleSub, email, name || null, avatarUrl || null, now);

  return db.prepare("SELECT id, google_sub, email, name, avatar_url, created_at FROM users WHERE google_sub = ?").get(googleSub);
}

export function getUserById(userId, db = getDb()) {
  return db.prepare("SELECT id, google_sub, email, name, avatar_url, created_at FROM users WHERE id = ?").get(userId) || null;
}

function formatProgressionRow(row) {
  if (!row) return null;
  let degrees = [];
  try {
    degrees = row.progression_degrees ? JSON.parse(row.progression_degrees) : [];
  } catch {
    degrees = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    videoId: row.video_id,
    youtubeUrl: row.youtube_url,
    key: row.key_name,
    progressionName: row.progression_name,
    progressionDegrees: degrees,
    notes: row.notes || "",
    analyzedAt: row.updated_at,
  };
}

export function getUserProgression(userId, videoId, db = getDb()) {
  const row = db
    .prepare("SELECT * FROM user_progressions WHERE user_id = ? AND video_id = ?")
    .get(userId, videoId);
  return formatProgressionRow(row);
}

export function listUserProgressions(userId, db = getDb()) {
  const rows = db
    .prepare("SELECT * FROM user_progressions WHERE user_id = ? ORDER BY updated_at DESC")
    .all(userId);
  return rows.map(formatProgressionRow);
}

export function upsertUserProgression(
  { userId, videoId, youtubeUrl = null, keyName, progressionName, progressionDegrees = [], notes = "" },
  db = getDb()
) {
  const now = new Date().toISOString();
  const degreesJson = JSON.stringify(Array.isArray(progressionDegrees) ? progressionDegrees : []);

  db.prepare(`
    INSERT INTO user_progressions (user_id, video_id, youtube_url, key_name, progression_name, progression_degrees, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, video_id) DO UPDATE SET
      youtube_url = COALESCE(excluded.youtube_url, user_progressions.youtube_url),
      key_name = excluded.key_name,
      progression_name = excluded.progression_name,
      progression_degrees = excluded.progression_degrees,
      notes = excluded.notes,
      updated_at = excluded.updated_at
  `).run(userId, videoId, youtubeUrl, keyName || "", progressionName || "", degreesJson, notes || "", now);

  return getUserProgression(userId, videoId, db);
}

export function getMirCache(videoId, db = getDb()) {
  const row = db.prepare("SELECT * FROM mir_audio_cache WHERE video_id = ?").get(videoId);
  if (!row) return null;
  let degrees = [];
  try {
    degrees = row.progression_degrees ? JSON.parse(row.progression_degrees) : [];
  } catch {
    degrees = [];
  }
  return {
    videoId: row.video_id,
    key: row.key_name,
    progressionName: row.progression_name,
    progressionDegrees: degrees,
    analyzedAt: row.analyzed_at,
  };
}

export function setMirCache({ videoId, keyName, progressionName, progressionDegrees = [] }, db = getDb()) {
  const now = new Date().toISOString();
  const degreesJson = JSON.stringify(Array.isArray(progressionDegrees) ? progressionDegrees : []);
  db.prepare(`
    INSERT INTO mir_audio_cache (video_id, key_name, progression_name, progression_degrees, analyzed_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(video_id) DO UPDATE SET
      key_name = excluded.key_name,
      progression_name = excluded.progression_name,
      progression_degrees = excluded.progression_degrees,
      analyzed_at = excluded.analyzed_at
  `).run(videoId, keyName || "", progressionName || "", degreesJson, now);
}

function formatSongRow(row) {
  if (!row) return null;
  let sections = [];
  try {
    sections = row.sections_json ? JSON.parse(row.sections_json) : [];
  } catch {
    sections = [];
  }
  return {
    id: row.id,
    userId: row.user_id,
    cosmosId: row.cosmos_id,
    visibility: row.visibility,
    title: row.title,
    artist: row.artist || "",
    key: row.key_name || "",
    youtubeUrl: row.youtube_url || "",
    sections,
    lyrics: row.lyrics || "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listUserSongs(userId, db = getDb()) {
  const rows = db
    .prepare("SELECT * FROM user_songs WHERE user_id = ? ORDER BY updated_at DESC")
    .all(userId);
  return rows.map(formatSongRow);
}

export function getUserSongById(songId, userId, db = getDb()) {
  const row = db
    .prepare("SELECT * FROM user_songs WHERE id = ? AND user_id = ?")
    .get(songId, userId);
  return formatSongRow(row);
}

export function createUserSong(
  { userId, cosmosId = null, visibility = "private", title, artist = "", keyName = "", youtubeUrl = "", sections = [], lyrics = "" },
  db = getDb()
) {
  const now = new Date().toISOString();
  const safeVisibility = visibility === "public" ? "public" : "private";
  const sectionsJson = JSON.stringify(Array.isArray(sections) ? sections : []);

  const result = db.prepare(`
    INSERT INTO user_songs (user_id, cosmos_id, visibility, title, artist, key_name, youtube_url, sections_json, lyrics, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(userId, cosmosId, safeVisibility, title, artist, keyName, youtubeUrl, sectionsJson, lyrics, now, now);

  return getUserSongById(Number(result.lastInsertRowid), userId, db);
}

export function updateUserSong(
  songId,
  userId,
  { cosmosId, visibility, title, artist, keyName, youtubeUrl, sections, lyrics },
  db = getDb()
) {
  const existing = getUserSongById(songId, userId, db);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextVisibility = visibility === "public" || visibility === "private" ? visibility : existing.visibility;
  const nextCosmosId = cosmosId !== undefined ? cosmosId : existing.cosmosId;
  const nextSections = Array.isArray(sections) ? sections : existing.sections;

  db.prepare(`
    UPDATE user_songs
    SET cosmos_id = ?, visibility = ?, title = ?, artist = ?, key_name = ?, youtube_url = ?, sections_json = ?, lyrics = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    nextCosmosId,
    nextVisibility,
    title ?? existing.title,
    artist ?? existing.artist,
    keyName ?? existing.key,
    youtubeUrl ?? existing.youtubeUrl,
    JSON.stringify(nextSections),
    lyrics ?? existing.lyrics,
    now,
    songId,
    userId
  );

  return getUserSongById(songId, userId, db);
}

export function deleteUserSong(songId, userId, db = getDb()) {
  const existing = getUserSongById(songId, userId, db);
  if (!existing) return null;
  db.prepare("DELETE FROM user_songs WHERE id = ? AND user_id = ?").run(songId, userId);
  return existing;
}
