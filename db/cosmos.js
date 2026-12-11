import { CosmosClient } from "@azure/cosmos";
import path from "node:path";

function loadEnvIfPresent() {
  try {
    process.loadEnvFile(path.resolve(import.meta.dirname, "../.env"));
  } catch (err) {
    if (err?.code !== "ENOENT") {
      throw err;
    }
  }
}

loadEnvIfPresent();

const DEFAULT_ENDPOINT = "http://localhost:8081";
const DEFAULT_KEY = "C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMBIZnqyMsEcaGQy67XIw/Jw==";
export const VECTOR_DIM = 384;
export const DATABASE_ID = "chords_db";
export const NODES_CONTAINER_ID = "nodes";
export const EDGES_CONTAINER_ID = "edges";

////////////////////////////////////////////////////////
/// Cautare vectoriala, RRF (Reciprocal Rank Fusion) ///
////////////////////////////////////////////////////////

export const vectorEmbeddingPolicy = {
  vectorEmbeddings: [
    {
      path: "/v",
      dataType: "float32",
      distanceFunction: "cosine",
      dimensions: VECTOR_DIM,
    },
  ],
};

export const fullTextPolicy = {
  defaultLanguage: "en-US",
  fullTextPaths: [
    {
      path: "/text",
      language: "en-US",
    },
  ],
};

export const indexingPolicy = {
  includedPaths: [
    { path: "/*" },
    { path: "/v/*", indexes: [] },
  ],
  excludedPaths: [
    { path: "/_etag/?" },
  ],
  /// Accelereaza cautarea vectoriala
  vectorIndexes: [
    {
      path: "/v",
      type: "diskANN",
    },
  ],
  /// Accelereaza cautarea full text
  fullTextIndexes: [
    {
      path: "/text",
    },
  ],
};

/////////////////
/// Singleton ///
/////////////////

let cachedClient = null;

export function getCosmosClient() {
  if (cachedClient) {
    return cachedClient;
  }

  const endpoint = process.env.COSMOS_ENDPOINT || DEFAULT_ENDPOINT;
  const key = process.env.COSMOS_KEY || DEFAULT_KEY;
  cachedClient = new CosmosClient({ endpoint, key });
  return cachedClient;
}

///////////////////////////////////////////
/// Initializare schema db + containere ///
///////////////////////////////////////////

export async function ensureCosmosSchema(client = getCosmosClient()) {
  const endpoint = process.env.COSMOS_ENDPOINT || DEFAULT_ENDPOINT;
  const isLocalEmulator = endpoint.includes("localhost") || endpoint.includes("127.0.0.1");
  const containerRu = Number.parseInt(process.env.COSMOS_CONTAINER_RU || "400", 10);

  const { database } = await client.databases.createIfNotExists({
    id: DATABASE_ID,
  });

  const nodesRequest = {
    id: NODES_CONTAINER_ID,
    partitionKey: {
      paths: ["/id"],
      kind: "Hash",
    },
    vectorEmbeddingPolicy,
    fullTextPolicy,
    indexingPolicy,
  };

  const edgesRequest = {
    id: EDGES_CONTAINER_ID,
    partitionKey: {
      paths: ["/id"],
      kind: "Hash",
    },
  };

  // Vector indexing requires dedicated container-level throughput (400 + 400 = 800 RU/s <= 1000 RU/s Free Tier)
  if (!isLocalEmulator && Number.isFinite(containerRu) && containerRu >= 400) {
    nodesRequest.throughput = containerRu;
    edgesRequest.throughput = containerRu;
  }

  const { container: nodesContainer } = await database.containers.createIfNotExists(nodesRequest);
  const { container: edgesContainer } = await database.containers.createIfNotExists(edgesRequest);

  return {
    client,
    database,
    nodesContainer,
    edgesContainer,
  };
}
