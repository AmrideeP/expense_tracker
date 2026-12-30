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

describe("computeMonthRolloverSummary", () => {
  it("rolls over prior cycle_month balance without double-counting shifted salary", () => {
    const txs = [
      { date: "2026-12-30", cycle_month: null, type: "income", amount: 1459 },
      { date: "2026-12-30", cycle_month: "2027-01", type: "income", amount: 423792 },
      { date: "2026-12-15", cycle_month: null, type: "expense", amount: 459 },
      { date: "2026-12-20", cycle_month: null, type: "withdrawal", amount: 5000 },
      { date: "2027-01-01", cycle_month: null, type: "expense", amount: 42578 },
      { date: "2027-02-01", cycle_month: null, type: "expense", amount: 999 },
    ];

    const jan = h.computeMonthRolloverSummary(txs, "2027-01");
    assert.equal(jan.opening_rollover, 1000);
    assert.equal(jan.income, 423792);
    assert.equal(jan.expenses, 42578);
    assert.equal(jan.net, 381214);
    assert.equal(jan.closing_balance, 382214);
    assert.equal(jan.periodTx.length, 2);
  });

  it("handles negative rollover, all-time mode, and float rounding", () => {
    const txs = [
      { date: "2026-11-10", type: "income", amount: 0.1 },
      { date: "2026-11-12", type: "income", amount: 0.2 },
      { date: "2026-11-20", type: "expense", amount: 100 },
      { date: "2026-12-05", type: "income", amount: 250 },
    ];

    const dec = h.computeMonthRolloverSummary(txs, "2026-12");
    assert.equal(dec.opening_rollover, -99.7);
    assert.equal(dec.income, 250);
    assert.equal(dec.expenses, 0);
    assert.equal(dec.closing_balance, 150.3);

    const all = h.computeMonthRolloverSummary(txs, "all");
    assert.equal(all.opening_rollover, 0);
    assert.equal(all.income, 250.3);
    assert.equal(all.expenses, 100);
    assert.equal(all.closing_balance, 150.3);
    assert.equal(all.periodTx.length, 4);
  });

  it("excludes include_in_budget=false expenses from budget_expenses only", () => {
    const txs = [
      { date: "2027-01-01", type: "income", amount: 100000 },
      { date: "2027-01-02", type: "expense", amount: 14000, include_in_budget: true },
      { date: "2027-01-03", type: "expense", amount: 20000, include_in_budget: false },
      { date: "2027-01-04", type: "expense", amount: 6000 }, // legacy unset -> counted
    ];
    const jan = h.computeMonthRolloverSummary(txs, "2027-01");
    assert.equal(jan.expenses, 40000);
    assert.equal(jan.budget_expenses, 20000);
    assert.equal(jan.closing_balance, 60000);
  });
});

describe("sortBankAccounts", () => {
  it("places default bank account first while preserving relative order", () => {
    const accounts = [
      { id: "1", name: "ICICI", is_default: false },
      { id: "2", name: "HDFC", is_default: true },
      { id: "3", name: "SBI", is_default: false },
    ];
    const sorted = h.sortBankAccounts(accounts);
    assert.deepEqual(
      Array.from(sorted.map((a) => a.name)),
      ["HDFC", "ICICI", "SBI"]
    );
    // Does not mutate input array
    assert.deepEqual(
      accounts.map((a) => a.name),
      ["ICICI", "HDFC", "SBI"]
    );
  });

  it("handles empty or null input safely", () => {
    assert.equal(h.sortBankAccounts(null).length, 0);
    assert.equal(h.sortBankAccounts([]).length, 0);
  });
});

describe("bank transfer handling", () => {
  it("excludes transfer entries from income, expenses, rollover, and closing balance", () => {
    const txs = [
      { date: "2026-12-30", type: "income", amount: 1459 },
      { date: "2026-12-31", type: "transfer", amount: 1000 },
      { date: "2027-01-01", type: "income", amount: 50000 },
      { date: "2027-01-02", type: "transfer", amount: 25000 },
      { date: "2027-01-05", type: "expense", amount: 20000 },
    ];
    const jan = h.computeMonthRolloverSummary(txs, "2027-01");
    assert.equal(jan.opening_rollover, 1459);
    assert.equal(jan.income, 50000);
    assert.equal(jan.expenses, 20000);
    assert.equal(jan.closing_balance, 31459);

    const meta = h.getCategoryMeta("Transfer", "transfer");
    assert.equal(meta.emoji, "⇄");
  });
});

describe("getFabAction", () => {
  it("maps the floating add button to the active page and wallet tab", () => {
    assert.equal(h.getFabAction("joint", "home", "assets").action, "joint-tx");
    assert.equal(h.getFabAction("joint", "stats", "debt").action, "joint-tx");
    assert.equal(h.getFabAction("personal", "home", "assets").action, "transaction");
    assert.equal(h.getFabAction("personal", "activity", "debt").action, "transaction");
    assert.equal(h.getFabAction("personal", "stats", "wishlist").action, "transaction");
    assert.equal(h.getFabAction("personal", "wallet", "assets").action, "asset");
    assert.equal(h.getFabAction("personal", "wallet", "debt").action, "debt");
    assert.equal(h.getFabAction("personal", "wallet", "fixed").action, "fixed");
    assert.equal(h.getFabAction("personal", "wallet", "wishlist").action, "wishlist");
  });
});

describe("getDebtPaymentPreset", () => {
  it("populates EMI, monthly interest (custom), and full remaining due", () => {
    const carLoan = { total_due: 1279619, roi: 8.35, emi_amount: 23082 };
    assert.equal(h.getDebtPaymentPreset(carLoan, "emi"), 23082);
    assert.equal(h.getDebtPaymentPreset(carLoan, "custom"), 8904.02);
    assert.equal(h.getDebtPaymentPreset(carLoan, "full"), 1279619);

    const withServerInterest = { total_due: 100000, roi: 0, emi_amount: 5000, monthly_interest: 1250.5 };
    assert.equal(h.getDebtPaymentPreset(withServerInterest, "custom"), 1250.5);

    const zeroRoi = { total_due: 17000, roi: 0, emi_amount: 0, monthly_interest: 0 };
    assert.equal(h.getDebtPaymentPreset(zeroRoi, "emi"), null);
    assert.equal(h.getDebtPaymentPreset(zeroRoi, "custom"), null);
    assert.equal(h.getDebtPaymentPreset(zeroRoi, "full"), 17000);
  });
});

describe("computeBudgetGaugeState", () => {
  it("drains like a fuel gauge from green to amber to red as budget approaches 0", () => {
    const check = (exp, bud) => ({ ...h.computeBudgetGaugeState(exp, bud) });
    assert.deepEqual(check(10000, 0), { hasBudget: false, remainingPct: 0, tone: "none" });
    assert.deepEqual(check(0, 50000), { hasBudget: true, remainingPct: 100, tone: "healthy" });
    assert.deepEqual(check(20000, 50000), { hasBudget: true, remainingPct: 60, tone: "healthy" });
    assert.deepEqual(check(30000, 50000), { hasBudget: true, remainingPct: 40, tone: "mid" });
    assert.deepEqual(check(43000, 50000), { hasBudget: true, remainingPct: 14, tone: "low" });
    assert.deepEqual(check(50000, 50000), { hasBudget: true, remainingPct: 0, tone: "empty" });
    assert.deepEqual(check(60000, 50000), { hasBudget: true, remainingPct: 0, tone: "empty" });
  });
});

describe("sortFixedExpenses", () => {
  it("places unpaid bills first, then paid bills, sorted by due_day ascending", () => {
    const bills = [
      { name: "Rent", due_day: 5, completed: true },
      { name: "Insurance", due_day: 20, completed: false },
      { name: "Broadband", due_day: 10, completed: false },
      { name: "Car Park", due_day: 5, completed: true },
      { name: "Phone", due_day: 15, completed: true },
      { name: "Electricity", due_day: 10, completed: false },
    ];
    const sorted = h.sortFixedExpenses(bills);
    assert.deepEqual(
      Array.from(sorted.map((b) => `${b.completed ? "paid" : "due"}:${b.due_day}:${b.name}`)),
      [
        "due:10:Broadband",
        "due:10:Electricity",
        "due:20:Insurance",
        "paid:5:Car Park",
        "paid:5:Rent",
        "paid:15:Phone",
      ]
    );
    // Does not mutate input array
    assert.equal(bills[0].name, "Rent");
    assert.equal(h.sortFixedExpenses(null).length, 0);
  });
});
