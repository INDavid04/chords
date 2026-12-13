import express from "express";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { ensureCosmosSchema } from "../db/cosmos.js";
import {
  deletePublicSongFromCosmos,
  hybridSearchRRF,
  upsertPublicSongToCosmos,
} from "../db/ontology-upsert.js";
import {
  createUserSong,
  deleteUserSong,
  getDb,
  getMirCache,
  getUserProgression,
  getUserSongById,
  listUserProgressions,
  listUserSongs,
  setMirCache,
  updateUserSong,
  upsertUserProgression,
} from "../db/sqlite.js";
import {
  getFirestoreProgression,
  isFirestoreEnabled,
  listFirestoreProgressions,
  upsertFirestoreProgression,
} from "../db/firestore.js";
import { createAuthRouter, requireAuth } from "./auth.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const app = express();
const PORT = Number.parseInt(process.env.PORT || "3000", 10);

const PYTHON_BIN = process.env.PYTHON_BIN || "python3";
const SCRIPT_PATH = path.resolve(__dirname, "../mir/analyze.py");

// Ensure SQLite schema is ready at startup
getDb();

app.use(express.json({ limit: "2mb" }));

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});

// Auth routes
app.use("/api/auth", createAuthRouter());

// In-memory cache for public catalog songs to minimize Cosmos DB RU/s usage
const SONGS_CACHE_TTL_MS = 10 * 60 * 1000;
let songsCache = { data: null, expiresAt: 0 };

function invalidateSongsCache() {
  songsCache = { data: null, expiresAt: 0 };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

app.get("/api/songs", async (_req, res) => {
  try {
    if (songsCache.data && Date.now() < songsCache.expiresAt) {
      return res.json(songsCache.data);
    }

    const { nodesContainer } = await ensureCosmosSchema();
    const { resources } = await nodesContainer.items
      .query({
        query:
          "SELECT c.id, c.title, c.artist, c.key, c.youtubeUrl, c.sections, c.lyrics FROM c WHERE c.tip = 'cantec'",
      })
      .fetchAll();

    songsCache = {
      data: resources,
      expiresAt: Date.now() + SONGS_CACHE_TTL_MS,
    };

    return res.json(resources);
  } catch (err) {
    console.error("Error fetching songs:", err);
    return res.status(500).json({ error: "Failed to fetch songs from Cosmos DB" });
  }
});

// Hybrid RRF Search in Azure Cosmos DB
app.get("/api/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const limit = Number.parseInt(String(req.query.limit || "10"), 10);

  if (!q) {
    return res.status(400).json({ error: "Parametrul q este obligatoriu." });
  }

  try {
    const results = await hybridSearchRRF(q, limit);
    return res.json({ query: q, results });
  } catch (err) {
    console.error("RRF search error:", err);
    return res.status(500).json({ error: "Cautarea hibrida RRF a esuat." });
  }
});

// Per-user progressions (MIR analyses — Firebase Firestore when configured, SQLite fallback)
app.get("/api/analyses", requireAuth, async (req, res) => {
  try {
    if (isFirestoreEnabled()) {
      const items = await listFirestoreProgressions(req.user.google_sub);
      return res.json(items);
    }
    const items = listUserProgressions(req.user.id);
    return res.json(items);
  } catch (err) {
    console.error("Error listing analyses:", err);
    return res.status(500).json({ error: "Failed to load saved progressions" });
  }
});

app.get("/api/analyses/:videoId", requireAuth, async (req, res) => {
  const { videoId } = req.params;
  try {
    const existing = isFirestoreEnabled()
      ? await getFirestoreProgression(req.user.google_sub, videoId)
      : getUserProgression(req.user.id, videoId);
    if (!existing) {
      return res.status(404).json({ error: "Nu există progresie salvată pentru acest utilizator." });
    }
    return res.json(existing);
  } catch (err) {
    console.error("Error fetching analysis:", err);
    return res.status(500).json({ error: "Failed to load saved progression" });
  }
});

function formatAnalysisErrorDetails(err) {
  if (err?.killed) {
    return "Analysis timed out after 240s.";
  }
  if (err?.code === "ENOENT") {
    return `Python binary not found at ${PYTHON_BIN}.`;
  }
  const stderr = typeof err?.stderr === "string" ? err.stderr.trim() : "";
  if (stderr) {
    const lines = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length > 0) {
      return lines[lines.length - 1];
    }
  }
  return err?.message || "Unknown analysis error.";
}

app.post("/api/analyses", requireAuth, async (req, res) => {
  const { videoId, url } = req.body || {};
  if (!videoId || !url) {
    return res.status(400).json({ error: "videoId and url are required" });
  }

  try {
    const useFirestore = isFirestoreEnabled();
    const existing = useFirestore
      ? await getFirestoreProgression(req.user.google_sub, videoId)
      : getUserProgression(req.user.id, videoId);
    if (existing) {
      return res.json(existing);
    }

    let mirResult = getMirCache(videoId);
    if (!mirResult) {
      const { stdout } = await execFileAsync(PYTHON_BIN, [SCRIPT_PATH, url, "--json"], {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 240_000,
      });
      const parsed = JSON.parse(stdout.trim());
      mirResult = {
        videoId,
        key: parsed.key,
        progressionName: parsed.progressionName,
        progressionDegrees: parsed.progressionDegrees,
      };
      setMirCache({
        videoId,
        keyName: mirResult.key,
        progressionName: mirResult.progressionName,
        progressionDegrees: mirResult.progressionDegrees,
      });
    }

    const saved = useFirestore
      ? await upsertFirestoreProgression({
          googleSub: req.user.google_sub,
          videoId,
          youtubeUrl: url,
          keyName: mirResult.key,
          progressionName: mirResult.progressionName,
          progressionDegrees: mirResult.progressionDegrees,
        })
      : upsertUserProgression({
          userId: req.user.id,
          videoId,
          youtubeUrl: url,
          keyName: mirResult.key,
          progressionName: mirResult.progressionName,
          progressionDegrees: mirResult.progressionDegrees,
        });

    return res.status(201).json(saved);
  } catch (err) {
    console.error("Analysis error:", err);
    return res.status(500).json({
      error: "Failed to analyze YouTube audio",
      details: formatAnalysisErrorDetails(err),
    });
  }
});

app.put("/api/analyses/:videoId", requireAuth, async (req, res) => {
  const { videoId } = req.params;
  const { youtubeUrl, key, progressionName, progressionDegrees, notes } = req.body || {};

  try {
    const saved = isFirestoreEnabled()
      ? await upsertFirestoreProgression({
          googleSub: req.user.google_sub,
          videoId,
          youtubeUrl: youtubeUrl || null,
          keyName: key || "",
          progressionName: progressionName || "",
          progressionDegrees: Array.isArray(progressionDegrees) ? progressionDegrees : [],
          notes: notes || "",
        })
      : upsertUserProgression({
          userId: req.user.id,
          videoId,
          youtubeUrl: youtubeUrl || null,
          keyName: key || "",
          progressionName: progressionName || "",
          progressionDegrees: Array.isArray(progressionDegrees) ? progressionDegrees : [],
          notes: notes || "",
        });

    return res.json(saved);
  } catch (err) {
    console.error("Error updating analysis:", err);
    return res.status(500).json({ error: "Failed to update saved progression" });
  }
});

// Per-user saved songs (private in SQLite only, or public in SQLite + Cosmos DB OWL 2 RRF)
app.get("/api/user/songs", requireAuth, (req, res) => {
  const songs = listUserSongs(req.user.id);
  return res.json(songs);
});

app.post("/api/user/songs", requireAuth, async (req, res) => {
  const { title, artist, key, youtubeUrl, sections, lyrics, visibility } = req.body || {};
  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: "Titlul cântării este obligatoriu." });
  }

  const safeVisibility = visibility === "public" ? "public" : "private";
  const created = createUserSong({
    userId: req.user.id,
    visibility: safeVisibility,
    title: String(title).trim(),
    artist: artist ? String(artist).trim() : "",
    keyName: key ? String(key).trim() : "",
    youtubeUrl: youtubeUrl ? String(youtubeUrl).trim() : "",
    sections: Array.isArray(sections) ? sections : [],
    lyrics: lyrics ? String(lyrics) : "",
  });

  if (safeVisibility === "public") {
    try {
      const cosmosId = await upsertPublicSongToCosmos(created, req.user.email);
      const updated = updateUserSong(created.id, req.user.id, { cosmosId });
      invalidateSongsCache();
      return res.status(201).json(updated);
    } catch (err) {
      console.error("Cosmos public song upsert failed:", err);
      return res.status(201).json({
        ...created,
        warning: "Salvat local în SQLite, dar indexarea publică în Cosmos DB a eșuat.",
      });
    }
  }

  return res.status(201).json(created);
});

app.put("/api/user/songs/:id", requireAuth, async (req, res) => {
  const songId = Number.parseInt(req.params.id, 10);
  const existing = getUserSongById(songId, req.user.id);
  if (!existing) {
    return res.status(404).json({ error: "Cântarea nu a fost găsită." });
  }

  const { title, artist, key, youtubeUrl, sections, lyrics, visibility } = req.body || {};
  const nextVisibility =
    visibility === "public" || visibility === "private" ? visibility : existing.visibility;

  let nextCosmosId = existing.cosmosId;

  try {
    if (nextVisibility === "public") {
      nextCosmosId = await upsertPublicSongToCosmos(
        {
          id: existing.id,
          cosmosId: existing.cosmosId,
          title: title ?? existing.title,
          artist: artist ?? existing.artist,
          key: key ?? existing.key,
          youtubeUrl: youtubeUrl ?? existing.youtubeUrl,
          sections: Array.isArray(sections) ? sections : existing.sections,
          lyrics: lyrics ?? existing.lyrics,
        },
        req.user.email
      );
      invalidateSongsCache();
    } else if (existing.visibility === "public" && existing.cosmosId) {
      await deletePublicSongFromCosmos(existing.cosmosId);
      nextCosmosId = null;
      invalidateSongsCache();
    }
  } catch (err) {
    console.error("Cosmos sync on song update failed:", err);
  }

  const updated = updateUserSong(songId, req.user.id, {
    cosmosId: nextCosmosId,
    visibility: nextVisibility,
    title,
    artist,
    keyName: key,
    youtubeUrl,
    sections,
    lyrics,
  });

  return res.json(updated);
});

app.delete("/api/user/songs/:id", requireAuth, async (req, res) => {
  const songId = Number.parseInt(req.params.id, 10);
  const deleted = deleteUserSong(songId, req.user.id);
  if (!deleted) {
    return res.status(404).json({ error: "Cântarea nu a fost găsită." });
  }

  if (deleted.cosmosId) {
    try {
      await deletePublicSongFromCosmos(deleted.cosmosId);
      invalidateSongsCache();
    } catch (err) {
      console.error("Cosmos delete failed:", err);
    }
  }

  return res.json({ deleted: true, id: songId });
});

// Serve static website files when running on Oracle VM
if (process.env.SERVE_STATIC !== "false") {
  app.use(express.static(ROOT_DIR, { extensions: ["html"] }));
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
