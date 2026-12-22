"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, type FormState } from "@/components/ui/form-state";
import { requireStudent } from "../_lib/context";
import { apis } from "../_lib/apis";

const Input = z.object({
  plan: z.enum(["pro", "premium"]),
  period: z.enum(["monthly", "season_pass"]),
  country: z.string().regex(/^[A-Za-z]{2}$/).optional().or(z.literal("")),
  acceptTerms: z.literal("on", { error: "Accept the terms to continue" }),
});

/** Accept the current terms, then create the checkout at the provider and send the student there. Nothing is charged here. */
export async function startCheckout(_prev: FormState, fd: FormData): Promise<FormState> {
  const { userId } = await requireStudent("/upgrade");
  const parsed = Input.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0] ?? "plan")] = i.message;
    return failure(fd, { formError: "Check the form and try again.", fieldErrors });
  }
  const i = parsed.data;
  const billing = (await apis()).billing;
  const country = i.country ? i.country.toUpperCase() : undefined;
  if (!(await billing.paymentsAvailable(country ?? null))) return failure(fd, { formError: "Payments are not enabled yet. Nothing was charged." });
  let url: string;
  try {
    await billing.acceptTerms(userId, "checkout");
    url = (await billing.createCheckout(userId, i.plan, i.period, country)).redirectUrl;
  } catch (e) {
    const name = (e as { name?: string }).name;
    if (name === "PaymentTermsError") return failure(fd, { formError: "Accept the terms to continue." });
    if (name === "ProviderUnavailableError") return failure(fd, { formError: "Payments are not available right now. Nothing was charged. Please try again later." });
    return failure(fd, { formError: "We could not start the payment. Nothing was charged." });
  }
  redirect(url);
}
