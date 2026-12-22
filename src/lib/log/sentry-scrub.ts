import { redactString, redactValue } from "./redact";

/** `beforeSend` for Sentry (server and browser): drop everything that identifies a person or carries a credential. Pure, so it is unit-tested without Sentry. */
type Ev = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function scrubSentryEvent<T extends Ev>(event: T): T {
  const e = event as Ev;
  delete e.user; // no id, email, username or ip address
  if (e.request) {
    delete e.request.cookies; delete e.request.headers; delete e.request.data; delete e.request.env;
    if (typeof e.request.url === "string") e.request.url = redactString(e.request.url.replace(/\?.*$/, "")); // tokens travel in query strings
    delete e.request.query_string;
  }
  if (e.message) e.message = redactString(String(e.message));
  for (const ex of e.exception?.values ?? []) if (ex.value) ex.value = redactString(String(ex.value), 500);
  if (e.extra) e.extra = redactValue(e.extra);
  if (e.contexts) e.contexts = redactValue(e.contexts);
  if (Array.isArray(e.breadcrumbs)) e.breadcrumbs = e.breadcrumbs.slice(-20).map((b: Ev) => ({ ...b, message: b.message ? redactString(String(b.message)) : b.message, data: b.data ? redactValue(b.data) : undefined }));
  if (e.tags) e.tags = redactValue(e.tags);
  return event;
}
