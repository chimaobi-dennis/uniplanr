import type { PortalAccessRecord, PortalAccessStore } from "@/lib/crypto";
import { bytes, isUuid, needUuid, text, type Db } from "./util";

const ORIGIN_IN = { student: "student_shared", advisor_handover: "advisor_created" } as const;

/** `applicationId` is the guide id (WS-A: portal_access.guide_id). Revoking deletes the row: the audit log keeps the history, not the value. */
export class PrismaPortalAccess implements PortalAccessStore {
  constructor(private db: Db) {}

  private map(r: Awaited<ReturnType<Db["portalAccess"]["findMany"]>>[number]): PortalAccessRecord {
    return {
      studentId: r.studentId, applicationId: r.guideId ?? "", ciphertext: text(r.ciphertext), sharedAt: r.createdAt, expiresAt: r.expiresAt,
      origin: r.source === "advisor_created" ? "advisor_handover" : "student", oneTime: r.oneTime, consentVersion: r.consentVersion ?? "",
    };
  }

  async get(studentId: string, applicationId: string) {
    if (!isUuid(studentId) || !isUuid(applicationId)) return null;
    const r = await this.db.portalAccess.findFirst({ where: { studentId, guideId: applicationId, revokedAt: null } });
    return r ? this.map(r) : null;
  }

  async put(rec: PortalAccessRecord) {
    const studentId = needUuid(rec.studentId, "studentId");
    const guideId = needUuid(rec.applicationId, "applicationId");
    const kid = (JSON.parse(rec.ciphertext) as { kid: string }).kid;
    const data = {
      ciphertext: bytes(rec.ciphertext), keyId: kid, expiresAt: rec.expiresAt, source: ORIGIN_IN[rec.origin], oneTime: rec.oneTime,
      consentVersion: rec.consentVersion, revokedAt: null,
    };
    const existing = await this.db.portalAccess.findFirst({ where: { studentId, guideId } });
    if (existing) await this.db.portalAccess.update({ where: { id: existing.id }, data });
    else await this.db.portalAccess.create({ data: { studentId, guideId, createdAt: rec.sharedAt, ...data } });
  }

  async delete(studentId: string, applicationId: string) {
    if (!isUuid(studentId) || !isUuid(applicationId)) return;
    await this.db.portalAccess.deleteMany({ where: { studentId, guideId: applicationId } });
  }

  async listAll() {
    return (await this.db.portalAccess.findMany({ where: { revokedAt: null } })).map((r) => this.map(r));
  }
}

/** The advisor currently assigned to the student, if any (vault reveal rule). */
export async function assignedAdvisorId(db: Db, studentId: string): Promise<string | null> {
  if (!isUuid(studentId)) return null;
  const a = await db.advisorAssignment.findFirst({ where: { studentId, status: "active", endedAt: null }, orderBy: { startedAt: "desc" } });
  return a?.advisorId ?? null;
}
