import fs from "node:fs";
import path from "node:path";
import { CosmosClient } from "@azure/cosmos";

const endpoint = (process.env.COSMOS_ENDPOINT || "").trim();
const key = (process.env.COSMOS_KEY || "").trim();
const databaseId = (process.env.COSMOS_DATABASE || "chords_db").trim();
const containerId = (process.env.COSMOS_NODES_CONTAINER || "nodes").trim();

if (!endpoint || !key) {
  console.error("Missing COSMOS_ENDPOINT or COSMOS_KEY; writing empty songs.json.");
  fs.writeFileSync(path.resolve(process.cwd(), "songs.json"), "[]\n", "utf-8");
  process.exit(0);
}

const client = new CosmosClient({ endpoint, key });
const container = client.database(databaseId).container(containerId);

const { resources } = await container.items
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

const outPath = path.resolve(process.cwd(), "songs.json");
fs.writeFileSync(outPath, JSON.stringify(resources, null, 2) + "\n", "utf-8");
console.log(`Exported ${resources.length} songs to ${outPath}`);
