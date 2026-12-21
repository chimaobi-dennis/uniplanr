import type { DocumentCheckResult, DocumentContext, DocumentProject, DocumentTarget, DocumentVersion } from "@/contracts";
export interface DocumentsApi {
  /** Creates a DocumentProject for (target, type). Consuming a slot happens on first draft, not here. */
  startDocument(userId: string, target: DocumentTarget, docType: string): Promise<DocumentProject>;
  buildContext(projectId: string): Promise<DocumentContext>;
  /** 3-6 targeted questions; never invents experience. */
  interview(projectId: string, answers?: { question: string; answer: string }[]): Promise<{ questions: string[]; done: boolean }>;
  draft(projectId: string): Promise<DocumentVersion>;
  revise(projectId: string, instruction: string): Promise<DocumentVersion>;
  check(projectId: string): Promise<DocumentCheckResult>;
  exportDocument(projectId: string, format: "pdf" | "docx"): Promise<{ url: string }>;
  listProjects(userId: string): Promise<DocumentProject[]>;
  listVersions(projectId: string): Promise<DocumentVersion[]>;
}
