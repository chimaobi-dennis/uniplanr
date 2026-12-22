export async function register() {
  // Skip during `next build` (no secrets, no database) and outside the Node runtime.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startServer } = await import("@/composition");
  await startServer();
}
