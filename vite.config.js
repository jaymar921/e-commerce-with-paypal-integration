import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { CONTENT_SECURITY_POLICY } from "./security-headers.js";

export default defineConfig({
  plugins: [react()],

  server: {
    /**
     * In production the pages and the API share an origin, because Vercel
     * serves /api/* from api/index.js next to the static build. This proxy
     * does the same locally, so the browser always calls a relative /api/...
     * and the session cookies stay same-site. Run both with: npm run dev:all
     */
    proxy: {
      "/api": { target: `http://localhost:${process.env.PORT || 4000}`, changeOrigin: false },
    },
  },

  // `npm run preview` serves the built site with the same policy Vercel will.
  preview: {
    headers: { "Content-Security-Policy": CONTENT_SECURITY_POLICY },
    proxy: {
      "/api": { target: `http://localhost:${process.env.PORT || 4000}`, changeOrigin: false },
    },
  },

  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 700,
  },
});
