/**
 * ObjectStorage on Supabase Storage (private bucket, signed URLs), via the Storage REST API, so no extra dependency.
 * The service-role key comes from the caller (read from env at composition time, never from a file) and is only ever sent
 * as a bearer header to SUPABASE_URL. Bytes are not logged. Tests inject `fetch`.
 */
import type { ObjectStorage } from "./ports";

export interface SupabaseStorageConfig {
  url: string; serviceRoleKey: string; bucket?: string; fetch?: typeof fetch;
}

export function createSupabaseStorage(cfg: SupabaseStorageConfig): ObjectStorage {
  const base = cfg.url.replace(/\/+$/, "") + "/storage/v1";
  const bucket = cfg.bucket ?? "documents";
  const f = cfg.fetch ?? fetch;
  const headers = (extra?: Record<string, string>) => ({ Authorization: `Bearer ${cfg.serviceRoleKey}`, apikey: cfg.serviceRoleKey, ...extra });
  const path = (key: string) => key.split("/").map(encodeURIComponent).join("/");
  const fail = async (what: string, r: Response) => { throw new Error(`documents storage: ${what} failed (${r.status})`); };

  return {
    async put(key, bytes, mime) {
      const r = await f(`${base}/object/${bucket}/${path(key)}`, { method: "POST", headers: headers({ "Content-Type": mime, "x-upsert": "true" }), body: bytes as unknown as BodyInit });
      if (!r.ok) await fail("put", r);
    },
    async get(key) {
      const r = await f(`${base}/object/${bucket}/${path(key)}`, { headers: headers() });
      if (r.status === 404 || r.status === 400) return null;
      if (!r.ok) await fail("get", r);
      return new Uint8Array(await r.arrayBuffer());
    },
    async delete(key) {
      const r = await f(`${base}/object/${bucket}/${path(key)}`, { method: "DELETE", headers: headers() });
      if (!r.ok && r.status !== 404) await fail("delete", r);
    },
    async signedDownloadUrl(key, { ttlSeconds, filename }) {
      const r = await f(`${base}/object/sign/${bucket}/${path(key)}`, { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify({ expiresIn: ttlSeconds }) });
      if (!r.ok) await fail("sign", r);
      const { signedURL } = (await r.json()) as { signedURL: string };
      return `${base}${signedURL}${signedURL.includes("?") ? "&" : "?"}download=${encodeURIComponent(filename)}`;
    },
    async signedUploadUrl(key) {
      // Supabase fixes the signed-upload lifetime (2 h); size and MIME are enforced by the bucket's own limits and by the post-upload scan.
      const r = await f(`${base}/object/upload/sign/${bucket}/${path(key)}`, { method: "POST", headers: headers({ "x-upsert": "true" }) });
      if (!r.ok) await fail("sign upload", r);
      const { url } = (await r.json()) as { url: string };
      return `${base}${url}`;
    },
  };
}
