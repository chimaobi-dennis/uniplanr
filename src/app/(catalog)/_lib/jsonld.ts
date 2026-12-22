import type { ProgramEditionView } from "@/contracts";
import { absUrl } from "./site";

/** schema.org Course + CourseInstance JSON-LD for a programme page. Only facts we hold; no invented ratings. */
export function courseJsonLd(v: ProgramEditionView) {
  const { program: p, university: u, edition: e } = v;
  const tuition = e.tuition.tuitionTotal;
  return {
    "@context": "https://schema.org",
    "@type": "Course",
    name: p.name,
    description: p.editorial?.about ?? `${p.name} at ${u.name}${u.city ? `, ${u.city}` : ""}.`,
    url: absUrl(`/programs/${p.slug}`),
    inLanguage: p.language,
    provider: { "@type": "CollegeOrUniversity", name: u.name, ...(u.website ? { sameAs: u.website } : {}) },
    educationalLevel: p.level,
    ...(p.credits ? { numberOfCredits: p.credits } : {}),
    hasCourseInstance: {
      "@type": "CourseInstance",
      courseMode: "onsite",
      ...(p.durationMonths ? { courseWorkload: `P${p.durationMonths}M` } : {}),
      ...(tuition ? { offers: { "@type": "Offer", price: tuition.amountMinor / 100, priceCurrency: tuition.currency, category: "Tuition (non-EU/EEA)" } } : {}),
    },
  };
}

export function universityJsonLd(u: { name: string; slug: string; website?: string; city?: string; country: string }) {
  return {
    "@context": "https://schema.org",
    "@type": "CollegeOrUniversity",
    name: u.name,
    url: absUrl(`/universities/${u.slug}`),
    ...(u.website ? { sameAs: u.website } : {}),
    address: { "@type": "PostalAddress", ...(u.city ? { addressLocality: u.city } : {}), addressCountry: u.country },
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absUrl(it.path) })),
  };
}

/** JSON for a <script type="application/ld+json">; `<` escaped so content can never close the tag. */
export const ldString = (o: unknown): string => JSON.stringify(o).replace(/</g, "\\u003c");
