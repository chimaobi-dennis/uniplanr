import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface CacheEntry {
  output: unknown;
  costUsd: number;
}
export interface Cache {
  get(key: string): CacheEntry | undefined;
  set(key: string, v: CacheEntry): void;
}

export const hash = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);

export function fileCache(dir: string): Cache {
  mkdirSync(dir, { recursive: true });
  return {
    get(key) {
      const f = join(dir, `${key}.json`);
      if (!existsSync(f)) return undefined;
      try {
        return JSON.parse(readFileSync(f, "utf8")) as CacheEntry;
      } catch {
        return undefined;
      }
    },
    set(key, v) {
      writeFileSync(join(dir, `${key}.json`), JSON.stringify(v));
    },
  };
}

export const noCache: Cache = { get: () => undefined, set: () => {} };
