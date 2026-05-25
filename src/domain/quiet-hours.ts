import { DateTime } from "luxon";
import type { QuietHours } from "./types.js";

function parseLocalTime(value: string): { hours: number; minutes: number } | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return null;
  }

  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }

  return { hours, minutes };
}

export function isValidLocalTime(value: string): boolean {
  return parseLocalTime(value) !== null;
}

export function isInQuietHours(isoUtcDatetime: string, quiet: QuietHours): boolean {
  const dt = DateTime.fromISO(isoUtcDatetime, { zone: "utc" }).setZone(quiet.timezone);
  if (!dt.isValid) {
    return false;
  }

  const start = parseLocalTime(quiet.startLocal);
  const end = parseLocalTime(quiet.endLocal);
  if (!start || !end) {
    return false;
  }

  const currentMinutes = dt.hour * 60 + dt.minute;
  const startMinutes = start.hours * 60 + start.minutes;
  const endMinutes = end.hours * 60 + end.minutes;

  if (startMinutes === endMinutes) {
    return true;
  }

  if (startMinutes < endMinutes) {
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }

  return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

