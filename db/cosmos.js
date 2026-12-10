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
  const { database } = await client.databases.createIfNotExists({
    id: DATABASE_ID,
  });

  const { container: nodesContainer } = await database.containers.createIfNotExists({
    id: NODES_CONTAINER_ID,
    partitionKey: {
      paths: ["/id"],
      kind: "Hash",
    },
    vectorEmbeddingPolicy,
    fullTextPolicy,
    indexingPolicy,
  });

  const { container: edgesContainer } = await database.containers.createIfNotExists({
    id: EDGES_CONTAINER_ID,
    partitionKey: {
      paths: ["/id"],
      kind: "Hash",
    },
  });

  return {
    client,
    database,
    nodesContainer,
    edgesContainer,
  };
}
