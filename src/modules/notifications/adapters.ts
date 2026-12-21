import { DEFAULT_SMS_ROUTES, type SmsCountryRoute } from "./config";

export type SendResult = { ok: true; providerMessageId: string; costMicroUsd?: number } | { ok: false; retryable: boolean; error: string };

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** one-click unsubscribe target (RFC 8058) */
  unsubscribeUrl?: string;
  idempotencyKey: string;
  tags?: string[];
}
export interface EmailAdapter {
  readonly name: string;
  send(m: EmailMessage): Promise<SendResult>;
}

export interface SmsMessage {
  to: string; // E.164
  body: string;
  country: string;
  senderId?: string;
  idempotencyKey: string;
}
export interface SmsAdapter {
  readonly name: string;
  send(m: SmsMessage): Promise<SendResult>;
}

/** Delivery receipt as delivered by a provider webhook. */
export interface Receipt {
  provider: string;
  providerMessageId: string;
  status: "delivered" | "opened" | "clicked" | "bounced" | "failed";
  at: Date;
  error?: string;
}

/** Scripted fake: records messages, can be told to fail the next N sends. */
export class FakeEmailAdapter implements EmailAdapter {
  readonly name = "brevo-fake";
  sent: EmailMessage[] = [];
  failNext: { count: number; retryable: boolean } = { count: 0, retryable: true };
  private n = 0;
  async send(m: EmailMessage): Promise<SendResult> {
    if (this.failNext.count > 0) {
      this.failNext.count--;
      return { ok: false, retryable: this.failNext.retryable, error: "fake email failure" };
    }
    this.sent.push(m);
    return { ok: true, providerMessageId: `bre_${++this.n}` };
  }
}

export class FakeSmsAdapter implements SmsAdapter {
  sent: SmsMessage[] = [];
  failNext = { count: 0, retryable: true };
  private n = 0;
  constructor(readonly name: string = "fake-a") {}
  async send(m: SmsMessage): Promise<SendResult> {
    if (this.failNext.count > 0) {
      this.failNext.count--;
      return { ok: false, retryable: this.failNext.retryable, error: "fake sms failure" };
    }
    this.sent.push(m);
    return { ok: true, providerMessageId: `${this.name}_${++this.n}` };
  }
}

const GSM7 = /^[A-Za-z0-9 \r\n@£$¥!"#¤%&'()*+,\-./:;<=>?¡_§ÄÖÑÜà¿äöñüè]*$/;
export function smsSegments(body: string): number {
  const gsm = GSM7.test(body);
  const single = gsm ? 160 : 70;
  const multi = gsm ? 153 : 67;
  const len = [...body].length;
  return len <= single ? 1 : Math.ceil(len / multi);
}

export interface SmsRoute {
  route: SmsCountryRoute;
  adapter: SmsAdapter;
  segments: number;
  costMicroUsd: number;
}

/** Country -> provider routing and cost table. Longest dial-code prefix wins. */
export class SmsRouter {
  constructor(
    private adapters: Record<string, SmsAdapter>,
    private routes: SmsCountryRoute[] = DEFAULT_SMS_ROUTES,
  ) {}

  countryOf(e164: string): SmsCountryRoute | undefined {
    const digits = e164.replace(/^\+/, "");
    return [...this.routes].filter((r) => digits.startsWith(r.dialCode)).sort((a, b) => b.dialCode.length - a.dialCode.length)[0];
  }
  supports(e164: string): boolean {
    const r = this.countryOf(e164);
    return !!r && r.enabled && !!this.adapters[r.provider];
  }
  resolve(e164: string, body: string): SmsRoute | undefined {
    const route = this.countryOf(e164);
    if (!route || !route.enabled) return undefined;
    const adapter = this.adapters[route.provider];
    if (!adapter) return undefined;
    const segments = smsSegments(body);
    return { route, adapter, segments, costMicroUsd: segments * route.costMicroUsdPerSegment };
  }
}
