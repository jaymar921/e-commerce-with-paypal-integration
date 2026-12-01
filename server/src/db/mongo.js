import { MongoClient } from "mongodb";
import env from "../config/env.js";

/**
 * One MongoClient per process.
 *
 * On Vercel a warm function instance is reused between requests, so the
 * client is kept on globalThis and every request after the first skips the
 * TLS handshake. The promise is cached rather than the client so two
 * requests arriving together during a cold start share one connect.
 */

const CACHE_KEY = Symbol.for("storefront.mongo");

function cache() {
  globalThis[CACHE_KEY] ??= { promise: null, client: null };
  return globalThis[CACHE_KEY];
}

export function isConfigured() {
  return env.mongo.configured;
}

export async function getClient() {
  if (!env.mongo.configured) {
    throw new Error("MONGODB_URI is not set");
  }

  const state = cache();
  if (state.client) return state.client;

  state.promise ??= new MongoClient(env.mongo.uri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 8_000,
    appName: "storefront",
  })
    .connect()
    .then((client) => {
      state.client = client;
      return client;
    })
    .catch((error) => {
      // Let the next request try again instead of caching the failure forever.
      state.promise = null;
      throw error;
    });

  return state.promise;
}

export async function getDb() {
  const client = await getClient();
  return client.db(env.mongo.dbName);
}

export async function closeClient() {
  const state = cache();
  if (state.client) await state.client.close();
  state.client = null;
  state.promise = null;
}
