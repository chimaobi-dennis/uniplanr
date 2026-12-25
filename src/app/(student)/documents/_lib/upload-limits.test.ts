import { describe, expect, it } from "vitest";
import { MAX_DIRECT_UPLOAD_BYTES, MAX_INLINE_UPLOAD_BYTES, parseTarget, progressText, uploadMime, uploadRoute } from "./upload-limits";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

describe("upload routing by size", () => {
  it("sends up to 4 MB inline, up to 50 MB direct, and refuses the rest", () => {
    expect(uploadRoute(0)).toBe("empty");
    expect(uploadRoute(Number.NaN)).toBe("empty");
    expect(uploadRoute(1)).toBe("inline");
    expect(uploadRoute(MAX_INLINE_UPLOAD_BYTES)).toBe("inline");
    expect(uploadRoute(MAX_INLINE_UPLOAD_BYTES + 1)).toBe("direct");
    expect(uploadRoute(MAX_DIRECT_UPLOAD_BYTES)).toBe("direct");
    expect(uploadRoute(MAX_DIRECT_UPLOAD_BYTES + 1)).toBe("too_large");
  });
});

describe("content type for a direct upload", () => {
  it("goes by extension, tolerates a missing browser type, and refuses other kinds or a mismatch", () => {
    expect(uploadMime("Transcript.PDF", "")).toBe("application/pdf");
    expect(uploadMime("cv.docx", DOCX)).toBe(DOCX);
    expect(uploadMime("scan.JPG", "image/jpeg")).toBe("image/jpeg");
    expect(uploadMime("scan.png", "application/octet-stream")).toBe("image/png");
    expect(uploadMime("noextension", "application/pdf")).toBe("application/pdf");
    expect(uploadMime("virus.exe", "application/x-msdownload")).toBeNull();
    expect(uploadMime("page.html", "text/html")).toBeNull();
    expect(uploadMime("photo.png", "application/pdf")).toBeNull();
  });
});

describe("target field", () => {
  it("accepts the two target kinds and nothing else", () => {
    expect(parseTarget("program_edition:ed_1")).toEqual({ type: "program_edition", id: "ed_1" });
    expect(parseTarget("scholarship_edition:a:b")).toEqual({ type: "scholarship_edition", id: "a:b" });
    for (const bad of ["", "program_edition:", "user:1", null, undefined, 3, { type: "program_edition", id: "x" }]) expect(parseTarget(bad)).toBeUndefined();
  });
});

describe("progress text", () => {
  it("shows megabytes and a floored percentage, clamped to the total", () => {
    const mb = 1024 * 1024;
    expect(progressText(5 * mb, 20 * mb)).toBe("Uploading 5.0 of 20.0 MB (25%)");
    expect(progressText(19.99 * mb, 20 * mb)).toContain("(99%)");
    expect(progressText(30 * mb, 20 * mb)).toBe("Uploading 20.0 of 20.0 MB (100%)");
    expect(progressText(1, 0)).toBe("Uploading…");
  });
});
