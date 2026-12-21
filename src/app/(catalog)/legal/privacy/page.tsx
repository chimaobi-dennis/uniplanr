import type { Metadata } from "next";
import { absUrl } from "../../_lib/site";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "How Uniplanr handles your personal data.",
  alternates: { canonical: absUrl("/legal/privacy") },
};

export default function Page() {
  return (
    <section className="mx-auto max-w-3xl px-6 pb-20 pt-16">
      <h1 className="font-display text-4xl font-bold tracking-tight">Privacy policy</h1>
      <div className="mt-6 space-y-4 text-lg text-muted">
        <p><strong className="text-ink">Draft pending legal review.</strong> The final policy text is supplied by the Uniplanr owner; the previous site had no published text to carry over.</p>
        <p>Questions about your data: <a className="font-medium text-ink underline" href="mailto:info@uniplanr.com">info@uniplanr.com</a>.</p>
      </div>
    </section>
  );
}
