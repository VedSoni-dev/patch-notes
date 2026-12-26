import { defineConfig } from "vite";

export default defineConfig({
  appType: "mpa",
  build: { target: "es2022", rollupOptions: { input: { index: "index.html", play: "play.html" } } },
});
