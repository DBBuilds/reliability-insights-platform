import {
  change,
  count,
  dateRange,
  dateTime,
  doraLevels,
  minutes,
  number,
  objective,
  percent,
  perDay,
  shortDate,
} from "./format";

test("minutes formats and says when there is too little data", () => {
  expect(minutes(null)).toBe("Not enough data");
  expect(minutes(45)).toBe("45 min");
  expect(minutes(150)).toBe("2.5 h");
  expect(minutes(60 * 72)).toBe("3.0 d");
});

test("percent", () => {
  expect(percent(0.0556)).toBe("6%");
  expect(percent(undefined)).toBe("No data");
});

test("objective keeps its nines", () => {
  expect(objective(0.999)).toBe("99.9%");
  expect(objective(0.9995)).toBe("99.95%");
  expect(percent(0.999)).toBe("100%"); // why percent() is wrong here
});

test("perDay switches to per week under one a day", () => {
  expect(perDay(2.04)).toBe("2.0 per day");
  expect(perDay(0.5)).toBe("3.5 per week");
  expect(perDay(null)).toBe("No deploys");
});

test("doraLevels names overlaps and gaps", () => {
  expect(doraLevels(["HIGH", "MEDIUM"])).toBe("2024 DORA: High or Medium");
  expect(doraLevels([])).toBe("Between 2024 DORA levels");
  expect(doraLevels(null)).toBeNull();
});

test("change ignores small moves and knows which way is better", () => {
  expect(change(105, 100, true)).toBeNull(); // 5%: not worth showing
  expect(change(1269, 1800, true)).toEqual({ pct: 30, up: false, better: true }); // lead time fell 29.5%
  expect(change(2331, 1800, true)).toEqual({ pct: 30, up: true, better: false }); // rose 29.5%: same rounding
  expect(change(0.4, 0.5, false)).toEqual({ pct: 20, up: false, better: false }); // deploys fell
  expect(change(1, null, true)).toBeNull();
  expect(change(1, 0, true)).toBeNull();
});

test("dates read in UTC", () => {
  expect(dateTime("2026-10-20T14:00:00-05:00")).toBe("Oct 20, 19:00 UTC");
  expect(shortDate("2026-10-05")).toBe("Oct 5");
});

test("dateRange shows the year once, or twice when the range crosses years", () => {
  expect(dateRange("2026-09-26", "2026-10-25")).toBe("Sep 26 to Oct 25, 2026");
  expect(dateRange("2025-10-26", "2026-10-25")).toBe("Oct 26, 2025 to Oct 25, 2026");
});

test("counts separate thousands and agree in number", () => {
  expect(number(1256)).toBe("1,256");
  expect(count(1256, "page")).toBe("1,256 pages");
  expect(count(1, "page")).toBe("1 page");
  expect(count(0, "page")).toBe("0 pages");
});
