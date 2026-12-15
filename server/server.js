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
  addSongToFirestoreList,
  createFirestoreSongList,
  deleteFirestoreSongList,
  deleteSongFromFirestoreList,
  findFirestoreSongByYoutubeId,
  getFirestoreMirCache,
  getFirestoreProgression,
  isFirestoreEnabled,
  listFirestoreProgressions,
  listFirestoreSongLists,
  upsertFirestoreMirCache,
  upsertFirestoreProgression,
} from "../db/firestore.js";
import { createAuthRouter, optionalAuth, requireAuth } from "./auth.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const app = express();
const PORT = Number.parseInt(process.env.PORT || "3000", 10);

const PYTHON_BIN = process.env.PYTHON_BIN || "python3";
const SCRIPT_PATH = path.resolve(__dirname, "../mir/analyze.py");

if (!isFirestoreEnabled()) {
  console.warn("WARNING: Firebase Firestore is not configured. User auth, lists, and MIR cache require Firestore.");
}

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
          "SELECT c.id, c.title, c.artist, c.key, c.youtubeUrl, c.sections, c.lyrics, c.createdAt, c._ts FROM c WHERE c.tip = 'cantec'",
      })
      .fetchAll();

    resources.sort((a, b) => {
      const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
      const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
      if (tb !== ta) return tb - ta;
      return (b._ts || 0) - (a._ts || 0);
    });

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

// Per-user progressions (MIR analyses — Firebase Firestore)
app.get("/api/analyses", requireAuth, async (req, res) => {
  try {
    const items = await listFirestoreProgressions(req.user.google_sub);
    return res.json(items);
  } catch (err) {
    console.error("Error listing analyses:", err);
    return res.status(500).json({ error: "Failed to load saved progressions" });
  }
});

app.get("/api/analyses/:videoId", requireAuth, async (req, res) => {
  const { videoId } = req.params;
  try {
    const existing = await getFirestoreProgression(req.user.google_sub, videoId);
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

function extractYouTubeVideoId(url) {
  if (!url) return null;
  const shortMatch = String(url).match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
  if (shortMatch) return shortMatch[1];
  const watchMatch = String(url).match(/[?&]v=([A-Za-z0-9_-]{6,})/);
  if (watchMatch) return watchMatch[1];
  return null;
}

function formatDurationSeconds(sec) {
  const total = Number.parseInt(sec, 10);
  if (!Number.isFinite(total) || total <= 0) return "";
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

app.post("/api/youtube-search", async (req, res) => {
  const { title, artist } = req.body || {};
  const searchQuery = [title, artist].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
  if (!searchQuery) {
    return res.status(400).json({ error: "Introdu titlul cântării." });
  }

  try {
    const { stdout } = await execFileAsync(
      "yt-dlp",
      ["--no-playlist", "--flat-playlist", "--no-warnings", "--dump-single-json", `ytsearch5:${searchQuery}`],
      { maxBuffer: 5 * 1024 * 1024, timeout: 30_000 }
    );
    const parsed = JSON.parse(stdout.trim());
    const entries = Array.isArray(parsed?.entries) ? parsed.entries : [];
    const results = entries
      .filter((e) => e && e.id)
      .slice(0, 5)
      .map((e) => ({
        id: e.id,
        title: e.title || searchQuery,
        url: `https://youtu.be/${e.id}`,
        thumbnail: `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`,
        channel: e.channel || e.uploader || "",
        duration: formatDurationSeconds(e.duration),
      }));

    return res.json({ results });
  } catch (err) {
    console.error("YouTube search error:", err);
    return res.status(500).json({ error: "Căutarea pe YouTube a eșuat." });
  }
});

app.post("/api/auto-complete", optionalAuth, async (req, res) => {
  const { title, artist, youtubeUrl } = req.body || {};
  let resolvedUrl = youtubeUrl ? String(youtubeUrl).trim() : "";

  try {
    if (!resolvedUrl) {
      const searchQuery = [title, artist].map((s) => String(s || "").trim()).filter(Boolean).join(" ");
      if (!searchQuery) {
        return res.status(400).json({ error: "Introdu link-ul YouTube sau titlul cântării." });
      }
      const { stdout: ytOut } = await execFileAsync(
        "yt-dlp",
        ["--no-playlist", "--no-warnings", "--print", "%(id)s", `ytsearch1:${searchQuery}`],
        { timeout: 30_000 }
      );
      const foundId = ytOut.trim().split(/\r?\n/)[0]?.trim();
      if (!foundId) {
        return res.status(404).json({ error: "Nu s-a găsit niciun videoclip YouTube pentru această cântare." });
      }
      resolvedUrl = `https://youtu.be/${foundId}`;
    }

    const videoId = extractYouTubeVideoId(resolvedUrl);

    // 1. Check user's Firestore lists if authenticated
    if (videoId && req.user?.google_sub && isFirestoreEnabled()) {
      const fsSong = await findFirestoreSongByYoutubeId(req.user.google_sub, videoId).catch(() => null);
      if (fsSong) {
        return res.json({
          foundInDb: true,
          source: "firestore",
          title: fsSong.title,
          artist: fsSong.artist,
          majorKey: fsSong.key,
          youtubeUrl: fsSong.youtubeUrl || resolvedUrl,
          sections: fsSong.sections,
          lyrics: fsSong.lyrics,
        });
      }
    }

    // 2. Check public songs in Azure Cosmos DB
    if (videoId) {
      const { nodesContainer } = await ensureCosmosSchema();
      const { resources: cosmosSongs } = await nodesContainer.items
        .query({
          query:
            "SELECT c.title, c.artist, c.key, c.youtubeUrl, c.sections, c.lyrics, c.createdAt, c._ts FROM c WHERE c.tip = 'cantec' AND CONTAINS(c.youtubeUrl, @ytId)",
          parameters: [{ name: "@ytId", value: videoId }],
        })
        .fetchAll();

      if (cosmosSongs.length > 0) {
        cosmosSongs.sort((a, b) => {
          const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
          if (tb !== ta) return tb - ta;
          return (b._ts || 0) - (a._ts || 0);
        });
        const cs = cosmosSongs[0];
        return res.json({
          foundInDb: true,
          source: "cosmos",
          title: cs.title || "",
          artist: cs.artist || "",
          majorKey: cs.key || "",
          youtubeUrl: cs.youtubeUrl || resolvedUrl,
          sections: Array.isArray(cs.sections) ? cs.sections : [],
          lyrics: cs.lyrics || "",
        });
      }
    }

    // 3. Fallback: MIR analysis via cache or mir/analyze.py
    let mirResult = null;
    if (videoId && isFirestoreEnabled()) {
      mirResult = await getFirestoreMirCache(videoId).catch(() => null);
    }

    if (!mirResult) {
      const { stdout } = await execFileAsync(PYTHON_BIN, [SCRIPT_PATH, resolvedUrl, "--json"], {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 240_000,
      });
      const parsed = JSON.parse(stdout.trim());
      mirResult = {
        videoId: videoId || resolvedUrl,
        key: parsed.key || "",
        progressionName: parsed.progressionName || "",
        progressionDegrees: Array.isArray(parsed.progressionDegrees) ? parsed.progressionDegrees : [],
      };
      if (videoId && isFirestoreEnabled()) {
        await upsertFirestoreMirCache({
          videoId,
          keyName: mirResult.key,
          progressionName: mirResult.progressionName,
          progressionDegrees: mirResult.progressionDegrees,
        }).catch(() => {});
      }
    }

    return res.json({
      majorKey: mirResult.key || "",
      youtubeUrl: resolvedUrl,
      progressionName: mirResult.progressionName || "",
      progressionDegrees: Array.isArray(mirResult.progressionDegrees) ? mirResult.progressionDegrees : [],
    });
  } catch (err) {
    console.error("Auto-complete MIR error:", err);
    return res.status(500).json({
      error: "Analiza MIR a eșuat.",
      details: formatAnalysisErrorDetails(err),
    });
  }
});

app.post("/api/analyses", requireAuth, async (req, res) => {
  const { videoId, url } = req.body || {};
  if (!videoId || !url) {
    return res.status(400).json({ error: "videoId and url are required" });
  }

  try {
    const existing = await getFirestoreProgression(req.user.google_sub, videoId);
    if (existing) {
      return res.json(existing);
    }

    let mirResult = await getFirestoreMirCache(videoId);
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
      await upsertFirestoreMirCache({
        videoId,
        keyName: mirResult.key,
        progressionName: mirResult.progressionName,
        progressionDegrees: mirResult.progressionDegrees,
      });
    }

    const saved = await upsertFirestoreProgression({
      googleSub: req.user.google_sub,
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
    const saved = await upsertFirestoreProgression({
      googleSub: req.user.google_sub,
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

// Per-user song lists in Firebase Firestore ("Listele tale")
app.get("/api/user/lists", requireAuth, async (req, res) => {
  try {
    const lists = await listFirestoreSongLists(req.user.google_sub);
    return res.json(lists);
  } catch (err) {
    console.error("Error listing user song lists:", err);
    return res.status(500).json({ error: "Nu s-au putut încărca listele." });
  }
});

app.post("/api/user/lists", requireAuth, async (req, res) => {
  const { name } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Numele listei este obligatoriu." });
  }
  try {
    const created = await createFirestoreSongList(req.user.google_sub, String(name).trim());
    return res.status(201).json(created);
  } catch (err) {
    console.error("Error creating list:", err);
    return res.status(500).json({ error: "Nu s-a putut crea lista." });
  }
});

app.post("/api/user/lists/:listId/songs", requireAuth, async (req, res) => {
  const { listId } = req.params;
  const { title, artist, key, youtubeUrl, sections, lyrics } = req.body || {};
  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: "Titlul cântării este obligatoriu." });
  }
  try {
    const added = await addSongToFirestoreList(req.user.google_sub, listId, {
      title,
      artist,
      key,
      youtubeUrl,
      sections,
      lyrics,
    });
    if (!added) {
      return res.status(404).json({ error: "Lista nu a fost găsită." });
    }
    return res.status(201).json(added);
  } catch (err) {
    console.error("Error adding song to list:", err);
    return res.status(500).json({ error: "Nu s-a putut adăuga cântarea în listă." });
  }
});

app.delete("/api/user/lists/:listId/songs/:songId", requireAuth, async (req, res) => {
  const { listId, songId } = req.params;
  try {
    const ok = await deleteSongFromFirestoreList(req.user.google_sub, listId, songId);
    if (!ok) {
      return res.status(404).json({ error: "Cântarea nu a fost găsită în listă." });
    }
    return res.json({ deleted: true, id: songId });
  } catch (err) {
    console.error("Error deleting song from list:", err);
    return res.status(500).json({ error: "Nu s-a putut șterge cântarea din listă." });
  }
});

app.delete("/api/user/lists/:listId", requireAuth, async (req, res) => {
  const { listId } = req.params;
  try {
    const ok = await deleteFirestoreSongList(req.user.google_sub, listId);
    if (!ok) {
      return res.status(404).json({ error: "Lista nu a fost găsită." });
    }
    return res.json({ deleted: true, id: listId });
  } catch (err) {
    console.error("Error deleting list:", err);
    return res.status(500).json({ error: "Nu s-a putut șterge lista." });
  }
});

// Public songs stored in Azure Cosmos DB (OWL 2 + RRF)
app.post("/api/public/songs", requireAuth, async (req, res) => {
  const { title, artist, key, youtubeUrl, sections, lyrics } = req.body || {};
  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: "Titlul cântării este obligatoriu." });
  }

  try {
    const songPayload = {
      title: String(title).trim(),
      artist: artist ? String(artist).trim() : "",
      key: key ? String(key).trim() : "",
      youtubeUrl: youtubeUrl ? String(youtubeUrl).trim() : "",
      sections: Array.isArray(sections) ? sections : [],
      lyrics: lyrics ? String(lyrics) : "",
    };
    const cosmosId = await upsertPublicSongToCosmos(songPayload, req.user.email);
    invalidateSongsCache();
    return res.status(201).json({ id: cosmosId, ...songPayload });
  } catch (err) {
    console.error("Cosmos public song upsert failed:", err);
    return res.status(500).json({ error: "Nu s-a putut salva cântarea publică în Cosmos DB." });
  }
});

app.delete("/api/public/songs/:cosmosId", requireAuth, async (req, res) => {
  try {
    await deletePublicSongFromCosmos(req.params.cosmosId);
    invalidateSongsCache();
    return res.json({ deleted: true, id: req.params.cosmosId });
  } catch (err) {
    console.error("Cosmos delete failed:", err);
    return res.status(500).json({ error: "Nu s-a putut șterge cântarea din Cosmos DB." });
  }
});

// Serve static website files when running on Oracle VM
if (process.env.SERVE_STATIC !== "false") {
  app.use(express.static(ROOT_DIR, { extensions: ["html"] }));
}

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});
