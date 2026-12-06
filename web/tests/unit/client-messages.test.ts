import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { mergeMessages, pickMessages, ROUTE_MESSAGES, SHARED_MESSAGES, type MessageRoute } from "@/i18n/client-messages";
import bg from "@/messages/bg.json";
import en from "@/messages/en.json";

const SRC = path.resolve(__dirname, "../../src");
const APP = path.join(SRC, "app/[locale]");

const PAGES: Record<MessageRoute, string> = {
  home: "(cached)/page.tsx",
  report: "(cached)/report/page.tsx",
  clientReport: "(cached)/report/[clientId]/page.tsx",
  population: "(cached)/population/page.tsx",
  method: "(cached)/method/page.tsx",
  about: "(cached)/about/page.tsx",
  scan: "(cached)/scan/page.tsx",
  staff: "(cached)/staff/page.tsx",
};

/** The source files a file pulls in, type-only imports left out. */
function imports(file: string): string[] {
  const found: string[] = [];
  for (const match of readFileSync(file, "utf8").matchAll(/^(import|export)(?! type)[^;]*?from\s+"([^"]+)"|import\(\s*"([^"]+)"\s*\)/gm)) {
    const from = match[2] ?? match[3]!;
    const base = from.startsWith("@/")
      ? path.join(SRC, from.slice(2))
      : from.startsWith(".")
        ? path.resolve(path.dirname(file), from)
        : null;
    const target = base && [base, `${base}.ts`, `${base}.tsx`].find((candidate) => /\.tsx?$/.test(candidate) && existsSync(candidate));
    if (target) {
      found.push(target);
    }
  }
  return found;
}

/** Namespaces read by the useTranslations calls in a file and everything it imports. */
function namespacesUsedBy(entry: string): string[] {
  const seen = new Set<string>();
  const queue = [entry];
  const namespaces = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);
    for (const match of readFileSync(file, "utf8").matchAll(/\b(?:useTranslations|useMessages)\(([^)]*)\)/g)) {
      if (!file.endsWith("merged-messages.tsx")) {
        // A call without a literal namespace cannot be checked, so it counts as missing.
        namespaces.add(/^"([^"]+)"$/.exec(match[1]!)?.[1] ?? `unchecked call in ${path.basename(file)}`);
      }
    }
    queue.push(...imports(file));
  }
  return [...namespaces];
}

const covered = (namespace: string, paths: readonly string[]) => paths.some((p) => namespace === p || namespace.startsWith(`${p}.`));

describe("messages sent to the browser", () => {
  it.each(Object.entries(PAGES))("%s gets every namespace its client components read", (route, file) => {
    const page = path.join(APP, file);
    const paths = [...SHARED_MESSAGES, ...ROUTE_MESSAGES[route as MessageRoute]];
    expect(namespacesUsedBy(page).filter((namespace) => !covered(namespace, paths))).toEqual([]);
    expect(readFileSync(page, "utf8")).toContain(`<RouteMessages route="${route}">`);
  });

  it("gives the page of a link that names a scan the same messages as the report", () => {
    const page = path.join(APP, "(per-request)/report/[clientId]/scan/[scanId]/page.tsx");
    const paths = [...SHARED_MESSAGES, ...ROUTE_MESSAGES.clientReport];
    expect(namespacesUsedBy(page).filter((namespace) => !covered(namespace, paths))).toEqual([]);
    expect(readFileSync(page, "utf8")).toContain('<RouteMessages route="clientReport">');
  });

  it("covers the layouts and the error boundary with the shared namespaces", () => {
    for (const file of ["layout.tsx", "error.tsx", "(cached)/layout.tsx", "(cached)/not-found.tsx", "(per-request)/layout.tsx"]) {
      expect(namespacesUsedBy(path.join(APP, file)).filter((namespace) => !covered(namespace, SHARED_MESSAGES))).toEqual([]);
    }
  });

  it("finds every listed namespace in both languages", () => {
    for (const messages of [en, bg]) {
      for (const paths of [SHARED_MESSAGES, ...Object.values(ROUTE_MESSAGES)]) {
        expect(() => pickMessages(messages, paths)).not.toThrow();
      }
    }
  });

  it("picks nested namespaces and merges them without touching the source", () => {
    const source = { a: { b: { c: "1" }, d: "2" }, e: "3" };
    const picked = pickMessages(source, ["a.b", "e"]);
    expect(picked).toEqual({ a: { b: { c: "1" } }, e: "3" });
    expect(mergeMessages(picked, pickMessages(source, ["a.d"]))).toEqual({ a: { b: { c: "1" }, d: "2" }, e: "3" });
    expect(source).toEqual({ a: { b: { c: "1" }, d: "2" }, e: "3" });
    expect(() => pickMessages(source, ["a.x"])).toThrow('No messages at "a.x"');
  });
});
