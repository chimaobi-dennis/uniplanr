/** Chat limits and support settings. Defaults from LEGACY_PARITY (1000 chars, 10 turns); all configurable. */
export interface ChatConfig {
  inputMaxChars: number;
  historyTurns: number;
  /** Onboarding target (T1): the prompt tells the model to reach matches within this many student turns. */
  onboardingMaxTurns: number;
  maxToolSteps: number;
  /** Estimated cost of one turn, used for the pre-turn budget check. */
  turnEstimateMicroUsd: number;
  /** Max chars of a tool result fed back to the model. */
  toolResultMaxChars: number;
  support: SupportSettings;
}
export interface SupportSettings {
  /** From admin settings (WS-J). */
  hours: { timeZone: string; days: number[]; start: string; end: string };
  whatsappUrl?: string;
  email?: string;
}
export const DEFAULT_SUPPORT: SupportSettings = {
  hours: { timeZone: "Europe/Stockholm", days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00" },
  email: "support@uniplanr.example",
};
export const DEFAULT_CHAT_CONFIG: ChatConfig = {
  inputMaxChars: 1000,
  historyTurns: 10,
  onboardingMaxTurns: 12,
  maxToolSteps: 6,
  turnEstimateMicroUsd: 20_000,
  toolResultMaxChars: 6000,
  support: DEFAULT_SUPPORT,
};
export const withConfig = (c?: Partial<ChatConfig>): ChatConfig => ({ ...DEFAULT_CHAT_CONFIG, ...c });
