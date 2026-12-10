import { CosmosClient } from "@azure/cosmos";
import path from "node:path";
process.loadEnvFile(path.resolve(import.meta.dirname, "../.env"));

const endpoint = process.env.COSMOS_ENDPOINT || "http://localhost:8081";
const key = process.env.COSMOS_KEY || "C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMBIZnqyMsEcaGQy67XIw/Jw==";
const client = new CosmosClient({ endpoint, key });
const VECTOR_DIM = 384;

function makeFakeVector(seed = 0) {
  return Array.from({ length: VECTOR_DIM }, (_, i) => {
    const val = Math.sin(i * 0.1 + seed) * 0.05;
    return Number(val.toFixed(6));
  });
}

const vectorEmbeddingPolicy = {
  vectorEmbeddings: [
    {
      path: "/v",
      dataType: "float32",
      distanceFunction: "cosine",
      dimensions: VECTOR_DIM,
    },
  ],
};

const fullTextPolicy = {
  defaultLanguage: "en-US",
  fullTextPaths: [
    {
      path: "/text",
      language: "en-US",
    },
  ],
};

const indexingPolicy = {
  includedPaths: [
    { path: "/*" },
    { path: "/v/*", indexes: [] },
  ],
  excludedPaths: [
    { path: "/_etag/?" },
  ],
  vectorIndexes: [
    {
      path: "/v",
      type: "diskANN",
    },
  ],
  fullTextIndexes: [
    {
      path: "/text",
    },
  ],
};

async function run() {
  console.log("Connecting to Cosmos emulator:", endpoint);

  const { database } = await client.databases.createIfNotExists({
    id: "chords_db",
  });
  console.log("Database ready:", database.id);

  for (const containerId of ["nodes", "edges"]) {
    const { container } = await database.containers.createIfNotExists({
      id: containerId,
      partitionKey: {
        paths: ["/id"],
        kind: "Hash",
      },
      vectorEmbeddingPolicy,
      fullTextPolicy,
      indexingPolicy,
    });
    console.log("Container ready:", container.id);
  }

  const nodesContainer = database.container("nodes");

  const docs = [
    {
      id: "test-node-1",
      text: "Andalusian cadence descending minor progression in A minor with phrygian dominant feel",
      v: makeFakeVector(1),
    },
    {
      id: "test-node-2",
      text: "Pop worship progression starting on tonic chord with major fourth and fifth",
      v: makeFakeVector(2),
    },
  ];

  for (const doc of docs) {
    await nodesContainer.items.upsert(doc);
  }
  console.log("Upserted 2 test documents into `nodes`.");

  const queryVector = makeFakeVector(1);
  const querySpec = {
    query: `
      SELECT TOP 5 c.id, c.text
      FROM c
      ORDER BY RANK RRF(
        VectorDistance(c.v, @vec),
        FullTextScore(c.text, "andalusian", "cadence")
      )
    `,
    parameters: [
      { name: "@vec", value: queryVector },
    ],
  };

  const { resources } = await nodesContainer.items.query(querySpec).fetchAll();
  console.log("RRF query results:", JSON.stringify(resources, null, 2));
}

run().catch((err) => {
  console.error("Cosmos test failed:", err);
  process.exit(1);
});
