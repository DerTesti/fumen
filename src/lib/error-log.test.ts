import { describe, expect, it } from "vitest";
import { tidy } from "./error-log";

describe("what went wrong, as feedback takes it along", () => {
  it("leaves out who it is", () => {
    expect(tidy("no such file C:\\Users\\Jane Doe\\AppData\\osu\\client.realm")).toBe("no such file C:\\Users\\~\\AppData\\osu\\client.realm");
    expect(tidy("open c:/users/jane/x and /home/jane/.local/share")).toBe("open c:/users/~/x and /home/~/.local/share");
  });
  it("leaves out keys", () => {
    expect(tidy("GET /cb?code=abc123&state=1")).toBe("GET /cb?code=…&state=1");
    expect(tidy("Authorization: Bearer eyJ0.abc")).toBe("Authorization: Bearer …");
    expect(tidy('{"token":"abc"}')).toBe('{"token":"…"}');
  });
  it("is one short line", () => {
    expect(tidy(` a\n  b ${"x".repeat(900)}`)).toHaveLength(300);
  });
});
