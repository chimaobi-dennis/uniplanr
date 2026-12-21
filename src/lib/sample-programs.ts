// Static sample data for the home page and /programs preview only. Replaced by database queries in Phase 2.
// The last four entries are invented placeholders (Example University) used to demo filtering.
export type SampleProgram = {
  university: string;
  title: string;
  field: string;
  city: string;
  duration: string;
  tuitionPerYear: string;
  documents: string[];
  match: number;
  slug: string;
  description: string;
};

export const samplePrograms: SampleProgram[] = [
  {
    university: "Linnaeus University",
    title: "Aquatic Ecology, Master Programme",
    field: "Biology",
    city: "Kalmar",
    duration: "2 years",
    tuitionPerYear: "SEK 87,500",
    documents: ["SOP", "CV", "Transcripts", "LOR", "TOEFL/IELTS"],
    match: 94,
    slug: "aquatic-ecology-linnaeus",
    description: "Study how marine and freshwater systems function and how to restore them. The programme combines field work, laboratory methods and ecological theory, and prepares you for research or environmental consultancy roles.",
  },
  {
    university: "Linnaeus University",
    title: "Business Process Control and Supply Chain Management",
    field: "Business Administration",
    city: "Växjö",
    duration: "2 years",
    tuitionPerYear: "SEK 77,000",
    documents: ["Transcripts", "TOEFL/IELTS", "Degree"],
    match: 88,
    slug: "supply-chain-linnaeus",
    description: "Focus on business process control and the frontiers of logistics and supply chain management. You work with real cases on planning, coordination and performance across global supply chains.",
  },
  {
    university: "Linnaeus University",
    title: "Chemistry, Master Programme",
    field: "Analytical Chemistry",
    city: "Kalmar",
    duration: "1 year",
    tuitionPerYear: "SEK 87,500",
    documents: ["SOP", "GMAT", "TOEFL/IELTS", "LOR"],
    match: 81,
    slug: "chemistry-1y-linnaeus",
    description: "A one-year master's in chemistry with a strong emphasis on analytical methods, combining advanced coursework with a research-oriented project.",
  },
  {
    university: "Linnaeus University",
    title: "Chemistry, Master Programme (120 credits)",
    field: "Biochemistry",
    city: "Kalmar",
    duration: "2 years",
    tuitionPerYear: "SEK 87,500",
    documents: ["SOP", "GMAT", "TOEFL/IELTS", "LOR", "Transcripts"],
    match: 79,
    slug: "chemistry-2y-linnaeus",
    description: "A two-year, 120-credit master's that builds a foundation for PhD studies or careers in biotechnology, chemical and pharmaceutical industries.",
  },
  {
    university: "Example University",
    title: "Data Science, Master Programme",
    field: "Computer Science",
    city: "Stockholm",
    duration: "2 years",
    tuitionPerYear: "SEK 120,000",
    documents: ["CV", "Transcripts", "TOEFL/IELTS"],
    match: 76,
    slug: "data-science-example",
    description: "Placeholder programme used to demonstrate filtering. Covers statistics, machine learning and data engineering with a capstone project.",
  },
  {
    university: "Example University",
    title: "Sustainable Urban Design, Master Programme",
    field: "Architecture",
    city: "Gothenburg",
    duration: "2 years",
    tuitionPerYear: "SEK 105,000",
    documents: ["Portfolio", "SOP", "Transcripts"],
    match: 72,
    slug: "urban-design-example",
    description: "Placeholder programme used to demonstrate filtering. Studio-based study of sustainable city design, mobility and public space.",
  },
  {
    university: "Example University",
    title: "Public Health, Master Programme",
    field: "Health Sciences",
    city: "Lund",
    duration: "1 year",
    tuitionPerYear: "SEK 98,000",
    documents: ["SOP", "LOR", "TOEFL/IELTS"],
    match: 68,
    slug: "public-health-example",
    description: "Placeholder programme used to demonstrate filtering. Covers epidemiology, health policy and global health practice.",
  },
  {
    university: "Example University",
    title: "International Relations, Master Programme",
    field: "Social Sciences",
    city: "Växjö",
    duration: "2 years",
    tuitionPerYear: "SEK 90,000",
    documents: ["SOP", "CV", "Transcripts"],
    match: 65,
    slug: "intl-relations-example",
    description: "Placeholder programme used to demonstrate filtering. Explores global politics, diplomacy and international institutions.",
  },
];

export function getSampleProgram(slug: string) {
  return samplePrograms.find((p) => p.slug === slug);
}

// "SEK 87,500" -> 87500
export function parseSek(amount: string) {
  return Number(amount.replace(/[^\d]/g, ""));
}

export function formatSek(n: number) {
  return `SEK ${n.toLocaleString("en-US")}`;
}

// "2 years" -> 2, "1 year" -> 1
export function durationYears(duration: string) {
  return Number.parseInt(duration, 10) || 1;
}
