const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function loadCommonHelpers() {
  const source = fs.readFileSync(path.join(__dirname, "..", "static", "common.js"), "utf8");
  const context = {
    window: {},
    document: {
      getElementById: () => null,
      createElement: () => ({}),
      body: { style: {}, contains: () => false },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    Intl,
    Math,
    Date,
    BigInt,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    URL,
    fetch: () => {
      throw new Error("Unexpected fetch in unit tests");
    },
    setTimeout,
    clearTimeout,
    console,
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: "static/common.js" });
  return context;
}

const h = loadCommonHelpers();

describe("date and month helpers", () => {
  it("computes nextMonthStartIso without UTC off-by-one bugs", () => {
    assert.equal(h.nextMonthStartIso("2026-12"), "2027-01-01");
    assert.equal(h.nextMonthStartIso("2026-01"), "2026-02-01");
    assert.equal(h.nextMonthStartIso("2024-02"), "2024-03-01");
    assert.equal(h.nextMonthStartIso("bad"), "");
  });

  it("shifts month keys across year boundaries", () => {
    assert.equal(h.shiftMonthKey("2026-01", -1), "2025-12");
    assert.equal(h.shiftMonthKey("2026-12", 1), "2027-01");
    assert.equal(h.shiftMonthKey("2026-06", 2), "2026-08");
  });

  it("clamps fixed bill due day inside shorter months", () => {
    assert.equal(h.defaultDateForFixedMonth("2025-02", 31), "2025-02-28");
    assert.equal(h.defaultDateForFixedMonth("2024-02", 31), "2024-02-29");
    assert.equal(h.defaultDateForFixedMonth("2025-04", 31), "2025-04-30");
    assert.equal(h.defaultDateForFixedMonth("2025-01", 5), "2025-01-05");
  });

  it("formats short month labels", () => {
    assert.equal(h.formatShortMonthLabel("2025-12"), "Dec 2025");
    assert.equal(h.formatShortMonthLabel("all"), "All Time");
  });
});

describe("ordinalDay", () => {
  it("formats English ordinals including teens and 21-31", () => {
    assert.equal(h.ordinalDay(1), "1st");
    assert.equal(h.ordinalDay(2), "2nd");
    assert.equal(h.ordinalDay(3), "3rd");
    assert.equal(h.ordinalDay(4), "4th");
    assert.equal(h.ordinalDay(11), "11th");
    assert.equal(h.ordinalDay(12), "12th");
    assert.equal(h.ordinalDay(13), "13th");
    assert.equal(h.ordinalDay(21), "21st");
    assert.equal(h.ordinalDay(22), "22nd");
    assert.equal(h.ordinalDay(23), "23rd");
    assert.equal(h.ordinalDay(31), "31st");
  });
});

describe("number and currency formatting", () => {
  it("parses and formats Indian comma numbers", () => {
    assert.equal(h.parseIndianNumber("₹1,23,456.78"), 123456.78);
    assert.equal(h.formatIndianInput("1234567.891"), "12,34,567.89");
    assert.ok(Number.isNaN(h.parseIndianNumber("")));
    assert.equal(h.roundMoney(0.1 + 0.2), 0.3);
  });

  it("neutralizes CSV formula injection", () => {
    assert.equal(h.sanitizeCsvCell("=SUM(A1:A2)"), `"'=SUM(A1:A2)"`);
    assert.equal(h.sanitizeCsvCell("+123"), `"'+123"`);
    assert.equal(h.sanitizeCsvCell("-10"), `"'-10"`);
    assert.equal(h.sanitizeCsvCell("@cmd"), `"'@cmd"`);
    assert.equal(h.sanitizeCsvCell('say "hi"'), `"say ""hi"""`);
  });
});

describe("loan EMI and tenure math", () => {
  it("computes EMI and round-trips remaining months", () => {
    const emi = h.computeEmi(500000, 10, 60);
    assert.equal(emi, 10623.52);
    // Exact unrounded EMI round-trips cleanly to 60 months despite float noise
    const r = 10 / 12 / 100;
    const exactEmi = (500000 * r * Math.pow(1 + r, 60)) / (Math.pow(1 + r, 60) - 1);
    assert.equal(h.computeMonthsLeft(500000, 10, exactEmi), 60);
    // Slightly rounded-down EMI leaves tiny residual -> 61st month
    assert.equal(h.computeMonthsLeft(500000, 10, emi), 61);
  });

  it("handles zero interest and edge cases", () => {
    assert.equal(h.computeEmi(12000, 0, 12), 1000);
    assert.equal(h.computeMonthsLeft(12000, 0, 1000), 12);
    assert.equal(h.computeEmi(0, 8.5, 60), 0);
    assert.equal(h.computeMonthsLeft(100000, 12, 900), 999);
  });
});

describe("budget cycle_month helpers", () => {
  it("validates YYYY-MM month keys", () => {
    assert.equal(h.isValidMonthKey("2027-01"), true);
    assert.equal(h.isValidMonthKey("2026-12"), true);
    assert.equal(h.isValidMonthKey("2026-13"), false);
    assert.equal(h.isValidMonthKey("2026-00"), false);
    assert.equal(h.isValidMonthKey(""), false);
  });

  it("falls back to calendar month when cycle_month is absent or invalid", () => {
    assert.equal(h.getTxCycleMonth({ date: "2026-12-30", cycle_month: "2027-01" }), "2027-01");
    assert.equal(h.getTxCycleMonth({ date: "2026-12-30", cycle_month: null }), "2026-12");
    assert.equal(h.getTxCycleMonth({ date: "2026-12-30", cycle_month: "bad" }), "2026-12");
  });

  it("stores cycle_month override only when it differs from date month", () => {
    assert.equal(h.normalizeCycleMonthOverride("2026-12-30", "2027-01"), "2027-01");
    assert.equal(h.normalizeCycleMonthOverride("2026-12-30", "2026-12"), null);
    assert.equal(h.normalizeCycleMonthOverride("2026-12-30", ""), null);
    assert.equal(h.normalizeCycleMonthOverride("2026-12-30", "bad"), null);
  });

  it("defaults only immediately preceding month entries to active cycle", () => {
    // Dec 30-31 -> Jan 2027 when active cycle is Jan 2027
    assert.equal(h.defaultCycleMonthForDate("2026-12-30", "2027-01"), "2027-01");
    assert.equal(h.defaultCycleMonthForDate("2026-12-31", "2027-01"), "2027-01");
    assert.equal(h.defaultCycleMonthForDate("2027-01-15", "2027-01"), "2027-01");
    // Older backfills stay in their original calendar month
    assert.equal(h.defaultCycleMonthForDate("2026-11-15", "2027-01"), "2026-11");
    // Future months stay in their own month
    assert.equal(h.defaultCycleMonthForDate("2027-02-05", "2027-01"), "2027-02");
    // No active cycle -> plain calendar month
    assert.equal(h.defaultCycleMonthForDate("2026-12-30", ""), "2026-12");
  });

  it("detects Salary income entries", () => {
    assert.equal(h.isSalaryCategory("income", "Salary"), true);
    assert.equal(h.isSalaryCategory("income", " salary "), true);
    assert.equal(h.isSalaryCategory("expense", "Salary"), false);
    assert.equal(h.isSalaryCategory("income", "Freelance"), false);
  });
});
