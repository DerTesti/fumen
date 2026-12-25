/* companion-start.ts — the same for the companion window. */
import { design } from "./design";

if (design() === "classic") location.replace("/classic-companion.html");
else void import("./companion");
