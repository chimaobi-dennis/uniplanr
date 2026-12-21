import type { DocumentProject, DocumentVersion } from "@/contracts";
import type { DocumentsApi } from "./api";

export function createDocumentsFake(): DocumentsApi {
  const projects = new Map<string, DocumentProject>();
  const versions = new Map<string, DocumentVersion[]>();
  const now = () => new Date().toISOString();
  const add = (projectId: string, body: string, by: DocumentVersion["createdBy"]): DocumentVersion => {
    const list = versions.get(projectId) ?? [];
    const v: DocumentVersion = { id: `${projectId}_v${list.length + 1}`, projectId, number: list.length + 1, body, wordCount: body.split(/\s+/).filter(Boolean).length, createdBy: by, createdAt: now() };
    versions.set(projectId, [...list, v]);
    return v;
  };
  return {
    async startDocument(userId, target, docType) {
      const p: DocumentProject = { id: `doc_${projects.size + 1}`, userId, target, docType, status: "interview", revisionsUsed: 0, currentVersionId: null, isAiGenerated: false, createdAt: now(), updatedAt: now() };
      projects.set(p.id, p);
      return p;
    },
    async buildContext(projectId) {
      const p = projects.get(projectId)!;
      return { version: "fake-1", target: p.target, docType: p.docType, requirement: { type: p.docType, required: true, aiAssistance: "allowed" }, targetFacts: { name: "Synthetic target", courses: [], selectionCriteria: [], guidanceQuotes: [] }, profileSummary: {}, matchReasons: [], knowledgeEntryIds: [], otherDocumentIds: [], storyBank: [] };
    },
    async interview() { return { questions: ["Why this programme?", "Describe a relevant project."], done: false }; },
    async draft(id) { const v = add(id, "Synthetic draft. [add your thesis result]", "ai"); const p = projects.get(id)!; projects.set(id, { ...p, status: "drafting", currentVersionId: v.id, isAiGenerated: true }); return v; },
    async revise(id, instruction) { return add(id, `Revised: ${instruction}`, "ai"); },
    async check(id) { const v = (versions.get(id) ?? []).at(-1); return { withinLimit: true, wordCount: v?.wordCount ?? 0, unverifiedProgramFacts: [], placeholders: ["[add your thesis result]"], criteria: [] }; },
    async exportDocument(id, format) { return { url: `https://example.test/${id}.${format}` }; },
    async listProjects(u) { return [...projects.values()].filter((p) => p.userId === u); },
    async listVersions(id) { return versions.get(id) ?? []; },
  };
}
