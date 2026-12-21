import type { InterviewQuestion, StoryEntry } from "./types";

/** Deterministic question bank (also the fallback when the AI interview fails). Topics key the reusable story bank. */
const BANK: Record<string, InterviewQuestion[]> = {
  sop: [
    { id: "motivation", topic: "motivation", text: "What first drew you to this field? Describe one moment or project.", hint: "A real, specific story beats a general statement." },
    { id: "project", topic: "relevant_project", text: "Describe your most relevant project, thesis or work: what you did and what the result was (numbers if you have them)." },
    { id: "why_programme", topic: "why_programme", text: "Which parts of this programme fit your goals, and why?" },
    { id: "why_sweden", topic: "why_sweden", text: "Why do you want to study in Sweden?" },
    { id: "goals", topic: "career_goals", text: "What do you want to do after graduating?" },
  ],
  motivation_letter: [
    { id: "motivation", topic: "motivation", text: "Why are you applying to this programme now?" },
    { id: "evidence", topic: "relevant_project", text: "Which experience best shows you can succeed here? What did you do and what came of it?" },
    { id: "contribution", topic: "contribution", text: "What will you bring to the class and the university?" },
    { id: "goals", topic: "career_goals", text: "Where do you want this degree to take you?" },
  ],
  scholarship_essay: [
    { id: "prompt_story", topic: "scholarship_story", text: "Think about the prompt: which real experience answers it best? Tell it with what you did and what changed." },
    { id: "impact", topic: "impact", text: "What measurable or visible impact have you had on others (numbers if you have them)?" },
    { id: "funder", topic: "funder_fit", text: "How do your goals connect with what this scholarship's funder cares about?" },
    { id: "plan", topic: "career_goals", text: "What will you do with the degree, and how will it benefit others?" },
  ],
  cv: [
    { id: "education", topic: "education_detail", text: "List your degrees: institution, years, grade as shown on your transcript." },
    { id: "experience", topic: "experience", text: "List jobs or internships: role, organisation, dates, and one or two outcomes each." },
    { id: "projects", topic: "projects", text: "Any projects, publications or awards? Give titles and years." },
    { id: "skills", topic: "skills", text: "Which skills and languages should appear, with any test scores?" },
  ],
  recommendation_request: [
    { id: "referee", topic: "referee_relationship", text: "Who will you ask, and how do you know them? (Do not guess what they will say.)" },
    { id: "deadline", topic: "reference_context", text: "What should they emphasise, and by when do they need to submit?" },
    { id: "work_together", topic: "work_together", text: "Which work did you do together that they can speak to?" },
  ],
};
const GENERIC: InterviewQuestion[] = [
  { id: "purpose", topic: "motivation", text: "What should this document say about you, in your own words?" },
  { id: "evidence", topic: "relevant_project", text: "What real experience supports it?" },
  { id: "goals", topic: "career_goals", text: "What do you want to achieve next?" },
];

export function baseQuestions(docType: string): InterviewQuestion[] { return (BANK[docType] ?? GENERIC).slice(0, 6); }

/** Pre-fills answers from the story bank (same topic); the student sees and can edit them. */
export function reusedAnswers(questions: InterviewQuestion[], stories: StoryEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of questions) {
    const s = stories.find((x) => x.topic === q.topic);
    if (s) out[q.id] = s.text;
  }
  return out;
}

/** Maps a free-form question to a reusable story-bank topic so answers carry over to other programmes. */
const TOPIC_HINTS: [RegExp, string][] = [
  [/sweden/i, "why_sweden"], [/programme|program|course|university/i, "why_programme"], [/drew you|motivat|why .*field|inspire/i, "motivation"],
  [/project|thesis|work|experience|result/i, "relevant_project"], [/goal|after graduat|career|future/i, "career_goals"],
];
function topicFor(q: string, i: number): string {
  for (const [re, t] of TOPIC_HINTS) if (re.test(q)) return t;
  return `question_${i + 1}`;
}
const BANNED = /(password|passport number|bank (account|details)|credit card|national id|social security|\bssn\b)/i;
/** Accepts AI questions only if 3..6, ask something, and avoid sensitive data requests. */
export function acceptAiQuestions(qs: string[]): InterviewQuestion[] | null {
  const clean = qs.map((q) => q.trim()).filter((q) => q.length >= 8 && !BANNED.test(q));
  if (clean.length < 3) return null;
  return clean.slice(0, 6).map((text, i) => ({ id: `q${i + 1}`, topic: topicFor(text, i), text }));
}
