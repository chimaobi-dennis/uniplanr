import { e2eSeedUser } from "@/modules/accounts";

/** Test-only: POST {email, password? | legacyHash?, roles?, name?, verified?, twoFactorSecret?}. 404 outside E2E. */
export async function POST(req: Request) {
  let body: unknown;
  try { body = await req.json(); } catch { body = undefined; }
  try {
    const user = await e2eSeedUser(body);
    return user ? Response.json(user, { status: 201 }) : new Response(null, { status: 404 });
  } catch {
    return Response.json({ error: "invalid body" }, { status: 400 });
  }
}
