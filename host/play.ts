// One page, two jobs: running the game, or joining a friend who is.
import "@fontsource/jersey-15";
import "@fontsource/atkinson-hyperlegible";
import "@fontsource/atkinson-hyperlegible/700.css";
import "./style.css";
import { gate } from "./publik.ts";

await gate(document.querySelector<HTMLElement>("#ui")!);

if (new URLSearchParams(location.hash.slice(1)).has("join")) await import("./join.ts");
else await import("./main.ts");
