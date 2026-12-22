import type { ModuleDeps } from "@/server/ports";
import { createPrismaStudentPort, type StudentDb } from "./prisma-store";
import { memoryPort, setStudentPort } from "./store";

/**
 * Wires the student workspace to persistence. Called once from `apis()` with the container's deps.
 * `deps.db` null (memory mode / tests) keeps the in-memory fake; otherwise state is stored in schema `uniplanr`.
 */
export function configureStudent(deps: Pick<ModuleDeps, "db" | "now">): void {
  setStudentPort(deps.db ? createPrismaStudentPort(deps.db as StudentDb, deps.now) : memoryPort);
}
