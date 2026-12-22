import { selectModule } from "../_shared/select";
import { createNotificationsFake } from "./fake";
import { createNotificationsReal } from "./real";
export type { NotificationsApi } from "./api";
export { createNotificationsFake } from "./fake";
export { createNotificationsHarness, type NotificationsHarness, defaultContact, FREE_CHANNELS, PRO_CHANNELS } from "./harness";
export { createNotificationsApiFromService } from "./real";
export * from "./types";
export * from "./config";
export { render, copyViolations, TEMPLATES, EMAIL_FOOTER, TemplateError } from "./templates";
export { planChannels, type ChannelPlan } from "./channels";
export { SmsRouter, FakeEmailAdapter, FakeSmsAdapter, smsSegments } from "./adapters";
export type { EmailAdapter, SmsAdapter, Receipt, SendResult } from "./adapters";
export { NotificationService } from "./service";
export type { EntitlementsPort, UserDirectoryPort, UsagePort, PersonalizerPort, Alert } from "./service";
export { deadlineToSubject, eventToSubject, type GuideDeadlineLike, type GuideEventLike, type DeadlineChangeLike } from "./guides-adapter";

export const getNotifications = selectModule("notifications", { fake: () => createNotificationsFake(), real: createNotificationsReal });
