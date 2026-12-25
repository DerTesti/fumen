/* error-log.ts: what went wrong lately, kept in memory only. Feedback can take it along (views/feedback.ts),
 * where it's shown before it's sent. */
const KEEP = 12;
const lines: string[] = [];

/** Without what names the person: their Windows or home folder, and anything that looks like a key. */
export function tidy(s: string): string {
  return s
    .replace(/([a-z]:[\\/]+users[\\/]+)[^\\/:*?"<>|\r\n]+/gi, "$1~")
    .replace(/(\/(?:home|Users)\/)[^/\s:]+/g, "$1~")
    .replace(/\b(bearer\s+|(?:token|code|key|password|secret)["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi, "$1…")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

const said = (v: unknown): string => {
  if (v instanceof Error) return v.message;
  if (typeof v !== "object" || v === null) return String(v);
  const message = (v as { message?: unknown }).message;
  if (typeof message === "string") return message;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
};

function note(parts: unknown[]): void {
  const text = tidy(parts.map(said).join(" "));
  if (!text) return;
  // the same thing again and again is one line
  if (lines.at(-1)?.slice(9) === text) lines.pop();
  lines.push(`${new Date().toTimeString().slice(0, 8)} ${text}`);
  if (lines.length > KEEP) lines.shift();
}

export const recentErrors = (): string[] => [...lines];

/** From the start on: what the console is told, and what nobody caught. */
export function initErrorLog(): void {
  for (const kind of ["warn", "error"] as const) {
    const log = console[kind].bind(console);
    console[kind] = (...a: unknown[]) => {
      log(...a);
      note(a);
    };
  }
  addEventListener("error", (e) => note([e.message, e.filename ? `(${e.filename.split("/").pop()}:${e.lineno})` : ""]));
  addEventListener("unhandledrejection", (e) => note(["unhandled:", e.reason]));
}
