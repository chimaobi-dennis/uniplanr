/**
 * Versioned terms copy and acceptance records (LEGACY_PARITY S12).
 * Rules for the copy: Uniplanr charges for its own services only, never
 * describes payments as university application fees, and makes no
 * partner-data-sharing claims. `assertCopyCompliant` enforces this in tests.
 */
export interface TermsVersion {
  version: string;
  publishedAt: string;
  title: string;
  sections: { heading: string; body: string }[];
}

export const TERMS_VERSIONS: TermsVersion[] = [
  {
    version: "2026-12-01",
    publishedAt: "2026-12-01",
    title: "Terms of use",
    sections: [
      {
        heading: "What you pay for",
        body: "Uniplanr plans (Pro and Premium) pay for Uniplanr's own services: scholarship matching, AI-assisted document drafting and human advisor support. Uniplanr does not collect, hold or pay any university application fee. Application fees are paid by you directly to the university or the admissions portal.",
      },
      {
        heading: "Refunds",
        body: "You can request a refund within the period stated at checkout. Refunds are made to the original payment method through the payment provider.",
      },
      {
        heading: "Your data",
        body: "We use your data to run your plan and the services you ask for. We do not sell it. You can export or delete your data from your account.",
      },
      {
        heading: "Drafts are your starting point",
        body: "AI-written drafts must be reviewed and edited by you. You submit your own applications; Uniplanr never submits for you.",
      },
    ],
  },
];

export const CURRENT_TERMS_VERSION = TERMS_VERSIONS[TERMS_VERSIONS.length - 1].version;

const FORBIDDEN: RegExp[] = [
  /non-?refundable application fee/i,
  /application fees?\b.*\b(we|uniplanr) (collect|charge|hold)/i,
  /\b(we|uniplanr) (collect|charge|hold)s?\b.*application fees?/i,
  /share (your )?(data|information) with (our )?partners/i,
  /\bguarantee(d)?\b.*admission/i,
];

export function assertCopyCompliant(text: string): void {
  for (const re of FORBIDDEN) {
    if (re.test(text)) throw new Error(`Terms copy violates rule: ${re}`);
  }
}

export interface TermsAcceptance {
  userId: string;
  version: string;
  acceptedAt: Date;
  /** What the user was doing, e.g. "checkout" or "create_plan". */
  context: string;
}

export interface TermsStore {
  find(userId: string, version: string): Promise<TermsAcceptance | null>;
  add(row: TermsAcceptance): Promise<void>;
  history(userId: string): Promise<TermsAcceptance[]>;
}

export class InMemoryTermsStore implements TermsStore {
  private rows: TermsAcceptance[] = [];
  async find(u: string, v: string) { return this.rows.find((r) => r.userId === u && r.version === v) ?? null; }
  async add(r: TermsAcceptance) { this.rows.push(r); }
  async history(u: string) { return this.rows.filter((r) => r.userId === u); }
}

export class TermsService {
  constructor(
    private now: () => Date = () => new Date(),
    private currentVersion = CURRENT_TERMS_VERSION,
    private store: TermsStore = new InMemoryTermsStore(),
  ) {}

  /** Idempotent per (user, version). Unknown versions are rejected. */
  async accept(userId: string, version: string, context: string): Promise<TermsAcceptance> {
    if (!TERMS_VERSIONS.some((t) => t.version === version)) throw new Error(`Unknown terms version ${version}`);
    const existing = await this.store.find(userId, version);
    if (existing) return existing;
    const row = { userId, version, acceptedAt: this.now(), context };
    await this.store.add(row);
    return row;
  }

  async hasAcceptedCurrent(userId: string): Promise<boolean> {
    return (await this.store.find(userId, this.currentVersion)) !== null;
  }

  history(userId: string): Promise<TermsAcceptance[]> {
    return this.store.history(userId);
  }
}
