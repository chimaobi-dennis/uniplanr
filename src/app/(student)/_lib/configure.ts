import type { ModuleDeps } from "@/server/ports";
import { createPrismaStudentPort, type StudentDb } from "./prisma-store";
import { moduleMode } from "@/modules/_shared/select";
import { memoryPort, setStudentPort } from "./store";

/**
 * Wires the student workspace to persistence. Called once from `apis()` with the container's deps.
 * Prisma only when `MODULE_STUDENT`/`MODULE_ALL` resolves to real and `deps.db` is set; otherwise (fake mode, tests) keeps the in-memory fake; otherwise state is stored in schema `uniplanr`.
 */
export function configureStudent(deps: Pick<ModuleDeps, "db" | "now">): void {
  setStudentPort(deps.db && moduleMode("student") === "real" ? createPrismaStudentPort(deps.db as StudentDb, deps.now) : memoryPort);
}
