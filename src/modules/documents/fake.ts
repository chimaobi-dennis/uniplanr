import type { DocumentsApi } from "./api";
import { createTestKit } from "./testkit";

/** In-memory documents module with synthetic neighbours and a scripted offline writer. */
export function createDocumentsFake(): DocumentsApi { return createTestKit({ plan: "pro" }).api; }
