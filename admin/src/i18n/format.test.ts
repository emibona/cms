import { afterEach, expect, test } from "vitest";
import {
  formatDate,
  formatDateShort,
  formatDateTime,
  formatDateTimeRecent,
  formatDimensions,
  formatFileSize,
  formatNumber,
  formatTime,
  wholeDaysUntil,
} from "./format";
import { setMessages } from "./index";
import english from "./locales/en.json";
import dutch from "./locales/nl.json";

afterEach(() => {
  setMessages("en", english);
});

test("AC-AI18N-09 dates and times follow the admin language", () => {
  setMessages("en", english);
  expect(formatDateTime("2026-12-08T09:00:00Z", "Europe/Amsterdam")).toBe("8 Dec 2026, 10:00");
  expect(formatDate("2026-12-08T09:00:00Z", "Europe/Amsterdam")).toBe("8 Dec 2026");
  expect(formatTime("2026-12-01T12:00:00Z", "Europe/Amsterdam")).toBe("13:00");
  setMessages("nl", dutch);
  expect(formatDateTime("2026-12-08T09:00:00Z", "Europe/Amsterdam")).toBe("8 dec 2026, 10:00");
  expect(formatDate("2026-12-08T09:00:00Z", "Europe/Amsterdam")).toBe("8 dec 2026");
  expect(formatTime("2026-12-01T12:00:00Z", "Europe/Amsterdam")).toBe("13:00");
});

test("AC-LANG-26 a date follows the tag, and plain English is British", () => {
  const written = ["en", "en-US", "nl", "de"].map((tag) => {
    setMessages(tag, english);
    return formatDate("2026-12-08T09:00:00Z", "Europe/Amsterdam");
  });
  expect(written).toEqual(["8 Dec 2026", "Dec 8, 2026", "8 dec 2026", "08.12.2026"]);
});

test("a recent date names today and leaves out the current year", () => {
  const options = { now: new Date("2026-12-08T20:00:00Z"), tz: "Europe/Amsterdam" };
  const today = "2026-12-08T09:00:00Z";
  setMessages("en", english);
  expect(formatDateTimeRecent(today, options)).toBe("today, 10:00");
  expect(formatDateTimeRecent(today, { ...options, standalone: true })).toBe("Today, 10:00");
  // The day is that of the time zone: 23:30 UTC on the 7th is the 8th in Amsterdam.
  expect(formatDateTimeRecent("2026-12-07T23:30:00Z", options)).toBe("today, 00:30");
  expect(formatDateTimeRecent("2026-12-03T13:25:00Z", options)).toBe("3 Dec, 14:25");
  expect(formatDateTimeRecent("2025-12-08T09:00:00Z", options)).toBe("8 Dec 2025, 10:00");
  expect(formatDateShort(today, options.now, options.tz)).toBe("8 Dec");
  // Already the next year in Amsterdam.
  expect(formatDateShort("2026-12-31T23:30:00Z", options.now, options.tz)).toBe("1 Jan 2027");
  setMessages("nl", dutch);
  expect(formatDateTimeRecent(today, { ...options, standalone: true })).toBe("Vandaag, 10:00");
});

test("AC-AI18N-10 numbers, sizes, dimensions and whole days", () => {
  setMessages("en", english);
  expect([
    formatNumber(1234),
    formatFileSize(421888),
    formatFileSize(1258291),
    formatDimensions(2400, 1600),
  ]).toEqual(["1,234", "412 KB", "1.2 MB", "2400 × 1600"]);
  setMessages("nl", dutch);
  expect([
    formatNumber(1234),
    formatFileSize(421888),
    formatFileSize(1258291),
    formatDimensions(2400, 1600),
  ]).toEqual(["1.234", "412 KB", "1,2 MB", "2400 × 1600"]);
  expect(wholeDaysUntil("2026-12-26T12:00:00Z", "2026-12-20T12:00:01Z")).toBe(5);
  expect(wholeDaysUntil("2026-12-01T00:00:00Z", "2026-12-20T00:00:00Z")).toBe(0);
});
