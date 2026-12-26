import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Der Entwurf wird als Webseite verschickt, E-Mail-Adressen haben darin nichts verloren.
const withoutEmails: Plugin = {
  name: "ohne-emails", enforce: "pre",
  transform: (code, id) => {
    if (!id.split("?")[0]!.endsWith("club.local.json")) return null;
    return JSON.stringify(JSON.parse(code), (key, value) => (key === "email" ? undefined : value));
  },
};

export default defineConfig({
  plugins: [react(), withoutEmails],
  base: "./",
  server: { proxy: { "/api": "http://localhost:8787" } },
});
