import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

// Claude Code reads CLAUDE.md at the start of every session. If it names a file, a command
// or a function that is gone, it misleads all of them, and nobody would see it.

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const all = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map((m) => m[1]))];

const rules = read("CLAUDE.md");
const quoted = all(rules, /`([^`\s]+)`/g);

const libCode = readdirSync(new URL("src/lib/", root))
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => read(`src/lib/${file}`))
  .join("\n");
const exported = all(libCode, /export (?:async )?function (\w+)/g);

describe("what CLAUDE.md names still exists", () => {
  it.each(quoted.filter((q) => q.includes("/")))("path %s", (path) => {
    expect(existsSync(new URL(path, root))).toBe(true);
  });

  it.each(quoted.filter((q) => q.endsWith("()")))("function %s", (name) => {
    expect(exported).toContain(name.slice(0, -2));
  });

  it.each(all(rules, /\bnpm (?:run )?([a-z:]+)/g))("command npm run %s", (name) => {
    expect(Object.keys(JSON.parse(read("package.json")).scripts)).toContain(name);
  });
});
