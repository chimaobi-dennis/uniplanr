import { ProfilePatchSchema } from "@/contracts";
import { getAccounts } from "@/modules/accounts";

/** Test-only: POST {profile: ProfilePatch} writes a profile for the CURRENT session user (e2e cookie, login or guest). 404 outside E2E. */
export async function POST(req: Request) {
  if (!["1", "true"].includes(process.env.E2E_AUTH ?? "") || process.env.NODE_ENV === "production") return new Response(null, { status: 404 });
  const body = (await req.json().catch(() => null)) as { profile?: unknown } | null;
  const parsed = ProfilePatchSchema.safeParse(body?.profile);
  if (!parsed.success) return Response.json({ error: "invalid profile" }, { status: 400 });
  const accounts = getAccounts();
  const actor = await accounts.requireActor();
  const profile = await accounts.updateProfile(actor, parsed.data);
  return Response.json({ version: profile.version }, { status: 201 });
}
