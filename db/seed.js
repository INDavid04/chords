import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { ensureCosmosSchema } from "./cosmos.js";

const __dirname = path.dirname(fileURLToPathSafe(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const TBOX_PATH = path.resolve(__dirname, "../ontology/tbox.json");
const INDEX_HTML_PATH = path.resolve(ROOT_DIR, "index.html");
const EMBED_SCRIPT_PATH = path.resolve(__dirname, "../mir/embed.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";
const PROVENANCE_MANUAL = {
  stare: "validat-uman",
  sursa: "index.html",
  extractor: "manual-catalog",
  incredere: 1.0,
};

function fileURLToPathSafe(url) {
  return new URL(url).pathname;
}

function parseCliArgs(argv) {
  const args = {
    limit: null,
    dryRun: false,
    skipTbox: false,
    skipSongs: false,
    noEmbed: false,
  };

  for (const arg of argv) {
    if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--skip-tbox") args.skipTbox = true;
    else if (arg === "--skip-songs") args.skipSongs = true;
    else if (arg === "--no-embed") args.noEmbed = true;
    else if (arg.startsWith("--limit=")) {
      const n = Number.parseInt(arg.slice("--limit=".length), 10);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`Invalid --limit value: ${arg}`);
      }
      args.limit = n;
    }
  }
  return args;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function htmlToCleanText(fragment) {
  const withNewlines = fragment.replace(/<br\s*\/?>/gi, "\n"); /// <br> devine \n
  const withoutTags = withNewlines.replace(/<[^>]+>/g, ""); /// sterge orice alt tag
  return decodeHtmlEntities(withoutTags)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function extractYouTubeId(url) {
  if (!url) return null;
  const shortMatch = url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
  if (shortMatch) return shortMatch[1];
  const watchMatch = url.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
  if (watchMatch) return watchMatch[1];
  return null;
}

function sanitizeCosmosId(id) {
  return String(id)
    .replace(/#/g, "sharp")
    .replace(/[/\\?\s]/g, "-");
}

function slugify(str) {
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function parseSongsFromHtml(html) {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
  const mainMatch = withoutComments.match(/<main[^>]*id=["']chords["'][^>]*>([\s\S]*?)<\/main>/i);
  if (!mainMatch) {
    throw new Error("Nu am gasit <main id=\"chords\"> in index.html");
  }

  const mainContent = mainMatch[1];
  const sectionRegex = /<section\b[^>]*>([\s\S]*?)<\/section>/gi;
  const songs = [];
  const usedIds = new Set();

  let match;
  let index = 0;
  while ((match = sectionRegex.exec(mainContent)) !== null) {
    index += 1;
    const block = match[1];

    const keyMatch = block.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i);
    const key = keyMatch ? htmlToCleanText(keyMatch[1]).toUpperCase() : "";

    const h2Match = block.match(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/i);
    const h2Attrs = h2Match ? h2Match[1] : "";
    const title = h2Match ? htmlToCleanText(h2Match[2]) : "";
    const ytMatch = h2Attrs.match(/data-youtube=["']([^"']*)["']/i);
    const youtubeUrl = ytMatch ? ytMatch[1].trim() : "";

    if (!title) {
      continue;
    }

    const chordsDivMatch = block.match(/<div\s+class=["']SongChords["'][^>]*>([\s\S]*?)<\/div>/i);
    const chordSections = [];
    if (chordsDivMatch) {
      const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
      let pMatch;
      while ((pMatch = pRegex.exec(chordsDivMatch[1])) !== null) {
        const pInner = pMatch[1];
        const spanMatch = pInner.match(/<span\b[^>]*>([\s\S]*?)<\/span>/i);
        const sectionLabel = spanMatch ? htmlToCleanText(spanMatch[1]).toUpperCase() : "S";
        const rest = spanMatch ? pInner.replace(spanMatch[0], "") : pInner;
        const chordsText = htmlToCleanText(rest);
        if (chordsText) {
          chordSections.push({ section: sectionLabel || "S", chords: chordsText });
        }
      }
    }

    const lyricsDivMatch = block.match(/<div\s+class=["']SongLyrics["'][^>]*>([\s\S]*?)<\/div>/i);
    const lyricsParagraphs = [];
    if (lyricsDivMatch) {
      const pRegex = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
      let pMatch;
      while ((pMatch = pRegex.exec(lyricsDivMatch[1])) !== null) {
        const text = htmlToCleanText(pMatch[1]);
        if (text) {
          lyricsParagraphs.push(text);
        }
      }
    }

    const ytId = extractYouTubeId(youtubeUrl);
    let baseId = sanitizeCosmosId(
      ytId ? `cantec:${ytId}` : `cantec:${slugify(title) || "piesa"}-${index}`
    );
    let songId = baseId;
    if (usedIds.has(songId)) {
      songId = `${baseId}-${index}`;
    }
    usedIds.add(songId);

    songs.push({
      id: songId,
      title,
      key,
      youtubeUrl,
      chordSections,
      lyrics: lyricsParagraphs.join("\n\n"),
    });
  }

  return songs;
}

async function generateEmbeddingsBatch(items) {
  if (items.length === 0) return new Map();

  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [EMBED_SCRIPT_PATH, "--batch"], {
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf-8");
    });
    child.on("error", (err) => {
      reject(new Error(`Nu s-a putut porni ${PYTHON_BIN}: ${err.message}`));
    });
    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`embed.py --batch a iesit cu cod ${code}:\n${stderr}`));
      }
      const map = new Map();
      for (const line of stdout.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const parsed = JSON.parse(trimmed);
        map.set(parsed.id, parsed.v);
      }
      resolve(map);
    });

    const payload = items.map((item) => JSON.stringify({ id: item.id, text: item.text })).join("\n") + "\n";
    child.stdin.write(payload);
    child.stdin.end();
  });
}

async function upsertInBatches(container, docs, label, batchSize = 10) {
  let done = 0;
  for (let i = 0; i < docs.length; i += batchSize) {
    const slice = docs.slice(i, i + batchSize);
    await Promise.all(slice.map((doc) => container.items.upsert(doc)));
    done += slice.length;
    if (done % 50 === 0 || done === docs.length) {
      console.log(`  [${label}] ${done}/${docs.length}`);
    }
  }
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  console.log("Seed config:", args);

  const nodesToUpsert = [];
  const edgesToUpsert = [];

  if (!args.skipTbox) {
    const tboxRaw = await fs.readFile(TBOX_PATH, "utf-8");
    const tbox = JSON.parse(tboxRaw);

    for (const item of [...tbox.classes, ...tbox.properties, ...tbox.progressions]) {
      nodesToUpsert.push({ ...item });
    }
    console.log(
      `TBox incarcat: ${tbox.classes.length} clase, ${tbox.properties.length} proprietati, ${tbox.progressions.length} progresii.`
    );
  }

  if (!args.skipSongs) {
    const html = await fs.readFile(INDEX_HTML_PATH, "utf-8");
    let songs = parseSongsFromHtml(html);
    console.log(`Cantari parsate din index.html: ${songs.length}`);

    if (args.limit !== null) {
      songs = songs.slice(0, args.limit);
      console.log(`Limitat la primele ${songs.length} cantari (--limit=${args.limit}).`);
    }

    const keysMap = new Map();

    for (const song of songs) {
      const chordsSummary = song.chordSections
        .map((s) => `${s.section}: ${s.chords}`)
        .join("\n");

      const fullText = [
        song.title,
        song.key ? `Tonalitate: ${song.key}` : "",
        chordsSummary ? `Acorduri:\n${chordsSummary}` : "",
        song.lyrics,
      ]
        .filter(Boolean)
        .join("\n");

      nodesToUpsert.push({
        id: song.id,
        tip: "cantec",
        title: song.title,
        key: song.key,
        youtubeUrl: song.youtubeUrl,
        sections: song.chordSections,
        lyrics: song.lyrics,
        text: fullText,
      });

      if (song.key) {
        const keyId = sanitizeCosmosId(`key:${song.key}`);
        if (!keysMap.has(keyId)) {
          keysMap.set(keyId, {
            id: keyId,
            tip: "tonalitate",
            label: song.key,
            text: `Tonalitatea ${song.key}`,
          });
        }
        edgesToUpsert.push({
          id: sanitizeCosmosId(`edge:${song.id}:areTonalitate:${keyId}`),
          from: song.id,
          rel: "onto:areTonalitate",
          to: keyId,
          ...PROVENANCE_MANUAL,
        });
      }

      song.chordSections.forEach((sec, idx) => {
        const secId = sanitizeCosmosId(`sectiune:${song.id}:${idx + 1}`);
        nodesToUpsert.push({
          id: secId,
          tip: "sectiune",
          songId: song.id,
          sectionType: sec.section,
          order: idx + 1,
          chords: sec.chords,
          text: `${song.title} | Sectiune ${sec.section}: ${sec.chords}`,
        });
        edgesToUpsert.push({
          id: sanitizeCosmosId(`edge:${song.id}:areSectiuni:${secId}`),
          from: song.id,
          rel: "onto:areSectiuni",
          to: secId,
          ...PROVENANCE_MANUAL,
        });
      });
    }

    for (const keyNode of keysMap.values()) {
      nodesToUpsert.push(keyNode);
    }
  }

  console.log(`Total pregatit: ${nodesToUpsert.length} noduri, ${edgesToUpsert.length} muchii.`);

  if (!args.noEmbed) {
    console.log(`Generez vectorii (384 dim) prin ${PYTHON_BIN} ...`);
    const vectorsById = await generateEmbeddingsBatch(nodesToUpsert);
    for (const node of nodesToUpsert) {
      const vec = vectorsById.get(node.id);
      if (!vec) {
        throw new Error(`Lipseste vectorul pentru nodul ${node.id}`);
      }
      node.v = vec;
    }
    console.log(`Vectori generati pentru ${vectorsById.size} noduri.`);
  }

  if (args.dryRun) {
    const sampleSong = nodesToUpsert.find((n) => n.tip === "cantec");
    console.log("Dry-run activ: nu scriu nimic in Cosmos DB.");
    if (sampleSong) {
      console.log("Exemplu nod cantec:", {
        id: sampleSong.id,
        title: sampleSong.title,
        key: sampleSong.key,
        sectionsCount: sampleSong.sections.length,
        vectorDim: sampleSong.v ? sampleSong.v.length : 0,
      });
    }
    return;
  }

  const { nodesContainer, edgesContainer } = await ensureCosmosSchema();
  console.log("Urc nodurile in Cosmos DB (`nodes`)...");
  await upsertInBatches(nodesContainer, nodesToUpsert, "nodes");

  console.log("Urc muchiile in Cosmos DB (`edges`)...");
  await upsertInBatches(edgesContainer, edgesToUpsert, "edges");

  console.log("Seed finalizat cu succes!");
}

main().catch((err) => {
  console.error("Seed esuat:", err);
  process.exit(1);
});
