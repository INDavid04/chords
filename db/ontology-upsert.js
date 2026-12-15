import path from "node:path";
import { spawn } from "node:child_process";
import { ensureCosmosSchema } from "./cosmos.js";

const EMBED_SCRIPT_PATH = path.resolve(import.meta.dirname, "../mir/embed.py");
const PYTHON_BIN = process.env.PYTHON_BIN || "python3";

export function sanitizeCosmosId(id) {
  return String(id)
    .replace(/#/g, "sharp")
    .replace(/[/\\?\s]/g, "-");
}

export function slugify(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function extractYouTubeId(url) {
  if (!url) return null;
  const shortMatch = url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/);
  if (shortMatch) return shortMatch[1];
  const watchMatch = url.match(/[?&]v=([A-Za-z0-9_-]{6,})/);
  if (watchMatch) return watchMatch[1];
  return null;
}

export async function generateEmbeddingsBatch(items) {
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

export async function embedSingleText(text) {
  const vectors = await generateEmbeddingsBatch([{ id: "query", text }]);
  const vec = vectors.get("query");
  if (!vec) {
    throw new Error("Nu s-a putut genera vectorul pentru interogare.");
  }
  return vec;
}

/**
 * Build OWL 2 ABox JSON nodes and edges for a song.
 */
export function buildSongOntologyDocs(song, provenance) {
  const nodes = [];
  const edges = [];

  const sections = Array.isArray(song.sections) ? song.sections : [];
  const chordsSummary = sections.map((s) => `${s.section}: ${s.chords}`).join("\n");
  const fullText = [
    song.title,
    song.artist ? `Artist: ${song.artist}` : "",
    song.key ? `Tonalitate: ${song.key}` : "",
    chordsSummary ? `Acorduri:\n${chordsSummary}` : "",
    song.lyrics,
  ]
    .filter(Boolean)
    .join("\n");

  nodes.push({
    id: song.id,
    tip: "cantec",
    title: song.title,
    artist: song.artist || "",
    key: song.key || "",
    youtubeUrl: song.youtubeUrl || "",
    sections,
    lyrics: song.lyrics || "",
    text: fullText,
    createdAt: song.createdAt || new Date().toISOString(),
    provenance,
  });

  if (song.key) {
    const keyId = sanitizeCosmosId(`key:${song.key}`);
    nodes.push({
      id: keyId,
      tip: "tonalitate",
      label: song.key,
      text: `Tonalitatea ${song.key}`,
    });
    edges.push({
      id: sanitizeCosmosId(`edge:${song.id}:areTonalitate:${keyId}`),
      from: song.id,
      rel: "onto:areTonalitate",
      to: keyId,
      ...provenance,
    });
  }

  sections.forEach((sec, idx) => {
    const secId = sanitizeCosmosId(`sectiune:${song.id}:${idx + 1}`);
    nodes.push({
      id: secId,
      tip: "sectiune",
      songId: song.id,
      sectionType: sec.section,
      order: idx + 1,
      chords: sec.chords,
      text: `${song.title} | Sectiune ${sec.section}: ${sec.chords}`,
    });
    edges.push({
      id: sanitizeCosmosId(`edge:${song.id}:areSectiuni:${secId}`),
      from: song.id,
      rel: "onto:areSectiuni",
      to: secId,
      ...provenance,
    });
  });

  return { nodes, edges };
}

export async function upsertPublicSongToCosmos(songInput, authorEmail = "user") {
  const ytId = extractYouTubeId(songInput.youtubeUrl);
  const { nodesContainer, edgesContainer } = await ensureCosmosSchema();

  let cosmosId = songInput.cosmosId || null;

  // Deduplicate by YouTube ID so editing/re-adding with the same YouTube link overwrites the existing song
  if (!cosmosId && ytId) {
    const canonicalId = sanitizeCosmosId(`cantec:${ytId}`);
    const prefix = `${canonicalId}:`;
    const { resources: existingSongs } = await nodesContainer.items
      .query({
        query:
          "SELECT c.id FROM c WHERE c.tip = 'cantec' AND (c.id = @canonicalId OR STARTSWITH(c.id, @prefix) OR CONTAINS(c.youtubeUrl, @ytId))",
        parameters: [
          { name: "@canonicalId", value: canonicalId },
          { name: "@prefix", value: prefix },
          { name: "@ytId", value: ytId },
        ],
      })
      .fetchAll();

    if (existingSongs.length > 0) {
      cosmosId = existingSongs[0].id;
      // Clean up old sections & edges for any matching duplicates before re-upserting
      for (const dup of existingSongs) {
        await deletePublicSongFromCosmos(dup.id);
      }
    } else {
      cosmosId = canonicalId;
    }
  }

  if (!cosmosId) {
    cosmosId = sanitizeCosmosId(
      `cantec:${slugify(songInput.title) || "piesa"}-${songInput.id || Date.now()}`
    );
  }

  const provenance = {
    stare: "public-user",
    sursa: "user-submission",
    extractor: authorEmail,
    incredere: 0.9,
  };

  const { nodes, edges } = buildSongOntologyDocs(
    {
      id: cosmosId,
      title: songInput.title,
      artist: songInput.artist || "",
      key: songInput.key || "",
      youtubeUrl: songInput.youtubeUrl || "",
      sections: songInput.sections || [],
      lyrics: songInput.lyrics || "",
    },
    provenance
  );

  const vectorsById = await generateEmbeddingsBatch(nodes);
  for (const node of nodes) {
    node.v = vectorsById.get(node.id);
  }

  await Promise.all(nodes.map((doc) => nodesContainer.items.upsert(doc)));
  await Promise.all(edges.map((edge) => edgesContainer.items.upsert(edge)));

  return cosmosId;
}

export async function deletePublicSongFromCosmos(cosmosId) {
  if (!cosmosId) return;
  const { nodesContainer, edgesContainer } = await ensureCosmosSchema();

  const { resources: sectionNodes } = await nodesContainer.items
    .query({
      query: "SELECT c.id FROM c WHERE c.songId = @songId",
      parameters: [{ name: "@songId", value: cosmosId }],
    })
    .fetchAll();

  const { resources: songEdges } = await edgesContainer.items
    .query({
      query: "SELECT c.id FROM c WHERE c['from'] = @songId",
      parameters: [{ name: "@songId", value: cosmosId }],
    })
    .fetchAll();

  const deleteTasks = [
    nodesContainer.item(cosmosId, cosmosId).delete().catch(() => {}),
    ...sectionNodes.map((n) => nodesContainer.item(n.id, n.id).delete().catch(() => {})),
    ...songEdges.map((e) => edgesContainer.item(e.id, e.id).delete().catch(() => {})),
  ];

  await Promise.all(deleteTasks);
}

/**
 * Hybrid search using Cosmos DB RRF(VectorDistance, FullTextScore).
 */
export async function hybridSearchRRF(queryText, limit = 10) {
  const cleaned = String(queryText || "").trim();
  if (!cleaned) return [];

  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const queryVector = await embedSingleText(cleaned);

  // Extract safe alphanumeric tokens for FullTextScore
  const tokens = cleaned
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 6);

  const { nodesContainer } = await ensureCosmosSchema();

  let querySpec;
  if (tokens.length > 0) {
    const scoreArgs = tokens.map((_, idx) => `@tok${idx}`).join(", ");
    querySpec = {
      query: `
        SELECT TOP ${safeLimit}
          c.id, c.tip, c.title, c.artist, c.key, c.youtubeUrl, c.sections, c.lyrics, c.label, c.text
        FROM c
        WHERE c.tip = 'cantec'
        ORDER BY RANK RRF(
          VectorDistance(c.v, @vec),
          FullTextScore(c.text, ${scoreArgs})
        )
      `,
      parameters: [
        { name: "@vec", value: queryVector },
        ...tokens.map((tok, idx) => ({ name: `@tok${idx}`, value: tok })),
      ],
    };
  } else {
    querySpec = {
      query: `
        SELECT TOP ${safeLimit}
          c.id, c.tip, c.title, c.artist, c.key, c.youtubeUrl, c.sections, c.lyrics, c.label, c.text
        FROM c
        WHERE c.tip = 'cantec'
        ORDER BY VectorDistance(c.v, @vec)
      `,
      parameters: [{ name: "@vec", value: queryVector }],
    };
  }

  const { resources } = await nodesContainer.items.query(querySpec).fetchAll();
  return resources;
}
