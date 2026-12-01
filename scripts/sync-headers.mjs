#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { PAGE_HEADERS } from "../security-headers.js";

/**
 * Writes vercel.json from security-headers.js, so the CSP lives in one
 * place. Runs before every build. If the file it writes differs from the
 * committed one, the diff shows up in review like any other change.
 */

const root = resolve(import.meta.dirname, "..");
const target = resolve(root, "vercel.json");

const config = {
  $schema: "https://openapi.vercel.sh/vercel.json",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  functions: {
    // PayPal's capture and refund calls can take a few seconds each; 30 leaves room without letting a hung call run long.
    "api/index.js": { maxDuration: 30 },
  },
  rewrites: [
    { source: "/api/(.*)", destination: "/api" },
    // Static files are matched before rewrites, so this only catches page routes of the single page app.
    { source: "/((?!api/).*)", destination: "/index.html" },
  ],
  headers: [
    { source: "/(.*)", headers: PAGE_HEADERS },
    // Built assets have content hashes in their names, so they can be cached forever.
    { source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
  ],
};

const next = `${JSON.stringify(config, null, 2)}\n`;
let current = "";
try {
  current = readFileSync(target, "utf8");
} catch {
  // First run.
}
if (current !== next) {
  writeFileSync(target, next);
  console.log("vercel.json updated from security-headers.js");
}
