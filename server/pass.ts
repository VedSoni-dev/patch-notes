// Makes, tops up and checks prepaid passes. The code itself is kept in this Mac's Keychain.
//   npm run pass -- new duo 20     npm run pass -- add duo 10     npm run pass -- show duo
import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { passId, pot, topUp } from "./passes.ts";

const [what = "", name = "", amount] = process.argv.slice(2);
const dollars = Number(amount);
const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};
if (!/^[a-z0-9-]{1,30}$/.test(name) || !["new", "add", "show"].includes(what)) stop("Use: new <name> <dollars>, add <name> <dollars>, or show <name>");
if (what !== "show" && !(dollars > 0 && dollars <= 100)) stop("Give an amount up to 100 dollars.");
const item = ["-s", "patch-notes", "-a", `pass-${name}`];
let code = "";
try {
  code = execFileSync("security", ["find-generic-password", ...item, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {
  /* Not made yet. */
}
if (what === "new") {
  if (code) stop("There's already a pass with that name. Use add to top it up.");
  const letters = "abcdefghijkmnpqrstuvwxyz23456789";
  code = `pass-${Array.from({ length: 24 }, () => letters[randomInt(letters.length)]).join("")}`;
  execFileSync("security", ["add-generic-password", ...item, "-w", code]);
}
const id = passId(code) || stop("No pass with that name, or the storage token is missing.");
if (what !== "show") await topUp(id, dollars);
const p = await pot(id);
console.log(p ? `${name}: $${p.left.toFixed(2)} left of $${p.put.toFixed(2)}` : `${name}: empty`);
console.log(`${process.env.PASS_SITE ?? "https://patch-notes-duo.vercel.app"}/play#code=${code}`);
