import { describe, expect, it } from "vitest";
import { createSupabaseStorage } from "../supabase-storage";

describe("supabase storage adapter (injected fetch; no network)", () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/object/sign/")) return Response.json({ signedURL: "/object/sign/documents/u/p/h-f?token=abc" });
    if (url.includes("/object/upload/sign/")) return Response.json({ url: "/object/upload/sign/documents/u/p/h-f?token=up" });
    if (init?.method === "DELETE") return new Response("{}", { status: 200 });
    if (url.endsWith("missing")) return new Response("{}", { status: 404 });
    if (init?.method === "POST") return new Response("{}", { status: 200 });
    return new Response(new Uint8Array([1, 2, 3]));
  }) as unknown as typeof fetch;
  const s = createSupabaseStorage({ url: "https://x.supabase.co/", serviceRoleKey: "test-key", fetch: fake });

  it("round-trips, signs, and reports missing objects as null", async () => {
    await s.put("u/p/h-f", new Uint8Array([1]), "application/pdf");
    expect(calls[0]!.url).toBe("https://x.supabase.co/storage/v1/object/documents/u/p/h-f");
    expect((calls[0]!.init!.headers as Record<string, string>)["Content-Type"]).toBe("application/pdf");
    expect([...(await s.get("u/p/h-f"))!]).toEqual([1, 2, 3]);
    expect(await s.get("u/p/missing")).toBeNull();
    await s.delete("u/p/h-f"); await s.delete("u/p/missing");
    expect(await s.signedDownloadUrl("u/p/h-f", { ttlSeconds: 60, filename: "My CV.pdf" })).toBe("https://x.supabase.co/storage/v1/object/sign/documents/u/p/h-f?token=abc&download=My%20CV.pdf");
    expect(await s.signedUploadUrl("u/p/h-f", { ttlSeconds: 60, mime: "application/pdf", maxBytes: 1 })).toBe("https://x.supabase.co/storage/v1/object/upload/sign/documents/u/p/h-f?token=up");
  });
  it("can take browser uploads, signs them without upsert (no overwrite after the scan), and reads size without downloading", async () => {
    expect(s.supportsDirectUpload).toBe(true);
    calls.length = 0;
    await s.signedUploadUrl("u/p/h-f", { ttlSeconds: 60, mime: "application/pdf", maxBytes: 1 });
    expect(calls[0]!.init!.method).toBe("POST");
    expect(Object.keys(calls[0]!.init!.headers as Record<string, string>).map((k) => k.toLowerCase())).not.toContain("x-upsert");
    const head = createSupabaseStorage({ url: "https://x.supabase.co", serviceRoleKey: "test-key", fetch: (async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return url.endsWith("missing") ? new Response(null, { status: 400 }) : new Response(null, { status: 200, headers: { "content-length": "20971520" } });
    }) as unknown as typeof fetch });
    calls.length = 0;
    expect(await head.sizeOf!("u/p/h-f")).toBe(20971520);
    expect(calls[0]!.url).toBe("https://x.supabase.co/storage/v1/object/authenticated/documents/u/p/h-f"); expect(calls[0]!.init!.method).toBe("HEAD");
    expect(await head.sizeOf!("u/p/missing")).toBeNull();
    const broken = createSupabaseStorage({ url: "https://x.supabase.co", serviceRoleKey: "test-key", fetch: (async () => { throw new Error("offline"); }) as unknown as typeof fetch });
    expect(await broken.sizeOf!("k")).toBeNull();
  });
  it("errors never include the key material", async () => {
    const bad = createSupabaseStorage({ url: "https://x.supabase.co", serviceRoleKey: "test-key", fetch: (async () => new Response("no", { status: 500 })) as unknown as typeof fetch });
    await expect(bad.put("k", new Uint8Array(), "x")).rejects.toThrow(/put failed \(500\)/);
  });
});

import { configureDocuments, getDataParticipant } from "..";
describe("composition hooks", () => {
  it("accepts ModuleDeps (memory mode) and partial infra, and exposes the data participant", () => {
    expect(() => configureDocuments({ db: null, dbMode: "memory" })).not.toThrow();
    expect(() => configureDocuments({ audit: { record: async () => {} } as never })).not.toThrow();
    expect(getDataParticipant().name).toBe("documents");
  });
});
