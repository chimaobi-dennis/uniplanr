// @vitest-environment node
import { describe, expect, it } from "vitest";
import { dataUrlToBlob } from "./download";

describe("dataUrlToBlob", () => {
  it("decodes the base64 JSON that account export returns, including non-ASCII text", async () => {
    const json = JSON.stringify({ account: { name: "Chimaobi Ñ ✓" }, chat: { messages: ["hi"] } }, null, 2);
    const url = `data:application/json;charset=utf-8;base64,${Buffer.from(json).toString("base64")}`;
    const blob = dataUrlToBlob(url);
    expect(blob.type).toBe("application/json");
    expect(await blob.text()).toBe(json);
  });
  it("handles percent-encoded data URLs and rejects anything else", async () => {
    expect(await dataUrlToBlob("data:text/plain,hello%20world").text()).toBe("hello world");
    expect(() => dataUrlToBlob("https://example.com/x")).toThrow();
  });
});
