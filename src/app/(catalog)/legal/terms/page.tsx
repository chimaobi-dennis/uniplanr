import type { Metadata } from "next";
import { absUrl } from "../../_lib/site";

export const metadata: Metadata = {
  title: "Terms and conditions",
  description: "The terms for using Uniplanr.",
  alternates: { canonical: absUrl("/legal/terms") },
};

export default function Page() {
  return (
    <section className="mx-auto max-w-3xl px-6 pb-20 pt-16">
      <h1 className="font-display text-4xl font-bold tracking-tight">Terms and conditions</h1>
      <div className="mt-6 space-y-4 text-lg text-muted">
        <p><strong className="text-ink">Draft pending legal review.</strong> The final terms are supplied by the Uniplanr owner; the previous site had no published text to carry over.</p>
        <p>Questions: <a className="font-medium text-ink underline" href="mailto:info@uniplanr.com">info@uniplanr.com</a>.</p>
      </div>
    </section>
  );
}
