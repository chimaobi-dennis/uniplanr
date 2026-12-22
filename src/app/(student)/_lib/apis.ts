import { getContainer } from "@/server/container";
import type { ModuleApis } from "@/server/ports";
import { configureStudent } from "./configure";

let configured: Promise<unknown> | undefined;

/** The composition container's module APIs (fake or real per MODULE_<NAME>), with student persistence configured once. */
export async function apis(): Promise<ModuleApis> {
  const c = await getContainer();
  configured ??= Promise.resolve(configureStudent(c.deps));
  await configured;
  return c.apis;
}
