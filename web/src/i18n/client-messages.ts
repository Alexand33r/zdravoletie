/**
 * Which messages travel to the browser. Server components read the whole
 * catalogue on the server; client components only get what is listed here:
 * the shared namespaces on every page, and each route's own on top.
 *
 * A client component that reads a new namespace needs it listed for every
 * route it appears on. tests/unit/client-messages.test.ts follows the imports
 * from each page and fails when one is missing.
 */

/** The header and the language switch, the error boundary and request errors. */
export const SHARED_MESSAGES = ["nav", "errors"] as const;

export const ROUTE_MESSAGES = {
  home: ["landing.hero", "groups"],
  report: ["report"],
  clientReport: ["report", "regions", "groups"],
  population: ["population", "report", "groups"],
  method: ["method"],
  about: ["about.explainer", "groups"],
  scan: ["scan", "report", "regions", "groups"],
  staff: ["staff", "scan", "report", "regions", "groups"],
} as const satisfies Record<string, readonly string[]>;

export type MessageRoute = keyof typeof ROUTE_MESSAGES;

export type MessageTree = { [key: string]: string | MessageTree };

/** The parts of a catalogue named by dotted paths, in the same shape. A path that is not there is an error. */
export function pickMessages(messages: MessageTree, paths: readonly string[]): MessageTree {
  const picked: MessageTree = {};
  for (const path of paths) {
    const keys = path.split(".");
    let source: string | MessageTree | undefined = messages;
    for (const key of keys) {
      source = typeof source === "object" ? source[key] : undefined;
    }
    if (source === undefined) {
      throw new Error(`No messages at "${path}"`);
    }
    mergeMessages(picked, keys.reduceRight<string | MessageTree>((value, key) => ({ [key]: value }), source) as MessageTree);
  }
  return picked;
}

/** Adds `extra` into `target`, namespace by namespace, without changing `extra`. */
export function mergeMessages(target: MessageTree, extra: MessageTree): MessageTree {
  for (const [key, value] of Object.entries(extra)) {
    const current = target[key];
    if (typeof value === "string") {
      target[key] = value;
    } else {
      target[key] = mergeMessages(typeof current === "object" ? { ...current } : {}, value);
    }
  }
  return target;
}
