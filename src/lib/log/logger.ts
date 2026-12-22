import { redactValue } from "./redact";

/**
 * The one way server code writes a log line: a single JSON object per line (`level`, `event`, `ts`, plus redacted fields).
 * Never pass a request body, a header map or a prompt; pass ids, counts, codes and error objects. Everything is redacted regardless.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export type Fields = Record<string, unknown>;
export interface Logger {
  debug(event: string, fields?: Fields): void;
  info(event: string, fields?: Fields): void;
  warn(event: string, fields?: Fields): void;
  error(event: string, fields?: Fields): void;
  child(base: Fields): Logger;
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
type Sink = (level: LogLevel, line: string) => void;
const defaultSink: Sink = (level, line) => (level === "error" ? console.error(line) : level === "warn" ? console.warn(line) : console.log(line));

export function createLogger(opts: { base?: Fields; min?: LogLevel; sink?: Sink; now?: () => Date } = {}): Logger {
  const min = ORDER[opts.min ?? ((process.env.LOG_LEVEL as LogLevel | undefined) && ORDER[process.env.LOG_LEVEL as LogLevel] ? (process.env.LOG_LEVEL as LogLevel) : "info")];
  const sink = opts.sink ?? defaultSink;
  const now = opts.now ?? (() => new Date());
  const emit = (level: LogLevel, event: string, fields?: Fields) => {
    if (ORDER[level] < min) return;
    const merged = redactValue({ ...opts.base, ...fields }) as Fields;
    // level/event/ts are written last so a field can never overwrite them
    sink(level, JSON.stringify({ ...merged, level, event, ts: now().toISOString() }));
  };
  return {
    debug: (e, f) => emit("debug", e, f), info: (e, f) => emit("info", e, f), warn: (e, f) => emit("warn", e, f), error: (e, f) => emit("error", e, f),
    child: (base) => createLogger({ ...opts, base: { ...opts.base, ...base } }),
  };
}

export const logger: Logger = createLogger();
