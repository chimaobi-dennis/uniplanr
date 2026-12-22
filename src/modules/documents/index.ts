import { selectModule } from "../_shared/select";
import { createDocumentsFake } from "./fake";
import { createDocumentsReal } from "./real";
export type { DocumentsApi } from "./api";
export { createDocumentsFake } from "./fake";

export const getDocuments = selectModule("documents", { fake: () => createDocumentsFake(), real: createDocumentsReal });
