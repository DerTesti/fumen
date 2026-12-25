/* design.ts — the new design or the one from before 1.6 (classic/README.md). Both are in the app, as a page
 * each, and read the same settings and library; Settings, Appearance switches. */
const KEY = "fumen.design";

export type Design = "new" | "classic";

export function design(): Design {
  try {
    return localStorage.getItem(KEY) === "classic" ? "classic" : "new";
  } catch {
    return "new";
  }
}

/** From here on that one. The window starts again with it. */
export function switchDesign(to: Design): void {
  if (to === "classic") localStorage.setItem(KEY, to);
  else localStorage.removeItem(KEY);
  location.replace("/index.html");
}
