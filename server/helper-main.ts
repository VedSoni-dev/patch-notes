// Runs on a player's computer. Listens only to this machine, and only takes requests from the game's own site.
import { createServer } from "node:http";
import { api } from "./api.ts";

const port = Number(process.env.PORT ?? 5190);
createServer((req, res) => void api(req, res).catch((e) => (console.error(e), res.end())))
  .on("error", (e: NodeJS.ErrnoException) => {
    console.error(e.code === "EADDRINUSE" ? "Something is already using port 5190. It might be another copy of this helper." : e.message);
    process.exit(1);
  })
  .listen(port, "localhost", () => console.log("\n  PATCH NOTES helper is running. Go back to the game and press \"I've started it\".\n  Leave this window open while you play. Ctrl+C stops it.\n"));
