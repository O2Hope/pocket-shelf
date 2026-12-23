import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 1420,
    strictPort: true,
    // Tauri handles Rust reloads. Cargo locks build outputs while linking.
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
