import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/d3-") || id.includes("node_modules\\d3-")) {
            return "d3-vendor";
          }
          if (id.includes("node_modules/recharts") || id.includes("node_modules\\recharts")) {
            return "charts-vendor";
          }
          if (id.includes("node_modules/@tanstack") || id.includes("node_modules\\@tanstack")) {
            return "query-vendor";
          }
          if (id.includes("node_modules/lucide-react") || id.includes("node_modules\\lucide-react")) {
            return "icons-vendor";
          }
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules\\react\\") ||
            id.includes("node_modules\\react-dom\\")
          ) {
            return "react-vendor";
          }
        },
      },
    },
  },
});
