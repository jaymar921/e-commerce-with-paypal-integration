import env from "./config/env.js";
import { createApp } from "./app.js";
import { ensureIndexes } from "./db/collections.js";

/**
 * The API as a normal Node process: `npm run dev:api` locally, or `npm start`
 * on any host that runs a long lived server. Vercel uses api/index.js instead.
 */

const app = createApp();

app.listen(env.port, () => {
  console.log(`API listening on http://localhost:${env.port}`);
  if (!env.mongo.configured) {
    console.warn("MONGODB_URI is not set. Copy .env.example to .env and fill it in.");
    return;
  }
  ensureIndexes()
    .then(() => console.log(`Connected to MongoDB, database "${env.mongo.dbName}".`))
    .catch((error) => console.error("Could not reach MongoDB:", error.message));
});
