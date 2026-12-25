/* start.ts — the window's first script: the design you picked (design.ts). The first time after the update to
 * 1.6 the old one comes first, for the new one to take its place (lib/unveil-state.ts). */
import { design } from "./design";
import { beginUnveil } from "./lib/unveil-state";

if (design() === "classic" || beginUnveil()) location.replace("/classic.html");
else void import("./main");
