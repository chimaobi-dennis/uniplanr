import type { Metadata } from "next";
import { absUrl } from "../_lib/site";

export const metadata: Metadata = {
  title: "Partner with Uniplanr",
  description: "Universities and education partners: how to work with Uniplanr.",
  alternates: { canonical: absUrl("/partnerships") },
};

export default function Page() {
  return (
    <section className="mx-auto max-w-3xl px-6 pb-20 pt-16">
      <h1 className="font-display text-4xl font-bold tracking-tight">Partner with Uniplanr</h1>
      <div className="mt-6 space-y-4 text-lg text-muted">
        <p>Uniplanr helps international students find the right programme and complete a correct, on-time application. We work with universities that want accurate, up-to-date programme information in front of well-prepared applicants.</p>
        <p>To become a partner or correct your programme data, write to <a className="font-medium text-ink underline" href="mailto:info@uniplanr.com">info@uniplanr.com</a>.</p>
      </div>
    </section>
  );
}
