/**
 * Client-only build config. Use for production/Docker builds.
 * No server import - avoids "Could not resolve ./server" in esbuild.
 */
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  base: process.env.VITE_BASE_URL || "/",
  // Netlify often sets NEXT_PUBLIC_SUPABASE_* — expose to client bundle alongside VITE_*
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  build: {
    outDir: "dist/spa",
    rollupOptions: {
      output: {
        // Match by package path: the object form pulled React into "ui" and made ui <-> router
        // import each other, which crashed the app on load ("reading 'exports'").
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "vendor";
          if (/[\\/]node_modules[\\/](react-router|react-router-dom|@remix-run[\\/]router)[\\/]/.test(id)) return "router";
          if (/[\\/]node_modules[\\/](@radix-ui|lucide-react)[\\/]/.test(id)) return "ui";
          return undefined;
        }
      }
    }
  },
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./client"),
      "@shared": path.resolve(__dirname, "./shared"),
    },
  },
});
