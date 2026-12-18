import type { Language } from "@/lib/types";

export const APP_TIMEZONE = "America/Sao_Paulo";

function localeFor(language: Language) {
  return language === "pt" ? "pt-BR" : "en-US";
}

function getTimeZoneParts(date: Date) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "00";
  const rawHour = pick("hour");
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: rawHour === "24" ? "00" : rawHour,
    minute: pick("minute"),
    second: pick("second"),
  };
}

export function formatSaoPauloDateTime(value: string | number | Date, language: Language): string {
  return new Intl.DateTimeFormat(localeFor(language), {
    timeZone: APP_TIMEZONE,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function formatSaoPauloTime(value: string | number | Date, language: Language): string {
  return new Intl.DateTimeFormat(localeFor(language), {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function formatSaoPauloClockTime(ms: number, language: Language): string {
  if (!ms) return "--:--:--";
  return new Intl.DateTimeFormat(localeFor(language), {
    timeZone: APP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(ms));
}

export function formatSaoPauloClockDate(ms: number, language: Language): string {
  if (!ms) return "";
  return new Intl.DateTimeFormat(localeFor(language), {
    timeZone: APP_TIMEZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(new Date(ms));
}

export function toSaoPauloDateKey(value: string | number | Date): string {
  const { year, month, day } = getTimeZoneParts(new Date(value));
  return `${year}-${month}-${day}`;
}

export function getRelativeSaoPauloDateKey(offsetDays: number, nowMs = Date.now()): string {
  const { year, month, day } = getTimeZoneParts(new Date(nowMs));
  const anchorUtc = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day) + offsetDays, 12, 0, 0));
  return toSaoPauloDateKey(anchorUtc);
}

export function toSaoPauloDateTimeInput(value: string | number | Date): string {
  const { year, month, day, hour, minute } = getTimeZoneParts(new Date(value));
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

/**
 * Converts a YYYY-MM-DDTHH:mm wall-clock string interpreted in America/Sao_Paulo
 * into a UTC ISO string (handles any future DST changes automatically).
 */
export function saoPauloInputToIso(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) return new Date(value).toISOString();
  const [, y, m, d, h, min] = match;
  const guessUtcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(min), 0);
  const rendered = getTimeZoneParts(new Date(guessUtcMs));
  const renderedAsUtcMs = Date.UTC(
    Number(rendered.year),
    Number(rendered.month) - 1,
    Number(rendered.day),
    Number(rendered.hour),
    Number(rendered.minute),
    0,
  );
  const offsetMs = renderedAsUtcMs - guessUtcMs;
  return new Date(guessUtcMs - offsetMs).toISOString();
}
