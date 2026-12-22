import type { Metadata } from "next";
import { absUrl } from "../_lib/site";

export const metadata: Metadata = {
  title: "Contact us",
  description: "How to reach the Uniplanr team.",
  alternates: { canonical: absUrl("/contact") },
};

export default function Page() {
  return (
    <section className="mx-auto max-w-3xl px-6 pb-20 pt-16">
      <h1 className="font-display text-4xl font-bold tracking-tight">Contact us</h1>
      <div className="mt-6 space-y-4 text-lg text-muted">
        <p>Questions about a programme, your plan or your account? Email us at <a className="font-medium text-ink underline" href="mailto:info@uniplanr.com">info@uniplanr.com</a>.</p>
        <p>You can also <a className="font-medium text-ink underline" href="/start">ask Uniplanr</a>, which answers most admissions questions straight away.</p>
      </div>
    </section>
  );
}
