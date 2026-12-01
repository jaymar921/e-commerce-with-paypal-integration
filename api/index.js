import { createApp } from "../server/src/app.js";

/**
 * The Vercel entry point. vercel.json sends every /api/* request here, and
 * this hands it to the very same Express app the local server runs.
 */
export default createApp();
