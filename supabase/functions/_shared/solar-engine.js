// GENERATED from packages/solar-engine by `npm run bundle:edge -w @armino4/solar-engine`. Do not edit.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name2 in all)
    __defProp(target, name2, { get: all[name2], enumerable: true });
};

// src/backup.ts
var BACKUP_LOAD_PRESETS = [
  { id: "lights", name: "LED lights", watts: 10, qty: 8, hoursPerDay: 6, on: true },
  // Inverter-type 2-door ref: the compressor runs about 10 of 24 hours (≈1.5 kWh/day).
  { id: "ref", name: "Refrigerator (inverter, 2-door)", watts: 150, qty: 1, hoursPerDay: 10, on: true, motor: true },
  { id: "router", name: "Wi-Fi router / modem", watts: 15, qty: 1, hoursPerDay: 24, on: true },
  { id: "fan", name: "Electric fan", watts: 60, qty: 2, hoursPerDay: 8, on: true, motor: true },
  { id: "tv", name: 'LED TV 43\u201350"', watts: 80, qty: 1, hoursPerDay: 5, on: true },
  { id: "chargers", name: "Phones and laptop charging", watts: 65, qty: 1, hoursPerDay: 4, on: true },
  { id: "aircon", name: "Aircon 1 HP inverter (split)", watts: 900, qty: 1, hoursPerDay: 8, on: true, motor: true },
  { id: "pump", name: "Water pump 0.5 HP", watts: 450, qty: 1, hoursPerDay: 1, on: false, motor: true },
  { id: "cctv", name: "CCTV / NVR", watts: 40, qty: 1, hoursPerDay: 24, on: false },
  { id: "pc", name: "Desktop computer", watts: 200, qty: 1, hoursPerDay: 6, on: false },
  { id: "ricecooker", name: "Rice cooker", watts: 600, qty: 1, hoursPerDay: 1, on: false },
  { id: "washer", name: "Washing machine", watts: 500, qty: 1, hoursPerDay: 1, on: false, motor: true },
  { id: "aircon2", name: "Aircon 1.5 HP inverter (split)", watts: 1300, qty: 1, hoursPerDay: 8, on: false, motor: true }
];
var DEFAULT_BACKUP_EFFICIENCY = 0.95;
var ticked = (loads = []) => loads.filter((l) => l.on && l.watts > 0 && l.qty > 0);
var backupRunningKw = (loads = []) => ticked(loads).reduce((s, l) => s + l.watts * l.qty / 1e3, 0);
var backupDailyKwh = (loads = []) => ticked(loads).reduce((s, l) => s + l.watts * l.qty * Math.min(24, Math.max(0, l.hoursPerDay)) / 1e3, 0);
function backupLoadKwOf(a) {
  const kw = backupRunningKw(a.backupLoads);
  return kw > 0 ? Math.round(kw * 100) / 100 : a.backupLoadKw ?? 3;
}
function brownoutBackup(p2) {
  const a = p2.assumptions;
  const loads = ticked(a.backupLoads);
  if (p2.batteryKwh <= 0 || !loads.length) return null;
  const eff = a.backupEfficiency ?? DEFAULT_BACKUP_EFFICIENCY;
  const usableKwh = p2.batteryKwh * a.batteryDoD * eff;
  const at6pmKwh = Math.max(0, p2.batteryKwh * (p2.socAt6pm - (1 - a.batteryDoD)) * eff);
  const runningKw = backupRunningKw(loads);
  const dailyKwh = backupDailyKwh(loads);
  const averageKw = dailyKwh / 24;
  const h = (kwh, kw) => kw > 0 ? kwh / kw : Infinity;
  return {
    usableKwh,
    runningKw,
    averageKw,
    dailyKwh,
    hoursTypical: h(usableKwh, averageKw),
    hoursAllOn: h(usableKwh, runningKw),
    hoursFrom6pm: h(at6pmKwh, averageKw),
    inverterKw: p2.inverterKw,
    overInverter: runningKw > p2.inverterKw + 1e-9,
    loadNames: loads.map((l) => l.qty > 1 ? `${l.qty} \xD7 ${l.name}` : l.name),
    efficiency: eff
  };
}
function hoursText(h) {
  if (!Number.isFinite(h)) return "no limit";
  if (h < 1) return "under 1 hour";
  if (h >= 48) return `about ${Math.floor(h / 24)} days`;
  const r = Math.round(h);
  return `about ${r} hour${r === 1 ? "" : "s"}`;
}
function atLeastHoursText(h) {
  if (!Number.isFinite(h)) return "no limit";
  if (h < 1) return "under 1 hour";
  if (h >= 48) return `at least ${Math.floor(h / 24)} days`;
  const r = Math.floor(h);
  return `at least ${r} hour${r === 1 ? "" : "s"}`;
}
function cleanBackupLoads(raw) {
  if (!Array.isArray(raw)) return void 0;
  const num4 = (x, max) => {
    const n2 = typeof x === "number" ? x : typeof x === "string" ? parseFloat(x) : NaN;
    return Number.isFinite(n2) && n2 >= 0 ? Math.min(n2, max) : 0;
  };
  return raw.slice(0, 60).flatMap((x, i) => {
    if (typeof x !== "object" || x === null) return [];
    const r = x;
    const name2 = typeof r.name === "string" ? r.name.trim().slice(0, 60) : "";
    if (!name2) return [];
    return [
      {
        id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : `load-${i}`,
        name: name2,
        watts: num4(r.watts, 2e4),
        qty: Math.round(num4(r.qty, 100)),
        hoursPerDay: num4(r.hoursPerDay, 24),
        on: r.on === true,
        ...r.motor === true ? { motor: true } : {}
      }
    ];
  });
}

// src/load-list.ts
var APPLIANCE_PRESETS = [
  {
    key: "ac-1hp-inv",
    group: "Cooling",
    name: "Aircon 1 HP split, inverter",
    watts: 900,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true
  },
  {
    key: "ac-15hp-inv",
    group: "Cooling",
    name: "Aircon 1.5 HP split, inverter",
    watts: 1300,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true
  },
  {
    key: "ac-2hp-inv",
    group: "Cooling",
    name: "Aircon 2 HP split, inverter",
    watts: 1750,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true
  },
  {
    key: "ac-25hp-inv",
    group: "Cooling",
    name: "Aircon 2.5 HP split, inverter",
    watts: 2200,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.6,
    motor: true
  },
  {
    key: "ac-1hp-win",
    group: "Cooling",
    name: "Aircon 1 HP window, non-inverter",
    watts: 950,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true
  },
  {
    key: "ac-15hp-win",
    group: "Cooling",
    name: "Aircon 1.5 HP window, non-inverter",
    watts: 1350,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true
  },
  {
    key: "ac-2hp-split",
    group: "Cooling",
    name: "Aircon 2 HP split, non-inverter",
    watts: 1900,
    qty: 1,
    dayHours: 0,
    nightHours: 8,
    useFactor: 0.9,
    motor: true
  },
  {
    key: "fan-stand",
    group: "Cooling",
    name: "Electric fan (stand/desk)",
    watts: 60,
    qty: 1,
    dayHours: 4,
    nightHours: 8,
    useFactor: 1,
    motor: true
  },
  {
    key: "fan-ceiling",
    group: "Cooling",
    name: "Ceiling fan",
    watts: 75,
    qty: 1,
    dayHours: 4,
    nightHours: 6,
    useFactor: 1,
    motor: true
  },
  {
    key: "ref-inv",
    group: "Kitchen",
    name: "Refrigerator 2-door, inverter",
    watts: 150,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.4,
    motor: true
  },
  {
    key: "ref-noninv",
    group: "Kitchen",
    name: "Refrigerator 2-door, non-inverter",
    watts: 180,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.5,
    motor: true
  },
  {
    key: "freezer",
    group: "Kitchen",
    name: "Chest freezer",
    watts: 150,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.5,
    motor: true
  },
  {
    key: "rice-cooker",
    group: "Kitchen",
    name: "Rice cooker",
    watts: 600,
    qty: 1,
    dayHours: 0.5,
    nightHours: 0.5,
    useFactor: 1
  },
  {
    key: "induction",
    group: "Kitchen",
    name: "Induction cooker",
    watts: 1800,
    qty: 1,
    dayHours: 0.5,
    nightHours: 0.5,
    useFactor: 0.7
  },
  {
    key: "microwave",
    group: "Kitchen",
    name: "Microwave oven",
    watts: 1e3,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1
  },
  {
    key: "kettle",
    group: "Kitchen",
    name: "Electric kettle",
    watts: 1500,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1
  },
  {
    key: "oven",
    group: "Kitchen",
    name: "Electric oven / turbo broiler",
    watts: 1300,
    qty: 1,
    dayHours: 0.3,
    nightHours: 0.3,
    useFactor: 0.7
  },
  {
    key: "water-dispenser",
    group: "Kitchen",
    name: "Water dispenser (hot and cold)",
    watts: 500,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 0.15
  },
  {
    key: "washer-auto",
    group: "Laundry and cleaning",
    name: "Washing machine, automatic",
    watts: 500,
    qty: 1,
    dayHours: 1,
    nightHours: 0,
    useFactor: 1,
    motor: true
  },
  {
    key: "washer-twin",
    group: "Laundry and cleaning",
    name: "Washing machine, twin tub",
    watts: 400,
    qty: 1,
    dayHours: 1,
    nightHours: 0,
    useFactor: 1,
    motor: true
  },
  {
    key: "iron",
    group: "Laundry and cleaning",
    name: "Flat iron",
    watts: 1e3,
    qty: 1,
    dayHours: 0.3,
    nightHours: 0,
    useFactor: 0.6
  },
  {
    key: "vacuum",
    group: "Laundry and cleaning",
    name: "Vacuum cleaner",
    watts: 1200,
    qty: 1,
    dayHours: 0.2,
    nightHours: 0,
    useFactor: 1,
    motor: true
  },
  {
    key: "lights",
    group: "Lights and electronics",
    name: "LED bulb / tube",
    watts: 10,
    qty: 10,
    dayHours: 1,
    nightHours: 5,
    useFactor: 1
  },
  {
    key: "tv-43",
    group: "Lights and electronics",
    name: 'LED TV 43\u201350"',
    watts: 80,
    qty: 1,
    dayHours: 3,
    nightHours: 4,
    useFactor: 1
  },
  {
    key: "tv-55",
    group: "Lights and electronics",
    name: 'LED TV 55\u201365"',
    watts: 130,
    qty: 1,
    dayHours: 3,
    nightHours: 4,
    useFactor: 1
  },
  {
    key: "router",
    group: "Lights and electronics",
    name: "Wi-Fi router / modem",
    watts: 15,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1
  },
  {
    key: "laptop",
    group: "Lights and electronics",
    name: "Laptop",
    watts: 65,
    qty: 1,
    dayHours: 6,
    nightHours: 2,
    useFactor: 1
  },
  {
    key: "desktop",
    group: "Lights and electronics",
    name: "Desktop computer with monitor",
    watts: 250,
    qty: 1,
    dayHours: 6,
    nightHours: 2,
    useFactor: 1
  },
  {
    key: "phones",
    group: "Lights and electronics",
    name: "Phone charging",
    watts: 15,
    qty: 3,
    dayHours: 0,
    nightHours: 3,
    useFactor: 1
  },
  {
    key: "cctv",
    group: "Lights and electronics",
    name: "CCTV / NVR",
    watts: 40,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1
  },
  {
    key: "console",
    group: "Lights and electronics",
    name: "Game console",
    watts: 150,
    qty: 1,
    dayHours: 1,
    nightHours: 2,
    useFactor: 1
  },
  {
    key: "pump",
    group: "Water",
    name: "Water pump 0.5 HP",
    watts: 450,
    qty: 1,
    dayHours: 0.7,
    nightHours: 0.3,
    useFactor: 1,
    motor: true
  },
  {
    key: "pump-1hp",
    group: "Water",
    name: "Water pump 1 HP",
    watts: 900,
    qty: 1,
    dayHours: 0.7,
    nightHours: 0.3,
    useFactor: 1,
    motor: true
  },
  {
    key: "shower-heater",
    group: "Water",
    name: "Shower water heater",
    watts: 3500,
    qty: 1,
    dayHours: 0.2,
    nightHours: 0.1,
    useFactor: 1
  },
  {
    key: "ev-charger",
    group: "Other",
    name: "EV charger 7 kW (home wallbox)",
    watts: 7e3,
    qty: 1,
    dayHours: 0,
    nightHours: 2,
    useFactor: 1
  },
  {
    key: "aquarium",
    group: "Other",
    name: "Aquarium pump and light",
    watts: 20,
    qty: 1,
    dayHours: 12,
    nightHours: 12,
    useFactor: 1
  },
  {
    key: "hair-dryer",
    group: "Other",
    name: "Hair dryer",
    watts: 1200,
    qty: 1,
    dayHours: 0.1,
    nightHours: 0.1,
    useFactor: 1
  }
];
var STARTER = [
  ["lights", { backup: true }],
  ["ref-inv", { backup: true }],
  ["fan-stand", { qty: 2, backup: true }],
  ["ac-1hp-inv"],
  ["tv-43", { backup: true }],
  ["router", { backup: true }],
  ["phones", { backup: true }],
  ["rice-cooker"],
  ["washer-auto"],
  ["iron"],
  ["pump"]
];
function applianceFromPreset(key, id, patch = {}) {
  const p2 = APPLIANCE_PRESETS.find((x) => x.key === key);
  if (!p2) return null;
  const { key: _k, group: _g, ...rest } = p2;
  return { id, ...rest, ...patch };
}
function starterLoadList() {
  return STARTER.map(([key, patch], i) => applianceFromPreset(key, `${key}-${i}`, patch));
}
var DEFAULT_LOAD_ALLOWANCE = 0.1;
var clampH = (h) => Math.min(12, Math.max(0, Number.isFinite(h) ? h : 0));
var clampUse = (u) => Math.min(1, Math.max(0, Number.isFinite(u) ? u : 1));
var valid = (l) => l.watts > 0 && l.qty > 0;
function applianceKwh(l) {
  if (!valid(l)) return { dayKwh: 0, nightKwh: 0 };
  const kw = l.watts * l.qty * clampUse(l.useFactor) / 1e3;
  return {
    dayKwh: kw * clampH(l.dayHours),
    nightKwh: kw * clampH(l.nightHours)
  };
}
function loadListSummary(list, a) {
  const allowance = Math.max(0, a.loadAllowance ?? DEFAULT_LOAD_ALLOWANCE);
  const base5 = list.map((l) => {
    const k = applianceKwh(l);
    return {
      id: l.id,
      name: l.name,
      dayKwh: k.dayKwh,
      nightKwh: k.nightKwh,
      dailyKwh: k.dayKwh + k.nightKwh
    };
  });
  const listedDay = base5.reduce((s, r) => s + r.dayKwh, 0);
  const listedNight = base5.reduce((s, r) => s + r.nightKwh, 0);
  const listedDailyKwh = listedDay + listedNight;
  const rows = base5.map((r) => ({
    ...r,
    monthlyKwh: r.dailyKwh * a.daysPerMonth,
    share: listedDailyKwh > 0 ? r.dailyKwh / listedDailyKwh : 0
  }));
  const f2 = 1 + allowance;
  const dailyKwh = listedDailyKwh * f2;
  const monthlyKwh = dailyKwh * a.daysPerMonth;
  return {
    rows,
    listedDailyKwh,
    allowance,
    dayKwh: listedDay * f2,
    nightKwh: listedNight * f2,
    dailyKwh,
    monthlyKwh,
    nightShare: listedDailyKwh > 0 ? listedNight / listedDailyKwh : 0,
    monthlyPhp: monthlyKwh * a.ratePhpPerKwh,
    connectedKw: list.filter(valid).reduce((s, l) => s + l.watts * l.qty / 1e3, 0),
    biggest: [...rows].filter((r) => r.dailyKwh > 0).sort((x, y) => y.dailyKwh - x.dailyKwh).slice(0, 3)
  };
}
function backupLoadsFromAppliances(list) {
  return list.filter(valid).map((l) => ({
    id: l.id,
    name: l.name,
    watts: l.watts,
    qty: l.qty,
    hoursPerDay: Math.round((clampH(l.dayHours) + clampH(l.nightHours)) * clampUse(l.useFactor) * 100) / 100,
    on: !!l.backup,
    ...l.motor ? { motor: true } : {}
  }));
}
function applyLoadList(x) {
  const a = x.assumptions;
  if (a.usageSource !== "appliances" || !a.loadList?.length) return x;
  const s = loadListSummary(a.loadList, a);
  if (!(s.dailyKwh > 0)) return x;
  return {
    ...x,
    monthlyKwh: Math.round(s.monthlyKwh * 10) / 10,
    assumptions: {
      ...a,
      nightShare: Math.round(s.nightShare * 1e3) / 1e3,
      backupLoads: backupLoadsFromAppliances(a.loadList)
    }
  };
}
function cleanLoadList(raw) {
  if (!Array.isArray(raw)) return void 0;
  const num4 = (x, max, dflt = 0) => {
    const n2 = typeof x === "number" ? x : typeof x === "string" ? parseFloat(x) : NaN;
    return Number.isFinite(n2) && n2 >= 0 ? Math.min(n2, max) : dflt;
  };
  return raw.slice(0, 80).flatMap((x, i) => {
    if (typeof x !== "object" || x === null) return [];
    const r = x;
    const name2 = typeof r.name === "string" ? r.name.trim().slice(0, 60) : "";
    if (!name2) return [];
    return [
      {
        id: typeof r.id === "string" && r.id ? r.id.slice(0, 40) : `appliance-${i}`,
        name: name2,
        watts: num4(r.watts, 5e4),
        qty: Math.round(num4(r.qty, 200)),
        dayHours: num4(r.dayHours, 12),
        nightHours: num4(r.nightHours, 12),
        useFactor: num4(r.useFactor, 1, 1),
        ...r.backup === true ? { backup: true } : {},
        ...r.motor === true ? { motor: true } : {}
      }
    ];
  });
}

// src/assumptions.ts
var DEFAULT_ASSUMPTIONS = {
  ratePhpPerKwh: 16.82,
  rateDate: "2026-11",
  daysPerMonth: 30,
  peakSunHours: 4.5,
  derating: 0.8,
  nightShare: 0.4,
  batteryDoD: 0.9,
  chargeEfficiency: 0.95,
  coldVocFactor: 1.02,
  hotCellTempC: 70,
  mpptMinMargin: 0.1,
  targetOffsetGood: 0.8,
  targetOffsetBetter: 1,
  targetOffsetBest: 1,
  brownoutReserveKwh: 3,
  mountingSparesPct: 0.1,
  // 30 Nov 2026: typical PH values, not measured on site; editable per project.
  cloudyFactor: 0.5,
  rainyFactor: 0.2,
  // 30 Nov 2026: essential-loads panel (lights, ref, wifi, fans, one 1 HP aircon). A typical figure, not
  // measured; enter the client's real loads.
  backupLoadKw: 3,
  // 1 Dec 2026: brownout loads list (typical PH watts, editable); the ticked ones replace backupLoadKw.
  backupLoads: BACKUP_LOAD_PRESETS,
  backupEfficiency: DEFAULT_BACKUP_EFFICIENCY,
  // 1 Dec 2026: zero export stays the default (doc 02 §9, doc 04). Net metering (RA 9513, ERC net-metering rules)
  // credits each exported kWh at the DU's blended generation cost, not the retail rate. Proxy: Meralco's
  // generation charge for November 2026, ₱10.6349/kWh (Meralco GC table 11-2026). Re-check monthly.
  exportMode: "zero",
  exportCreditPhpPerKwh: 10.63,
  exportCreditDate: "2026-11",
  // 6 Dec 2026: Meralco Nov 2026 fixed metering ₱6.00 + fixed supply ₱17.00 per customer per month, + 12% VAT.
  // What stays on a Near-zero bill. Re-check monthly against the client's bill.
  fixedChargesPhpPerMonth: 25.76,
  fixedChargesDate: "2026-11",
  // 2 Dec 2026: usage from bills by default; 'appliances' builds it from the load list (new houses).
  usageSource: "bill",
  loadAllowance: DEFAULT_LOAD_ALLOWANCE
};
function withAssumptions(overrides = {}) {
  return { ...DEFAULT_ASSUMPTIONS, ...overrides };
}
function specificYield(a) {
  return a.peakSunHours * a.derating;
}
function defaultOrientationFactor(type, direction) {
  if (type !== "wall") return 1;
  if (direction === "N" || direction === "NE" || direction === "NW") return 0.3;
  return 0.5;
}

// src/consumption.ts
function consumptionFromMonthlyKwh(monthlyKwh, a) {
  const dailyKwh = monthlyKwh / a.daysPerMonth;
  const nightKwh = dailyKwh * a.nightShare;
  return {
    monthlyKwh,
    dailyKwh,
    nightKwh,
    dayKwh: dailyKwh - nightKwh,
    monthlyPhp: monthlyKwh * a.ratePhpPerKwh
  };
}
function consumptionFromBillPhp(billPhp, a) {
  if (!(a.ratePhpPerKwh > 0)) throw new Error("Rate must be > 0");
  return consumptionFromMonthlyKwh(billPhp / a.ratePhpPerKwh, a);
}
function consumptionFromBills(bills, a) {
  const recent = bills.slice(-12);
  if (recent.length === 0) throw new Error("At least one bill is required");
  const kwhs = recent.map((b2) => {
    if (b2.kwh != null) return b2.kwh;
    if (b2.amountPhp != null) return b2.amountPhp / a.ratePhpPerKwh;
    throw new Error(`Bill ${b2.period} has neither kWh nor amount`);
  });
  const avg = kwhs.reduce((s, x) => s + x, 0) / kwhs.length;
  return consumptionFromMonthlyKwh(avg, a);
}

// src/production.ts
function minimumKwp(dailyKwh, a) {
  return dailyKwh / specificYield(a);
}
function panelsForKwp(kwp, panel) {
  return Math.ceil(kwp * 1e3 / panel.watts - 1e-9);
}
function production(arrays, surfaces, panel, a) {
  const y = specificYield(a);
  const bySurface = arrays.map((arr) => {
    const s = surfaces.find((x) => x.id === arr.surfaceId);
    if (!s) throw new Error(`Unknown surface ${arr.surfaceId}`);
    return {
      surfaceId: arr.surfaceId,
      panels: arr.panels,
      dailyKwh: arr.panels * panel.watts / 1e3 * y * s.orientationFactor
    };
  });
  const panels = bySurface.reduce((s, x) => s + x.panels, 0);
  const dailyKwh = bySurface.reduce((s, x) => s + x.dailyKwh, 0);
  return {
    panels,
    kWp: panels * panel.watts / 1e3,
    dailyKwh,
    monthlyKwh: dailyKwh * a.daysPerMonth,
    bySurface
  };
}
function offset(prodMonthlyKwh, usageMonthlyKwh) {
  return prodMonthlyKwh / usageMonthlyKwh;
}
function surplus(prodDailyKwh, dayLoadKwh) {
  return Math.max(0, prodDailyKwh - dayLoadKwh);
}
function panelCode(p2) {
  const words = (p2.model.startsWith(`${p2.brand} `) ? p2.model.slice(p2.brand.length) : p2.model).trim().split(/\s+/);
  return words.find((w) => w.length >= 5 && /[A-Z]/.test(w) && /\d/.test(w)) ?? "";
}
function panelLabel(p2) {
  const code = panelCode(p2);
  return `${p2.brand}${code ? ` ${code}` : ""} ${p2.watts} W`;
}

// src/strings.ts
function designDcLimitV(inv) {
  return inv.standbyDcV != null ? Math.min(inv.maxDcV, inv.standbyDcV) : inv.maxDcV;
}
function stringVocCold(series, panel, a) {
  return series * panel.vocV * a.coldVocFactor;
}
function hotVmpFactor(panel, a) {
  const coeff = panel.tempCoeffVmpPct ?? panel.tempCoeffPmaxPct ?? -0.3;
  return 1 + coeff / 100 * (a.hotCellTempC - 25);
}
function stringVmpHot(series, panel, a) {
  return series * panel.vmpV * hotVmpFactor(panel, a);
}
function maxSeries(panel, inv, a) {
  return Math.floor((designDcLimitV(inv) - 1e-9) / (panel.vocV * a.coldVocFactor));
}
function minSeries(panel, inv, a) {
  const need2 = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
  return Math.max(1, Math.ceil(need2 / (panel.vmpV * hotVmpFactor(panel, a))));
}
function mpptLimits(inv, mppt) {
  const o = inv.mppts?.[mppt - 1];
  return {
    inputs: o?.inputs ?? inv.inputsPerMppt,
    maxInputCurrentA: o?.maxInputCurrentA ?? inv.maxInputCurrentPerMpptA,
    maxIscA: o?.maxIscA ?? inv.maxIscPerMpptA
  };
}
function totalInputs(inv) {
  let n2 = 0;
  for (let m = 1; m <= inv.mpptCount; m++) n2 += mpptLimits(inv, m).inputs;
  return n2;
}
function summariseMppts(strings, panel, a) {
  const mppts = [...new Set(strings.map((s) => s.mppt))].sort((x, y) => x - y);
  return mppts.map((m) => {
    const ss = strings.filter((s) => s.mppt === m);
    const inputs = [...new Set(ss.map((s) => s.input))].sort((x, y) => x - y);
    return {
      mppt: m,
      strings: ss,
      vocColdV: Math.max(...ss.map((s) => stringVocCold(s.series, panel, a))),
      vmpHotV: Math.min(...ss.map((s) => stringVmpHot(s.series, panel, a))),
      iscTotalA: ss.length * panel.iscA,
      impTotalA: ss.length * panel.impA,
      perInput: inputs.map((i) => {
        const n2 = ss.filter((s) => s.input === i).length;
        return { input: i, strings: n2, iscA: n2 * panel.iscA, impA: n2 * panel.impA };
      }),
      surfaceIds: [...new Set(ss.flatMap((s) => [s.surfaceId, ...s.alsoSurfaceIds ?? []]))]
    };
  });
}
function sameOrientation(x, y) {
  if (x.orientationFactor !== y.orientationFactor) return false;
  return x.direction === y.direction || x.direction === "unknown" || y.direction === "unknown";
}
function equalSplits(n2, nMin, nMax) {
  const out = [];
  for (let k = 1; k <= n2; k++) if (n2 % k === 0 && n2 / k >= nMin && n2 / k <= nMax) out.push({ k, len: n2 / k });
  return out;
}
var StringAllocator = class {
  constructor(panel, inv, a) {
    this.panel = panel;
    this.inv = inv;
    this.a = a;
    this.nMin = minSeries(panel, inv, a);
    this.nMax = maxSeries(panel, inv, a);
    this.slots = Array.from({ length: inv.mpptCount }, (_, i) => ({ mppt: i + 1, surfaces: [], len: null, used: 0 }));
  }
  nMin;
  nMax;
  slots;
  strings = [];
  /**
   * Where n panels of this surface could go, or null. Does not commit.
   * One MPPT if possible; otherwise a large surface spreads its equal strings over several MPPTs
   * (each string still on its own input, each MPPT holding one string length and one orientation).
   */
  fit(surface, n2) {
    const cap = (s) => mpptLimits(this.inv, s.mppt).inputs;
    const maxA = (s) => mpptLimits(this.inv, s.mppt).maxInputCurrentA;
    const compatible = (s, len) => s.used === 0 || s.len === len && s.used < cap(s) && s.surfaces.every((x) => sameOrientation(x, surface));
    const splits = equalSplits(n2, this.nMin, this.nMax);
    const clipped = (s, k) => (s.used + k) * this.panel.impA > maxA(s);
    let fallback = null;
    for (const { k, len } of splits) {
      const empties = this.slots.filter((s) => s.used === 0 && k <= cap(s));
      const empty = [...empties].sort((x, y) => cap(x) - cap(y) || maxA(x) - maxA(y)).find((s) => !clipped(s, k)) ?? empties[0];
      if (empty) {
        if (!clipped(empty, k)) return { len, parts: [{ mppt: empty.mppt, k }] };
        fallback ??= { len, parts: [{ mppt: empty.mppt, k }] };
        continue;
      }
      const shared = this.slots.find((s) => s.used > 0 && s.len === len && s.used + k <= cap(s) && s.surfaces.every((x) => sameOrientation(x, surface)));
      if (shared) {
        if (!clipped(shared, k)) return { len, parts: [{ mppt: shared.mppt, k }] };
        fallback ??= { len, parts: [{ mppt: shared.mppt, k }] };
      }
    }
    const limit = (s) => Math.max(1, Math.min(cap(s), Math.floor(maxA(s) / this.panel.impA)));
    for (const { k, len } of splits) {
      const take = /* @__PURE__ */ new Map();
      let left = k;
      const order = [...this.slots.filter((s) => s.used === 0), ...this.slots.filter((s) => s.used > 0)].filter((s) => compatible(s, len));
      for (const room of [(s) => Math.max(0, limit(s) - s.used), (s) => cap(s) - s.used]) {
        for (const s of order) {
          if (left === 0) break;
          const n3 = Math.min(left, room(s) - (take.get(s.mppt) ?? 0));
          if (n3 > 0) {
            take.set(s.mppt, (take.get(s.mppt) ?? 0) + n3);
            left -= n3;
          }
        }
      }
      const parts = [...take].map(([mppt, n3]) => ({ mppt, k: n3 }));
      const clippedParts = parts.filter((x) => clipped(this.slots[x.mppt - 1], x.k)).length;
      if (left === 0 && parts.length > 1 && (!fallback || clippedParts === 0)) return { len, parts };
    }
    return this.mixedFit(surface, n2, clipped) ?? fallback;
  }
  /** n panels as strings of different lengths on different MPPTs (one length per MPPT); fewest strings first. */
  mixedFit(surface, n2, clipped) {
    const usable = this.slots.filter((s) => s.used === 0 || s.used < mpptLimits(this.inv, s.mppt).inputs && s.surfaces.every((x) => sameOrientation(x, surface)));
    let best = null;
    const better = (a, b2) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b2[i]) return a[i] < b2[i];
      return false;
    };
    const walk = (i, left, parts) => {
      if (left === 0) {
        if (parts.length < 2 || new Set(parts.map((p2) => p2.len)).size < 2) return;
        const strings = parts.reduce((t, p2) => t + p2.k, 0);
        const clips = parts.filter((p2) => clipped(this.slots[p2.mppt - 1], p2.k)).length;
        const lens2 = parts.map((p2) => p2.len);
        const score = [clips, strings, parts.length, Math.max(...lens2) - Math.min(...lens2), -Math.min(...lens2)];
        if (!best || better(score, best.score)) best = { parts: [...parts], score };
        return;
      }
      if (i >= usable.length) return;
      walk(i + 1, left, parts);
      const s = usable[i];
      const room = mpptLimits(this.inv, s.mppt).inputs - s.used;
      const lens = s.used > 0 && s.len != null ? [s.len] : Array.from({ length: this.nMax - this.nMin + 1 }, (_, j) => this.nMin + j);
      for (const len of lens)
        for (let k = 1; k <= room && k * len <= left; k++) walk(i + 1, left - k * len, [...parts, { mppt: s.mppt, k, len }]);
    };
    if (this.nMin <= this.nMax) walk(0, n2, []);
    const found = best;
    return found ? { len: Math.max(...found.parts.map((p2) => p2.len)), parts: found.parts } : null;
  }
  /** An MPPT is free, or one already holds only panels facing the same way and has an input left. */
  hasRoomFor(surface) {
    return this.slots.some((s) => s.used === 0 || s.used < mpptLimits(this.inv, s.mppt).inputs && s.surfaces.every((x) => sameOrientation(x, surface)));
  }
  place(surface, n2) {
    const f2 = this.fit(surface, n2);
    if (!f2) return false;
    for (const part of f2.parts) {
      const slot = this.slots[part.mppt - 1];
      const len = part.len ?? f2.len;
      for (let i = 0; i < part.k; i++) {
        slot.used += 1;
        this.strings.push({ surfaceId: surface.id, series: len, mppt: part.mppt, input: slot.used });
      }
      slot.len = len;
      slot.surfaces.push(surface);
    }
    return true;
  }
};
function proposeStrings(arrays, surfaces, panel, inv, a) {
  const alloc = new StringAllocator(panel, inv, a);
  const unstrung = [];
  const ordered = [...arrays].filter((x) => x.panels > 0).map((x) => ({ ...x, s: surfaces.find((s) => s.id === x.surfaceId) })).sort((x, y) => y.panels * (y.s?.orientationFactor ?? 0) - x.panels * (x.s?.orientationFactor ?? 0));
  for (const arr of ordered) {
    if (!arr.s) throw new Error(`Unknown surface ${arr.surfaceId}`);
    if (!alloc.place(arr.s, arr.panels)) unstrung.push({ surfaceId: arr.surfaceId, panels: arr.panels });
  }
  return { strings: alloc.strings, unstrung };
}

// src/protection-sizes.ts
var STANDARD_FUSES_A = [10, 12, 15, 16, 20, 25, 30, 32];
var STRING_FUSE_FACTOR = 1.56;
function stringFuseA(panel) {
  const min = STRING_FUSE_FACTOR * panel.iscA;
  const f2 = STANDARD_FUSES_A.find((x) => x >= min);
  if (f2 == null) return null;
  if (panel.maxSeriesFuseA != null && f2 > panel.maxSeriesFuseA) return null;
  return f2;
}
var PV_CABLE_MM2 = 6;
var EGC_TABLE = [
  [15, 2],
  [20, 3.5],
  [60, 5.5],
  [100, 8],
  [200, 14],
  [300, 22],
  [400, 30],
  [500, 38],
  [600, 50],
  [800, 60]
];
function egcMm2(ocpdA) {
  return (EGC_TABLE.find(([a]) => a >= ocpdA - 1e-9) ?? EGC_TABLE[EGC_TABLE.length - 1])[1];
}

// src/bom.ts
function priceLine(itemId, qty, section, prices, source = "engine") {
  const p2 = prices.find((x) => x.itemId === itemId);
  return {
    itemId,
    description: p2?.description ?? itemId,
    section,
    qty,
    unitPricePhp: p2?.unitPricePhp ?? null,
    supplier: p2?.supplier ?? null,
    source,
    priceDate: p2?.priceDate,
    ...p2 ? minQtyNote(p2, qty) : {}
  };
}
function totalBom(lines) {
  const sectionTotals = {};
  const bySupplier = {};
  let totalPhp = 0;
  for (const l of lines) {
    if (l.unitPricePhp == null || l.qty === 0) continue;
    const amt = l.qty * l.unitPricePhp;
    sectionTotals[l.section] = (sectionTotals[l.section] ?? 0) + amt;
    const sup = l.supplier ?? "unknown";
    bySupplier[sup] = (bySupplier[sup] ?? 0) + amt;
    totalPhp += amt;
  }
  return { lines, sectionTotals, bySupplier, totalPhp, unpricedLines: lines.filter((l) => l.unitPricePhp == null) };
}
var PRICE_GROUPS = [
  {
    name: "mounting",
    basket: {
      "goomax-rail-2400": 2,
      "goomax-lfoot-tek75": 6,
      "goomax-mid-30": 14,
      "goomax-end-30": 4,
      "goomax-splice": 1,
      "goomax-ground-lug": 2,
      "goomax-earth-clip": 8
    }
  }
];
function minQtyNote(p2, qty) {
  const notes2 = [
    p2.minQty && qty < p2.minQty ? `${p2.supplier} gives this price from ${p2.minQty} pcs; this job needs ${qty}. Ask for the per-piece price.` : "",
    // Supplier regions (2026-12-04): no supplier serving the job's region has it.
    p2.shipFrom ? `From ${p2.shipFrom}, add shipping: no supplier in this job's region has it.` : ""
  ].filter(Boolean);
  return notes2.length ? { note: notes2.join(" ") } : {};
}
function pickPrices(offers, groups = PRICE_GROUPS, qty = {}) {
  const all = /* @__PURE__ */ new Map();
  for (const o of offers) all.set(o.itemId, [...all.get(o.itemId) ?? [], o]);
  const byItem = /* @__PURE__ */ new Map();
  for (const [id, xs] of all) {
    const ok = xs.filter((o) => !o.minQty || (qty[id] ?? 0) >= o.minQty);
    byItem.set(id, ok.length ? ok : xs);
  }
  const best = (xs) => [...xs].sort((a, b2) => a.unitPricePhp - b2.unitPricePhp || b2.priceDate.localeCompare(a.priceDate))[0];
  const chosen = /* @__PURE__ */ new Map();
  for (const g of groups) {
    const items = Object.keys(g.basket);
    const suppliers = [...new Set(items.flatMap((id) => (byItem.get(id) ?? []).map((o) => o.supplier)))];
    const full = suppliers.filter((s) => items.every((id) => byItem.get(id)?.some((o) => o.supplier === s))).map((s) => {
      const set = items.map((id) => best(byItem.get(id).filter((o) => o.supplier === s)));
      return { set, cost: set.reduce((sum, o) => sum + o.unitPricePhp * g.basket[o.itemId], 0) };
    }).sort((a, b2) => a.cost - b2.cost)[0];
    for (const o of full?.set ?? []) chosen.set(o.itemId, o);
  }
  for (const [id, xs] of byItem) if (!chosen.has(id)) chosen.set(id, best(xs));
  return [...chosen.values()];
}

// src/mounting.ts
var DEFAULT_MOUNTING = {
  railLengthMm: 2400,
  gapMm: 20,
  lFootSpacingMm: 1200,
  tekScrewsPerLFoot: 2,
  sparesPct: 0.1
};
function rowLengthMm(row, panel, gapMm) {
  const across = row.orientation === "portrait" ? panel.widthMm : panel.lengthMm;
  return row.panels * across + (row.panels - 1) * gapMm;
}
function mountingQuantities(rows, panel, opt = DEFAULT_MOUNTING) {
  let rails = 0;
  let splices = 0;
  let lFeet = 0;
  let mid = 0;
  let end = 0;
  const lengths = [];
  for (const row of rows) {
    if (row.panels <= 0) continue;
    const L = rowLengthMm(row, panel, opt.gapMm);
    lengths.push(L);
    const railsPerRun = Math.ceil(L / opt.railLengthMm - 1e-9);
    rails += 2 * railsPerRun;
    splices += 2 * (railsPerRun - 1);
    lFeet += 2 * Math.ceil(L / opt.lFootSpacingMm - 1e-9);
    mid += 2 * (row.panels - 1);
    end += 4;
  }
  const railRuns = 2 * lengths.length;
  const base5 = {
    rails,
    splices,
    lFeet,
    tekScrews: lFeet * opt.tekScrewsPerLFoot,
    midClamps: mid,
    endClamps: end,
    groundingLugs: railRuns,
    earthingClips: mid,
    railRuns
  };
  const sp2 = (n2) => n2 + Math.round(n2 * opt.sparesPct);
  const lFeetS = sp2(lFeet);
  return {
    rails,
    splices: sp2(splices),
    lFeet: lFeetS,
    tekScrews: lFeetS * opt.tekScrewsPerLFoot,
    midClamps: sp2(mid),
    endClamps: sp2(end),
    groundingLugs: railRuns,
    earthingClips: sp2(mid),
    railRuns,
    base: base5,
    rowLengthsMm: lengths
  };
}
function rowsFromArrays(arrays, perRow = 7) {
  const rows = [];
  for (const a of arrays) {
    let left = a.panels;
    const nRows = Math.ceil(left / perRow);
    for (let r = 0; r < nRows; r++) {
      const n2 = Math.ceil(left / (nRows - r));
      rows.push({ surfaceId: a.surfaceId, panels: n2, orientation: "portrait" });
      left -= n2;
    }
  }
  return rows;
}

// src/catalog/inverter-currents-2026-11-30.ts
var INVERTER_CURRENTS = {
  "deye-sun-12k-sg01lp1": { maxAcOutputA: 57.4, maxAcInputA: 60, acPassThroughA: 100, maxBatteryCurrentA: 220 },
  "deye-sun-14k-sg01lp1": { maxAcOutputA: 67, maxAcInputA: 70, acPassThroughA: 100, maxBatteryCurrentA: 250 },
  "deye-sun-16k-sg01lp1": { maxAcOutputA: 76.5, maxAcInputA: 80, acPassThroughA: 100, maxBatteryCurrentA: 290 },
  "deye-sun-6k-sg05lp1": { maxAcOutputA: 28.7, maxAcInputA: 30, acPassThroughA: 40, maxBatteryCurrentA: 135 },
  "deye-sun-8k-sg05lp1": { maxAcOutputA: 38.3, maxAcInputA: 40, acPassThroughA: 50, maxBatteryCurrentA: 190 },
  "deye-sun-10k-sg05lp1": { maxAcOutputA: 47.9, maxAcInputA: 50, acPassThroughA: 50, maxBatteryCurrentA: 210 },
  "goodwe-hybrid-6k": { maxAcOutputA: 30, maxAcInputA: 40, maxBatteryCurrentA: 140 },
  "goodwe-hybrid-8k": { maxAcOutputA: 40, maxAcInputA: 75, maxBatteryCurrentA: 160 },
  "goodwe-hybrid-10k": { maxAcOutputA: 50, maxAcInputA: 75, maxBatteryCurrentA: 200 },
  "goodwe-gw12k-es-c10": { maxAcOutputA: 60, maxAcInputA: 75, maxBatteryCurrentA: 240 }
};

// src/bom-builder.ts
var BOM_ITEMS = {
  rail: "goomax-rail-2400",
  lFoot: "goomax-lfoot-tek75",
  midClamp: "goomax-mid-30",
  endClamp: "goomax-end-30",
  splice: "goomax-splice",
  lug: "goomax-ground-lug",
  clip: "goomax-earth-clip",
  dc6Red: "leader-dc6-red-100m",
  dc6Black: "leader-dc6-black-100m",
  mc4: "mc4-6mm-pair"
};
var BOX_TO_INVERTER_M = 3;
var BYPASS_A = [63, 80, 100, 125, 160, 200, 250];
var INSTALL_TOOLS = [
  { item: "MC4 crimp tool + spanners", spec: "For 2.5\u20136 mm\xB2 MC4 contacts" },
  { item: "Hydraulic lug crimper", spec: "Hexagonal dies 16\u2013120 mm\xB2", note: "For battery and AC lugs" },
  { item: "Cable cutter", spec: "Ratchet type, up to 120 mm\xB2" },
  { item: "DC clamp meter / multimeter", spec: "CAT III 1,000 V DC", note: "Check string Voc and polarity before connecting" },
  { item: "Insulation tester (megger)", spec: "500 V / 1,000 V", note: "Insulation test of PV strings" },
  { item: "Earth resistance tester", spec: "3-pole", note: "Confirm < 5 \u03A9" },
  { item: "Torque screwdriver / wrench", spec: "Per terminal specs", note: "Loose battery lugs are a fire risk" }
];
var nextUp = (sizes, min) => sizes.find((x) => x >= min - 1e-9) ?? sizes[sizes.length - 1];
var BATTERY_CABLE_A = [
  [16, 91],
  [25, 123],
  [35, 154],
  [50, 188],
  [70, 244],
  [95, 298],
  [120, 349],
  [150, 400],
  [185, 455]
];
var THHN_A = [
  [3.5, 25],
  [5.5, 35],
  [8, 50],
  [14, 65],
  [22, 85],
  [30, 100],
  [38, 115],
  [50, 130],
  [60, 150],
  [80, 175],
  [100, 200]
];
var AC_BREAKERS_A = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125];
var DC_MCCB_A = [125, 160, 180, 200, 225, 250, 300, 350, 400, 500, 630];
var CLASS_T_FUSES_A = [100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400];
function inverterCurrents(inv) {
  const t = INVERTER_CURRENTS[inv.id];
  return {
    maxAcOutputA: inv.maxAcOutputA ?? t?.maxAcOutputA,
    maxAcInputA: inv.maxAcInputA ?? t?.maxAcInputA,
    acPassThroughA: inv.acPassThroughA ?? t?.acPassThroughA,
    maxBatteryCurrentA: inv.maxBatteryCurrentA ?? t?.maxBatteryCurrentA
  };
}
function batteryProtection(inv, battery, batteryCount) {
  const invA = inverterCurrents(inv).maxBatteryCurrentA ?? inv.acKw * 1e3 / 48;
  const perBatteryA = battery?.maxDischargeA ?? invA / Math.max(1, batteryCount);
  const currentA = Math.min(invA, perBatteryA * Math.max(1, batteryCount));
  const needA = 1.25 * currentA;
  const cable = BATTERY_CABLE_A.find(([, a]) => a >= needA - 1e-9) ?? BATTERY_CABLE_A[BATTERY_CABLE_A.length - 1];
  return {
    currentA,
    needA,
    mm2: cable[0],
    cableA: cable[1],
    mccbA: nextUp(DC_MCCB_A, needA),
    fuseA: nextUp(CLASS_T_FUSES_A, 1.25 * Math.min(perBatteryA, currentA))
  };
}
function batteryCableMm2(inverterKw) {
  const b2 = batteryProtection({ id: "", acKw: inverterKw }, void 0, 1);
  return { currentA: b2.currentA, mm2: b2.mm2 };
}
function acProtection(inv) {
  const rated = inv.acKw * 1e3 / 230;
  const c = inverterCurrents(inv);
  const currentA = Math.max(c.maxAcOutputA ?? rated, c.maxAcInputA ?? rated);
  const needA = 1.25 * currentA;
  const wire2 = THHN_A.find(([, a]) => a >= needA - 1e-9) ?? THHN_A[THHN_A.length - 1];
  return { currentA, needA, breakerA: nextUp(AC_BREAKERS_A, needA), mm2: wire2[0], wireA: wire2[1], passThroughA: c.acPassThroughA };
}
var bypassSwitchA = (ac) => nextUp(BYPASS_A, Math.max(ac.breakerA, ac.passThroughA ?? 0));
var ATS_A = [63, 100, 125, 160, 200, 250];
function transferSwitch(ac, a) {
  const ats = a.transferSwitch === "ats";
  return { ats, ratingA: ats ? nextUp(ATS_A, Math.max(ac.breakerA, ac.passThroughA ?? 0)) : bypassSwitchA(ac) };
}
var rccbRatingA = (ac) => Math.max(63, ac.breakerA);
function buildBom(i) {
  const p2 = i.prices;
  const lines = [];
  const add = (l) => {
    if (l.qty > 0) lines.push(l);
  };
  const elsewhere = (itemId, description, qty, section, priceIds = [itemId]) => {
    const pr = priceIds.map((id) => p2.find((x) => x.itemId === id)).find(Boolean);
    return pr ? { itemId, ...pr.itemId !== itemId ? { pricedItemId: pr.itemId } : {}, description: `${pr.description} (${description})`, section, qty, unitPricePhp: pr.unitPricePhp, supplier: pr.supplier, source: "engine", priceDate: pr.priceDate, ...minQtyNote(pr, qty) } : { itemId, description, section, qty, unitPricePhp: null, supplier: null, source: "engine" };
  };
  add({ ...priceLine(i.panel.id, i.totalPanels, "panels", p2), description: `${panelLabel(i.panel)} panel` });
  add({ ...priceLine(i.inverter.id, 1, "inverter", p2), description: i.inverter.model });
  if (i.battery) add({ ...priceLine(i.battery.id, i.batteryCount, "battery", p2), description: i.battery.model });
  const m = mountingQuantities(i.rows, i.panel, i.mounting ?? DEFAULT_MOUNTING);
  add(priceLine(BOM_ITEMS.rail, m.rails, "mounting", p2));
  add(priceLine(BOM_ITEMS.splice, m.splices, "mounting", p2));
  add(priceLine(BOM_ITEMS.lFoot, m.lFeet, "mounting", p2));
  add(priceLine(BOM_ITEMS.midClamp, m.midClamps, "mounting", p2));
  add(priceLine(BOM_ITEMS.endClamp, m.endClamps, "mounting", p2));
  add(priceLine(BOM_ITEMS.lug, m.groundingLugs, "mounting", p2));
  add(priceLine(BOM_ITEMS.clip, m.earthingClips, "mounting", p2));
  const nStrings = i.strings.length;
  const runM = i.pvRunPerStringM ?? 25;
  const rolls = Math.ceil(nStrings * (runM + BOX_TO_INVERTER_M) / 100);
  add(priceLine(BOM_ITEMS.dc6Red, rolls, "dc", p2));
  add(priceLine(BOM_ITEMS.dc6Black, rolls, "dc", p2));
  add(priceLine(BOM_ITEMS.mc4, 4 * nStrings, "dc", p2));
  const routes = Math.max(1, Math.ceil(nStrings / 2));
  if (nStrings > 0) {
    add(elsewhere("roof-conduit", `Conduit 25 mm (1"), UV-rated PVC or IMC, 3 m lengths (\u2248 ${runM} m roof-to-box run per route; adjust to the actual route)`, routes * (Math.ceil(runM / 3) + 1), "dc"));
    add(elsewhere("conduit-fittings-25", "Conduit fittings 25 mm: couplings, elbows, LB, connectors, straps (lot)", 1, "dc"));
    add(elsewhere("flex-conduit-25", "Liquid-tight flexible conduit 25 mm with connectors, in metres (at the array transition)", 3 * routes, "dc"));
    add(elsewhere("roof-junction-box", "Roof junction box IP65, \u2248 150 \xD7 150 mm with glands (where PV cables enter the conduit)", routes, "dc"));
    add(elsewhere("cable-ties", "Cable ties, UV-resistant black nylon 300 mm, pc", 100 * nStrings, "dc"));
    add(elsewhere("pv-cable-clips", "Stainless steel PV cable clips for the rail edge, pc", Math.ceil(3.5 * i.totalPanels / 10) * 10, "dc"));
  }
  const mppts = new Set(i.strings.map((s) => s.mppt)).size;
  const maxVoc = Math.max(0, ...i.strings.map((s) => stringVocCold(s.series, i.panel, i.assumptions)));
  const fuse = stringFuseA(i.panel);
  if (nStrings > 0) {
    add(elsewhere("pv-combiner-box", `PV disconnect box: IP65 polycarbonate enclosure, ${nStrings}-in / ${nStrings}-out, \u2248 12-way DIN`, 1, "protection"));
    add(elsewhere("din-rail", "DIN rail 35 mm, galvanized", 1, "protection"));
  }
  add(elsewhere("pv-string-fuse", fuse ? `gPV string fuse ${fuse} A, 1000 V DC, with holder (+ and \u2212 of each string)` : "gPV string fuse \u2014 no standard size fits, check panel datasheet", 2 * nStrings, "protection", fuse ? [`pv-string-fuse-${fuse}`] : []));
  if (fuse) add(elsewhere("pv-string-fuse-spare", `Spare gPV fuse ${fuse} A, 1000 V DC (one set of spares)`, 2 * nStrings, "protection", [`pv-string-fuse-${fuse}`]));
  add(elsewhere("dc-isolator", "DC isolator 1000 V, \u2265 32 A, 2-pole (1 per string)", nStrings, "protection"));
  const spdV = Math.ceil(1.2 * maxVoc);
  add(elsewhere("dc-spd", `DC SPD Type 2, Ucpv \u2265 ${spdV} V, Imax 40 kA`, mppts, "protection", [...spdV <= 600 ? ["dc-spd-600v"] : [], ...spdV <= 800 ? ["dc-spd-800v"] : []]));
  if (nStrings > 0) {
    add(elsewhere("cable-gland-m20", "Cable glands M20 / PG13.5, IP68, for 6 mm\xB2 PV cable (2 in + 2 out per string)", 4 * nStrings, "protection"));
    add(elsewhere("earth-terminal-bar", "Earth terminal bar, brass 6-way, insulated mount (in the PV disconnect box)", 1, "protection"));
    add(elsewhere("ferrules-6", "Insulated ferrules / pin lugs for 6 mm\xB2, pack", 1, "protection"));
    add(elsewhere("pv-labels", `Labels "PV DC \u2014 DANGER, ${Math.ceil(maxVoc / 50) * 50} V", string ID tags (PEC labeling), set`, 1, "protection"));
  }
  add(elsewhere("inverter-wall-backing", "Inverter wall backing: fiber-cement board or steel plate, non-combustible", 1, "inverter"));
  add(elsewhere("anchor-bolts-m10", "Anchor bolts M8 or M10 expansion, pc (inverter \u2248 30\u201335 kg)", 6, "inverter"));
  add(elsewhere("ct-extension-cable", "CT extension cable CAT6 outdoor, shielded, in metres (only if the CT is far from the inverter)", 15, "inverter"));
  if (i.battery && i.batteryCount > 0) {
    const b2 = batteryProtection(i.inverter, i.battery, i.batteryCount);
    const amps = `${Math.round(b2.currentA)} A \xD7 1.25 = ${Math.round(b2.needA)} A`;
    add(elsewhere("battery-cable", `Battery cable ${b2.mm2} mm\xB2 flexible copper (${amps}; \u2248 ${b2.cableA} A at 40 \xB0C), red + black, < 2 m each, equal lengths, in metres`, 4 * i.batteryCount, "protection", [`battery-cable-${b2.mm2}`]));
    add(elsewhere("battery-mccb", `DC MCCB 2-pole ${b2.mccbA} A at inverter (${amps})`, 1, "protection", [`battery-mccb-${b2.mccbA}`, ...b2.mccbA === 250 ? ["battery-mccb"] : []]));
    add(elsewhere("battery-fuse", `Class T / NH fuse ${b2.fuseA} A with holder, per battery (\u2265 1.25 \xD7 battery max current)`, i.batteryCount, "protection"));
    if (i.batteryCount > 1) add(elsewhere("battery-busbar", `Busbar \u2265 ${Math.max(400, b2.mccbA)} A for parallel battery packs`, 1, "protection"));
    add(elsewhere("battery-rack", "Battery rack / stand or wall bracket, elevated off the floor (skip if included with the battery)", i.batteryCount, "battery"));
    add(elsewhere("battery-lugs", `Copper tube lugs ${b2.mm2} mm\xB2, M8 and M10 hole (match the terminals), pc incl. spares`, Math.ceil((4 * i.batteryCount + 8) * 1.25), "battery", [`battery-lug-${b2.mm2}`]));
    add(elsewhere("heat-shrink-battery", `Heat-shrink tubing red and black for ${b2.mm2} mm\xB2 lugs, set`, 1, "battery"));
    add(elsewhere("battery-comms-cable", "Battery comms cable CAT6 / manufacturer BMS cable (battery to inverter + links between batteries; often included)", i.batteryCount, "battery"));
  }
  const ac = acProtection(i.inverter);
  const acAmps = `${Math.round(ac.currentA * 10) / 10} A \xD7 1.25 = ${Math.round(ac.needA)} A`;
  const pass = ac.passThroughA ? `; whole house through the inverter: size to the main breaker, up to the ${ac.passThroughA} A pass-through` : "";
  add(elsewhere(`ac-mcb-${ac.breakerA}`, `MCB ${ac.breakerA} A 2-pole: solar feed, bypass feed and load-out (${acAmps}, essential-loads panel${pass})`, 3, "ac"));
  add(elsewhere(`thhn-${ac.mm2}`, `THHN ${ac.mm2} mm\xB2 (L + N, ${ac.wireA} A at 75 \xB0C), in metres`, 20, "ac"));
  const ts = transferSwitch(ac, i.assumptions);
  add(elsewhere("solar-ac-panel", "Solar AC panel: metal panelboard 12\u201318 way with main lugs (houses the grid/load breakers, bypass switch and AC SPD)", 1, "ac"));
  if (ts.ats) {
    const p4 = i.inverter.phase === "three";
    add(elsewhere(p4 ? `ats-4p-${ts.ratingA}` : `ats-2p-${ts.ratingA}`, `Automatic transfer switch (ATS) ${p4 ? "4-pole" : "2-pole"} ${ts.ratingA} A, ${p4 ? "400" : "230"} V 60 Hz, break-before-make, with manual handle (normal = inverter backup, reserve = grid)`, 1, "ac"));
  } else add(elsewhere("bypass-switch", `Manual bypass switch, 2-pole changeover (I-0-II) ${ts.ratingA} A (backup loads from the inverter OR straight from the grid during maintenance)`, 1, "ac"));
  add(elsewhere("ac-spd", "AC SPD Type 2, 2-pole (L+N), 275 V, Imax 40 kA (1 at the solar AC panel, 1 at the backup panel)", 2, "ac"));
  add(elsewhere("backup-panel", "Backup (essential) loads panel, panelboard 8\u201312 way (or reuse an existing subpanel)", 1, "ac"));
  add(elsewhere("rccb", `RCCB 2-pole ${rccbRatingA(ac)} A, 30 mA, type A (backup panel main protection)`, 1, "ac"));
  add(elsewhere("branch-mcb", "Branch MCB 20\u201330 A for each backup circuit (lights, outlets, ref, pump, aircon)", 6, "ac", ["ac-mcb-20"]));
  add(elsewhere("ac-conduit-32", 'Conduit 32 mm (1-1/4") PVC or IMC with fittings, 3 m lengths (AC runs; adjust to the layout)', 6, "ac"));
  add(elsewhere("compression-lugs-ac", `Compression lugs for ${ac.mm2} mm\xB2 wire (lot)`, 1, "ac"));
  add(elsewhere("panel-labels", 'Panel labels "Dual power source" + breaker schedule (PEC), set', 1, "ac"));
  const egcAc = Math.max(8, egcMm2(ac.breakerA));
  add(
    egcAc === 8 ? elsewhere("thhn-8-green", `THHN 8.0 mm\xB2 green (equipment ground: inverter, DC boxes, essential-loads panel; EGC for a ${ac.breakerA} A breaker), in metres`, 30, "earthing") : elsewhere(`thhn-${egcAc}-green`, `THHN ${egcAc} mm\xB2 green (equipment ground: inverter, DC boxes, essential-loads panel; EGC for a ${ac.breakerA} A breaker), in metres`, 30, "earthing", [`thhn-${egcAc}-green`, `thhn-${egcAc}`])
  );
  if (i.battery && i.batteryCount > 0) {
    const bp = batteryProtection(i.inverter, i.battery, i.batteryCount);
    const egcBat = egcMm2(bp.mccbA);
    add(elsewhere("battery-egc", `THHN ${egcBat} mm\xB2 green (equipment ground: battery rack, cases and DC breaker to the main earth bar; EGC for the ${bp.mccbA} A battery MCCB), in metres`, 10, "earthing", [`thhn-${egcBat}-green`, `thhn-${egcBat}`]));
  }
  if (i.rows.length > 0) {
    add(elsewhere("array-bond-wire", "THHN 8.0 mm\xB2 green array bonding wire (rail to rail and to the earthing system), in metres", 10 + 5 * i.rows.length, "earthing", ["thhn-8-green", "thhn-8"]));
  }
  add(elsewhere("ground-rod", 'Grounding rod copper-bonded 16 mm (5/8") \xD7 2.4 m, \u2265 2.4 m apart, bonded together', 3, "earthing"));
  add(elsewhere("rod-clamp", "Bronze acorn clamp for 16 mm rod", 3, "earthing"));
  add(elsewhere("bare-cu-22", "Bare copper 22 mm\xB2 (rods to main earth bar and between rods), in metres", 15, "earthing"));
  add(elsewhere("main-earth-bar", "Main earth bar, copper 10-way, insulated mounts (main equipotential point)", 1, "earthing"));
  add(elsewhere("ground-pit", "Ground inspection pit, concrete or PVC with cover (testing access)", 1, "earthing"));
  add(elsewhere("ground-enhancement", "Ground enhancement compound, bentonite or GEM 11 kg bag (if the soil is dry or rocky; target < 5 \u03A9)", 2, "earthing"));
  if (m.lFeet > 0) add(elsewhere("roof-sealant", "Roof sealant, neutral-cure silicone 300 ml tube (for roof penetrations)", Math.ceil(m.lFeet / 8), "mounting"));
  add(elsewhere("consumables", "Consumables: wire markers, electrical tape, heat-shrink (lot)", 1, "other"));
  return totalBom(lines);
}

// src/protection-checks.ts
var r1 = (x) => Math.round(x * 10) / 10;
function protectionChecks(c) {
  const out = [];
  const { panel, inverter: inv } = c;
  const needFuseA = 1.56 * panel.iscA;
  for (const m of summariseMppts(c.strings, panel, DEFAULT_ASSUMPTIONS)) {
    const parallel = m.strings.length;
    const maxFuse = panel.maxSeriesFuseA;
    if (maxFuse == null) {
      out.push({ code: `PV06_STRING_FUSE_MPPT${m.mppt}`, status: "warn", value: r1(needFuseA), message: `MPPT ${m.mppt}: module max series fuse not on file; string fuse \u2265 ${r1(needFuseA)} A (1.56 \xD7 Isc) cannot be checked against it.` });
      continue;
    }
    const ok = needFuseA <= maxFuse;
    out.push({
      code: `PV06_STRING_FUSE_MPPT${m.mppt}`,
      status: ok ? "pass" : parallel >= 3 ? "fail" : "warn",
      value: r1(needFuseA),
      limit: maxFuse,
      message: ok ? `MPPT ${m.mppt}: ${parallel} string(s); gPV fuse \u2265 ${r1(needFuseA)} A and \u2264 ${maxFuse} A module max series fuse${parallel >= 3 ? " (required)" : " (not required for 1\u20132 strings, used as practice)"}.` : `MPPT ${m.mppt}: 1.56 \xD7 Isc = ${r1(needFuseA)} A is above the module max series fuse ${maxFuse} A \u2014 no fuse size fits.`
    });
  }
  const cur = inverterCurrents(inv);
  const ac = acProtection(inv);
  const acKnown = cur.maxAcOutputA != null || cur.maxAcInputA != null;
  out.push({
    code: "AC01_AC_BREAKER",
    status: !acKnown ? "warn" : ac.breakerA < ac.needA - 1e-9 ? "fail" : "pass",
    value: ac.breakerA,
    limit: r1(ac.needA),
    message: acKnown ? `AC breaker ${ac.breakerA} A \u2265 1.25 \xD7 ${r1(ac.currentA)} A = ${r1(ac.needA)} A (datasheet max AC current).` : `AC breaker ${ac.breakerA} A estimated from ${inv.acKw} kW \xF7 230 V \u2014 enter the datasheet max AC input/output current.`
  });
  out.push({
    code: "AC02_AC_CONDUCTOR",
    status: ac.wireA >= ac.breakerA ? "pass" : "fail",
    value: `${ac.mm2} mm\xB2 (${ac.wireA} A)`,
    limit: ac.breakerA,
    message: ac.wireA >= ac.breakerA ? `THHN ${ac.mm2} mm\xB2 copper, ${ac.wireA} A at 75 \xB0C, protects under the ${ac.breakerA} A breaker. Apply temperature and conduit-fill derating per PEC for the actual run.` : `THHN ${ac.mm2} mm\xB2 (${ac.wireA} A) is below the ${ac.breakerA} A breaker \u2014 use a larger conductor.`
  });
  if (c.battery && inv.batteryClass) {
    const bp = batteryProtection(inv, c.battery, c.batteryCount ?? 1);
    const portKnown = cur.maxBatteryCurrentA != null;
    out.push({
      code: "BT01_BATTERY_CABLE",
      status: !portKnown ? "warn" : bp.cableA >= bp.needA - 1e-9 ? "pass" : "fail",
      value: `${bp.mm2} mm\xB2 (${bp.cableA} A)`,
      limit: r1(bp.needA),
      message: portKnown ? `Battery cable ${bp.mm2} mm\xB2 flexible copper (${bp.cableA} A) \u2265 1.25 \xD7 ${r1(bp.currentA)} A = ${r1(bp.needA)} A; keep < 2 m and equal lengths.` : `Battery port current not on file; cable sized from ${inv.acKw} kW \xF7 48 V \u2014 enter the datasheet max charge/discharge current.`
    });
    const isc = c.battery.shortCircuitA;
    out.push({
      code: "BT02_BATTERY_OCPD",
      status: isc == null ? "warn" : "pass",
      value: `${bp.mccbA} A DC MCCB / ${bp.fuseA} A class T per battery`,
      limit: isc ?? "battery Isc not on file",
      message: isc == null ? `DC breaker ${bp.mccbA} A at the inverter, ${bp.fuseA} A fuse per battery. Battery short-circuit current is not on file: confirm the breaker's DC interrupting rating (Icu) is above it before purchase.` : `DC breaker ${bp.mccbA} A, ${bp.fuseA} A fuse per battery; DC interrupting rating must be \u2265 ${isc} A (battery short-circuit current).`
    });
  }
  return out;
}

// src/checks.ts
var r12 = (x) => Math.round(x * 10) / 10;
var DEFAULT_BACKUP_LOAD_KW = 3;
function batteryVoltageFits(inv, b2) {
  if (!inv.batteryVoltageRangeV) return true;
  const [lo, hi] = inv.batteryVoltageRangeV;
  return b2.nominalV >= lo && b2.nominalV <= hi;
}
function batteryInputLabel(inv) {
  if (!inv.batteryVoltageRangeV) return inv.batteryClass === "HV" ? "high-voltage" : "48 V";
  const [lo, hi] = inv.batteryVoltageRangeV;
  return hi <= 32 && lo >= 18 ? "24 V" : hi <= 70 && lo >= 36 ? "48 V" : `${lo}\u2013${hi} V`;
}
function backupChecks(inv, a, battery, batteryCount = 0) {
  const load = backupLoadKwOf({ backupLoadKw: a.backupLoadKw ?? DEFAULT_BACKUP_LOAD_KW, backupLoads: a.backupLoads });
  const out = [];
  if (!inv.batteryClass) return out;
  if (load > inv.acKw) {
    out.push({ code: "BACKUP_INVERTER", status: "fail", value: load, limit: inv.acKw, message: `Backup load ${r12(load)} kW is more than ${inv.model} can supply (${inv.acKw} kW). Move loads off the backup panel or use a bigger inverter.` });
  } else if (load > 0.8 * inv.acKw) {
    out.push({ code: "BACKUP_INVERTER", status: "warn", value: load, limit: r12(0.8 * inv.acKw), message: `Backup load ${r12(load)} kW is over 80% of ${inv.acKw} kW. Motor starts (aircon, pump, ref) may trip the backup output.` });
  } else {
    out.push({ code: "BACKUP_INVERTER", status: "pass", value: load, limit: inv.acKw, message: `${inv.model} can carry the ${r12(load)} kW backup load.` });
  }
  if (battery && batteryCount > 0 && battery.maxDischargeA) {
    const kw = r12(battery.nominalV * battery.maxDischargeA * batteryCount / 1e3);
    out.push(
      load > kw ? { code: "BACKUP_BATTERY", status: "fail", value: load, limit: kw, message: `${batteryCount} \xD7 ${battery.model} can discharge ${kw} kW, less than the ${r12(load)} kW backup load.` } : { code: "BACKUP_BATTERY", status: "pass", value: load, limit: kw, message: `Batteries can discharge ${kw} kW for the ${r12(load)} kW backup load.` }
    );
  }
  return out;
}
function runSafetyChecks(c) {
  const { panel, inverter: inv, assumptions: a } = c;
  const out = [];
  const push = (r) => out.push(r);
  push(
    inv.phase === c.supplyPhase ? { code: "PHASE", status: "pass", value: inv.phase, limit: c.supplyPhase, message: `Inverter is ${inv.phase}-phase, matches supply.` } : {
      code: "PHASE",
      status: "fail",
      value: inv.phase,
      limit: c.supplyPhase,
      message: `${inv.model} is ${inv.phase}-phase but the supply is ${c.supplyPhase}-phase.`
    }
  );
  if (c.battery) {
    const b2 = c.battery;
    const bClass = b2.nominalV <= 60 ? "LV" : "HV";
    if (!inv.batteryClass) {
      push({ code: "BATTERY_CLASS", status: "fail", value: bClass, limit: "none", message: `${inv.model} is grid-tie only \u2014 it cannot run a battery.` });
    } else if (inv.batteryClass !== bClass) {
      push({
        code: "BATTERY_CLASS",
        status: "fail",
        value: `${bClass} (${b2.nominalV} V)`,
        limit: inv.batteryClass,
        message: `${inv.model} needs a ${inv.batteryClass} battery; ${b2.model} is ${bClass} ${b2.nominalV} V.`
      });
    } else if (!batteryVoltageFits(inv, b2)) {
      push({
        code: "BATTERY_CLASS",
        status: "fail",
        value: `${b2.nominalV} V`,
        limit: batteryInputLabel(inv),
        message: `${inv.model} needs a ${batteryInputLabel(inv)} battery; ${b2.model} is ${b2.nominalV} V.`
      });
    } else {
      push({ code: "BATTERY_CLASS", status: "pass", value: `${bClass} (${b2.nominalV} V)`, limit: inv.batteryClass, message: `Battery voltage class matches (${bClass}).` });
    }
    if (inv.batteryVoltageRangeV) {
      const [lo, hi] = inv.batteryVoltageRangeV;
      const ok = b2.nominalV >= lo && b2.nominalV <= hi;
      push({
        code: "BATTERY_VOLTAGE",
        status: ok ? "pass" : "fail",
        value: b2.nominalV,
        limit: `${lo}\u2013${hi} V`,
        message: ok ? `Battery ${b2.nominalV} V is inside the inverter's battery range.` : `${inv.model} takes a ${batteryInputLabel(inv)} battery (${lo}\u2013${hi} V); ${b2.model} is ${b2.nominalV} V. Pick a ${batteryInputLabel(inv)} battery or another inverter.`
      });
    }
    const listed = inv.compatibleBatteryIds.includes(b2.id);
    const claimed = !listed && (b2.inverterBrandsListed ?? []).some((x) => x.toLowerCase() === inv.brand.toLowerCase());
    push({
      code: "BATTERY_COMPAT",
      status: listed ? "pass" : claimed ? "warn" : "fail",
      value: b2.model,
      limit: "inverter compatibility list",
      message: listed ? `${b2.model} is on the ${inv.model} compatibility list.` : claimed ? b2.brand.toLowerCase() === inv.brand.toLowerCase() ? `${b2.model} and the ${inv.model} are both ${inv.brand}, but this battery is not yet confirmed on ${inv.brand}'s compatibility list for this inverter \u2014 confirm in writing before installing.` : `${b2.brand}'s datasheet lists ${inv.brand} as compatible, but ${b2.model} is not yet confirmed on ${inv.brand}'s own list for the ${inv.model} \u2014 confirm in writing before installing.` : `${b2.model} is not confirmed on the ${inv.model} compatibility list \u2014 get written confirmation${(c.batteryCount ?? 1) > 1 ? ` for ${c.batteryCount} in parallel` : ""}.`
    });
    if (!b2.knownBrand) push({ code: "BRAND_BATTERY", status: "warn", value: b2.brand, message: `Battery brand ${b2.brand} is unknown \u2014 verify PH warranty support.` });
  }
  const avoid = (c.avoidBrands ?? []).map((x) => x.toLowerCase());
  if (avoid.includes(panel.brand.toLowerCase()))
    push({ code: "BRAND_PANEL", status: "fail", value: panel.brand, message: `${panel.brand} is on the avoid list \u2014 don't use for client systems.` });
  else if (!panel.tier1)
    push({ code: "BRAND_PANEL", status: "warn", value: panel.brand, message: `${panel.brand} ${panel.model} is not marked BNEF Tier 1 \u2014 verify.` });
  else push({ code: "BRAND_PANEL", status: "pass", value: panel.brand, message: `${panel.brand} is BNEF Tier 1.` });
  if (!inv.tier1OrKnownBrand) push({ code: "BRAND_INVERTER", status: "warn", value: inv.brand, message: `Inverter brand ${inv.brand} is unknown \u2014 verify PH warranty support.` });
  const unchecked = [
    panel.specsUnverified ? `panel ${panel.model}` : null,
    inv.specsUnverified ? `inverter ${inv.model}` : null,
    c.battery?.specsUnverified ? `battery ${c.battery.model}` : null
  ].filter((x) => !!x);
  if (unchecked.length)
    push({
      code: "SPECS_UNVERIFIED",
      status: "warn",
      value: unchecked.length,
      message: `Specs not checked against the datasheet yet: ${unchecked.join("; ")}. The safety checks use them as read, so have them checked before this goes to the client.`
    });
  const kwp = c.totalPanels * panel.watts / 1e3;
  push({
    code: "PV_MAX_INPUT",
    status: kwp <= inv.maxPvKwp ? "pass" : "fail",
    value: r12(kwp),
    limit: inv.maxPvKwp,
    message: `PV ${r12(kwp)} kWp vs inverter max ${inv.maxPvKwp} kWp (ratio ${(kwp / inv.acKw).toFixed(2)}\xD7).`
  });
  const strung = c.strings.reduce((s, x) => s + x.series, 0);
  if (strung !== c.totalPanels)
    push({ code: "STRINGS_COMPLETE", status: "fail", value: strung, limit: c.totalPanels, message: `${c.totalPanels - strung} panel(s) not on any string.` });
  const limitV = designDcLimitV(inv);
  for (const m of summariseMppts(c.strings, panel, a)) {
    if (m.mppt > inv.mpptCount)
      push({ code: "MPPT_EXISTS", status: "fail", value: m.mppt, limit: inv.mpptCount, message: `MPPT ${m.mppt} does not exist on ${inv.model}.` });
    push({
      code: `VOC_COLD_MPPT${m.mppt}`,
      status: m.vocColdV < limitV ? "pass" : "fail",
      value: r12(m.vocColdV),
      limit: limitV,
      message: `MPPT ${m.mppt}: cold Voc ${r12(m.vocColdV)} V vs limit ${limitV} V${inv.standbyDcV ? " (standby threshold)" : ""}.`
    });
    const vmpMinNeeded = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
    push({
      code: `VMP_HOT_MPPT${m.mppt}`,
      status: m.vmpHotV >= vmpMinNeeded ? "pass" : m.vmpHotV >= inv.mpptRangeV[0] ? "warn" : "fail",
      value: r12(m.vmpHotV),
      limit: `${inv.mpptRangeV[0]}\u2013${inv.mpptRangeV[1]} V`,
      message: `MPPT ${m.mppt}: hot Vmp ${r12(m.vmpHotV)} V vs MPPT window ${inv.mpptRangeV[0]}\u2013${inv.mpptRangeV[1]} V.`
    });
    const maxVmpStc = Math.max(...m.strings.map((s) => s.series * panel.vmpV));
    if (maxVmpStc > inv.mpptRangeV[1])
      push({ code: `VMP_HIGH_MPPT${m.mppt}`, status: "fail", value: r12(maxVmpStc), limit: inv.mpptRangeV[1], message: `MPPT ${m.mppt}: Vmp ${r12(maxVmpStc)} V above MPPT max.` });
    const lim = mpptLimits(inv, m.mppt);
    push({
      code: `ISC_MPPT${m.mppt}`,
      status: m.iscTotalA <= lim.maxIscA ? "pass" : "fail",
      value: r12(m.iscTotalA),
      limit: lim.maxIscA,
      message: `MPPT ${m.mppt}: ${m.strings.length} string(s), Isc ${r12(m.iscTotalA)} A vs max ${lim.maxIscA} A.`
    });
    push({
      code: `IMP_MPPT${m.mppt}`,
      status: m.impTotalA <= lim.maxInputCurrentA ? "pass" : "warn",
      value: r12(m.impTotalA),
      limit: lim.maxInputCurrentA,
      message: `MPPT ${m.mppt}: operating current ${r12(m.impTotalA)} A vs max input ${lim.maxInputCurrentA} A${m.impTotalA > lim.maxInputCurrentA ? " (clipped)" : ""}.`
    });
    for (const p2 of m.perInput) {
      if (p2.input > lim.inputs)
        push({ code: `INPUT_EXISTS_MPPT${m.mppt}`, status: "fail", value: p2.input, limit: lim.inputs, message: `MPPT ${m.mppt} has only ${lim.inputs} input(s).` });
      if (inv.maxInputCurrentPerInputA != null && p2.impA > inv.maxInputCurrentPerInputA)
        push({
          code: `INPUT_CURRENT_MPPT${m.mppt}_IN${p2.input}`,
          status: "fail",
          value: r12(p2.impA),
          limit: inv.maxInputCurrentPerInputA,
          message: `MPPT ${m.mppt} input ${p2.input}: ${p2.strings} strings paralleled = ${r12(p2.impA)} A on a ${inv.maxInputCurrentPerInputA} A input \u2014 put each string on its own input.`
        });
    }
    const lengths = new Set(m.strings.map((s) => s.series));
    if (m.strings.length > 1 && lengths.size > 1)
      push({ code: `PARALLEL_LENGTH_MPPT${m.mppt}`, status: "fail", value: [...lengths].join("/"), message: `MPPT ${m.mppt}: parallel strings have different lengths.` });
    const surf = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)).filter((x) => !!x);
    const names = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)?.name ?? id);
    const known = new Set(surf.filter((s) => s.direction !== "unknown").map((s) => s.direction));
    const factors = new Set(surf.map((s) => s.orientationFactor));
    const groups = new Set(surf.map((s) => s.orientationGroup));
    const sameGroup = surf.length > 1 && groups.size === 1 && !groups.has(void 0);
    if (known.size > 1 || factors.size > 1)
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: "fail",
        value: names.join(" + "),
        message: `MPPT ${m.mppt} mixes surfaces with different orientation (${names.join(", ")}). Doc 02: different directions \u2192 different MPPTs.`
      });
    else if (sameGroup)
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: "pass",
        value: names.join(" + "),
        message: `MPPT ${m.mppt} shares ${names.join(", ")}, confirmed same azimuth and tilt.`
      });
    else if (surf.length > 1 && surf.some((s) => s.direction === "unknown"))
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: "warn",
        value: names.join(" + "),
        message: `MPPT ${m.mppt} shares ${names.join(", ")} \u2014 confirm they face the same direction.`
      });
  }
  const longest = Math.max(0, ...c.strings.map((s) => s.series));
  if (longest > 0 && stringVocCold(longest, panel, a) >= limitV)
    push({ code: "STRING_TOO_LONG", status: "fail", value: longest, message: `A ${longest}-panel string exceeds the inverter DC limit.` });
  for (const r of backupChecks(inv, a, c.battery, c.batteryCount)) push(r);
  for (const r of protectionChecks({ panel, inverter: inv, battery: c.battery, batteryCount: c.batteryCount, strings: c.strings })) push(r);
  return out;
}
function blockingFailures(results) {
  return results.filter((r) => r.status === "fail");
}

// src/battery.ts
function batteryKwhForTarget(targetKwh, a) {
  return targetKwh / (a.batteryDoD * a.chargeEfficiency);
}
function batteryCapBySurplus(surplusKwh, a) {
  return surplusKwh * a.chargeEfficiency / a.batteryDoD;
}
function clock(startHour, hours) {
  const totalMin = Math.round((startHour + hours) * 60) % (24 * 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
function nightCoverage(p2) {
  const cutoff = 1 - p2.assumptions.batteryDoD;
  const usableKwh = Math.max(0, p2.capacityKwh * (p2.socAt6pm - cutoff));
  const perHour = p2.nightLoadKwh / 12;
  const hoursCovered = perHour > 0 ? usableKwh / perHour : Infinity;
  const lastsNight = hoursCovered >= 12;
  return {
    usableKwh,
    nightShareCovered: Math.min(1, usableKwh / p2.nightLoadKwh),
    hoursCovered,
    runsOutAt: lastsNight ? null : clock(18, hoursCovered),
    lastsNight
  };
}
function secondBattery(p2) {
  return nthBattery({ ...p2, count: 2 });
}
function nthBattery(p2) {
  const a = p2.assumptions;
  const n2 = Math.max(1, Math.round(p2.count));
  const into = p2.surplusKwh * a.chargeEfficiency;
  const one = p2.unitKwh * a.batteryDoD;
  const before = (n2 - 1) * one;
  const cap = p2.capAtNightNeed ? p2.nightNeedKwh : Infinity;
  const extra = Math.max(0, Math.min(into, n2 * one, cap) - Math.min(into, before, cap));
  const perKwh = a.exportMode === "net-metering" ? Math.max(0, a.ratePhpPerKwh - Math.max(0, a.exportCreditPhpPerKwh) / a.chargeEfficiency) : a.ratePhpPerKwh;
  const monthlySavingPhp = extra * perKwh * a.daysPerMonth;
  const paybackYears2 = monthlySavingPhp > 0 ? p2.unitPricePhp / (monthlySavingPhp * 12) : Infinity;
  const verdict = paybackYears2 <= 2.5 ? "worth it" : paybackYears2 <= 4 ? "borderline" : "not worth it";
  return {
    extraShiftedKwhPerDay: extra,
    monthlySavingPhp,
    paybackYears: paybackYears2,
    verdict,
    firstFills: into > before,
    firstRunsOut: p2.nightNeedKwh > before
  };
}
function batteryFill(p2) {
  const a = p2.assumptions;
  const needKwh = p2.batteryKwh * a.batteryDoD / a.chargeEfficiency;
  const chargeKw = Math.min(p2.kWp * a.derating * p2.weather - p2.dayKwh / 12, p2.inverterKw);
  const surplusKwh = (p2.dailyKwh ?? p2.kWp * specificYield(a)) * p2.weather - p2.dayKwh;
  if (chargeKw <= 0 || needKwh <= 0 || surplusKwh <= 0) return { hours: null, fills: false, reached: 0, chargeKw: Math.max(0, chargeKw) };
  const hours = needKwh / chargeKw;
  const reached = Math.min(1, chargeKw * a.peakSunHours / needKwh, surplusKwh / needKwh);
  return { hours, fills: hours <= a.peakSunHours + 1e-9 && surplusKwh >= needKwh - 1e-9, reached, chargeKw };
}

// src/regions.ts
var PH_REGIONS = [
  { code: "NCR", name: "NCR (Metro Manila)", island: "luzon" },
  { code: "CAR", name: "CAR (Cordillera)", island: "luzon" },
  { code: "I", name: "Region I (Ilocos)", island: "luzon" },
  { code: "II", name: "Region II (Cagayan Valley)", island: "luzon" },
  { code: "III", name: "Region III (Central Luzon)", island: "luzon" },
  { code: "IV-A", name: "Region IV-A (CALABARZON)", island: "luzon" },
  { code: "IV-B", name: "MIMAROPA", island: "luzon" },
  { code: "V", name: "Region V (Bicol)", island: "luzon" },
  { code: "VI", name: "Region VI (Western Visayas)", island: "visayas" },
  { code: "NIR", name: "NIR (Negros Island Region)", island: "visayas" },
  { code: "VII", name: "Region VII (Central Visayas)", island: "visayas" },
  { code: "VIII", name: "Region VIII (Eastern Visayas)", island: "visayas" },
  { code: "IX", name: "Region IX (Zamboanga Peninsula)", island: "mindanao" },
  { code: "X", name: "Region X (Northern Mindanao)", island: "mindanao" },
  { code: "XI", name: "Region XI (Davao)", island: "mindanao" },
  { code: "XII", name: "Region XII (SOCCSKSARGEN)", island: "mindanao" },
  { code: "XIII", name: "Region XIII (Caraga)", island: "mindanao" },
  { code: "BARMM", name: "BARMM", island: "mindanao" }
];
var ISLAND_GROUPS = [
  { code: "luzon", name: "Luzon" },
  { code: "visayas", name: "Visayas" },
  { code: "mindanao", name: "Mindanao" }
];
var regionOf = (code) => PH_REGIONS.find((r) => r.code === code);
var islandName = (g) => ISLAND_GROUPS.find((x) => x.code === g)?.name;
function servesRegion(area, jobRegion) {
  const job = regionOf(jobRegion);
  if (!job || !area) return true;
  if (area.nationwide) return true;
  if (area.regions.length) return area.regions.includes(job.code);
  return area.island === job.island;
}
function areaLabel(area) {
  const island = islandName(area?.island);
  if (!island) return "a supplier whose area is not set";
  return area.regions.length ? `${island} (${area.regions.join(", ")})` : island;
}
function regionalOffers(offers, jobRegion) {
  if (!regionOf(jobRegion)) return offers;
  const byItem = /* @__PURE__ */ new Map();
  for (const o of offers) byItem.set(o.itemId, [...byItem.get(o.itemId) ?? [], o]);
  const out = [];
  for (const xs of byItem.values()) {
    const local = xs.filter((o) => servesRegion(o.area, jobRegion));
    if (local.length) out.push(...local.map(({ shipFrom: _drop, ...o }) => o));
    else out.push(...xs.map((o) => ({ ...o, shipFrom: areaLabel(o.area) })));
  }
  return out;
}

// src/utilities.ts
var GENERATION_SHARE_ESTIMATE = 10.63 / 16.82;
var MERALCO_FIXED = 25.76;
var OTHER_UTILITY_ID = "other";
var ELECTRIC_UTILITIES = [
  {
    id: "meralco",
    name: "Manila Electric Company (Meralco)",
    short: "Meralco",
    kind: "private",
    regions: ["NCR", "IV-A", "III"],
    ratePhpPerKwh: 16.82,
    rateDate: "2026-11",
    rateSource: "Real residential Meralco bill, 22 Oct \u2013 21 Nov 2026",
    generationPhpPerKwh: 10.63,
    fixedChargesPhp: MERALCO_FIXED
  },
  {
    id: "visayan-electric",
    name: "Visayan Electric Company (VECO)",
    short: "Visayan Electric",
    kind: "private",
    regions: ["VII"],
    ratePhpPerKwh: 14.96,
    rateDate: "2026-08",
    rateSource: "SunStar Cebu, 20 Aug 2026 (August 2026 residential rate)",
    generationPhpPerKwh: null,
    fixedChargesPhp: null
  },
  {
    id: "davao-light",
    name: "Davao Light and Power Company",
    short: "Davao Light",
    kind: "private",
    regions: ["XI"],
    ratePhpPerKwh: 13.33,
    rateDate: "2026-11",
    rateSource: "SunStar Davao, 21 Oct 2026 (billing 11 Oct \u2013 10 Nov 2026)",
    generationPhpPerKwh: null,
    fixedChargesPhp: null
  },
  {
    id: "beneco",
    name: "Benguet Electric Cooperative (BENECO)",
    short: "BENECO",
    kind: "cooperative",
    regions: ["CAR"],
    ratePhpPerKwh: 11.65,
    rateDate: "2026-10",
    rateSource: "Daily Tribune, 16 Oct 2026 (October 2026 blended residential rate)",
    generationPhpPerKwh: null,
    fixedChargesPhp: null
  },
  {
    id: OTHER_UTILITY_ID,
    name: "Other utility or electric cooperative",
    short: "the electric cooperative",
    kind: "other",
    regions: [],
    ratePhpPerKwh: 12.43,
    rateDate: "2026-06",
    rateSource: "National average residential rate, June 2026 (ICSC, Philstar 25 Jul 2026)",
    generationPhpPerKwh: null,
    fixedChargesPhp: null
  }
];
var utilityById = (id) => ELECTRIC_UTILITIES.find((u) => u.id === (id || "meralco")) ?? ELECTRIC_UTILITIES[0];
var utilityOf = (a) => utilityById(a.utilityId);
function utilityShort(a) {
  const u = utilityOf(a);
  if (u.id === OTHER_UTILITY_ID) return a.utilityName?.trim() || u.short;
  return u.short;
}
var isMeralco = (a) => utilityOf(a).id === "meralco";
function utilitiesForRegion(region) {
  const local = ELECTRIC_UTILITIES.filter((u) => region && u.regions.includes(region));
  const rest = ELECTRIC_UTILITIES.filter((u) => !local.includes(u) && u.id !== OTHER_UTILITY_ID);
  return [...local, ...rest, utilityById(OTHER_UTILITY_ID)];
}
function utilityOutsideRegion(a, region) {
  const u = utilityOf(a);
  return !!region && u.regions.length > 0 && !u.regions.includes(region);
}
function exportCreditDefault(u) {
  if (u.generationPhpPerKwh != null) return { php: u.generationPhpPerKwh, estimated: false };
  return { php: Math.round(u.ratePhpPerKwh * GENERATION_SHARE_ESTIMATE * 100) / 100, estimated: true };
}
function utilityAssumptions(id, name2) {
  const u = utilityById(id);
  const credit = exportCreditDefault(u);
  return {
    utilityId: u.id,
    utilityName: u.id === OTHER_UTILITY_ID ? name2 ?? "" : void 0,
    ratePhpPerKwh: u.ratePhpPerKwh,
    rateDate: u.rateDate,
    exportCreditPhpPerKwh: credit.php,
    exportCreditDate: u.rateDate,
    fixedChargesPhpPerMonth: u.fixedChargesPhp ?? MERALCO_FIXED,
    fixedChargesDate: u.fixedChargesPhp != null ? u.rateDate : "2026-11"
  };
}
var possessive = (name2) => `${name2}'s`;
var capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
var squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function utilityMatches(printed, a) {
  const p2 = squash(printed);
  if (!p2) return true;
  const u = utilityOf(a);
  if (u.id === OTHER_UTILITY_ID) {
    const typed = squash(a.utilityName ?? "");
    return !typed || p2.includes(typed) || typed.includes(p2);
  }
  return [u.short, u.name, u.id].some((n2) => {
    const q = squash(n2);
    return p2.includes(q) || q.includes(p2);
  }) || u.id === "visayan-electric" && p2.includes("veco") || u.id === "meralco" && p2.includes("manilaelectric");
}
function utilityFromBill(printed) {
  return ELECTRIC_UTILITIES.find((u) => u.id !== OTHER_UTILITY_ID && utilityMatches(printed, { utilityId: u.id })) ?? null;
}

// src/savings.ts
var isNetMetering = (a) => a.exportMode === "net-metering";
function savings(p2) {
  const a = p2.assumptions;
  const net = isNetMetering(a);
  const direct = Math.min(p2.productionKwhPerDay, p2.dayLoadKwh);
  const surplus2 = Math.max(0, p2.productionKwhPerDay - p2.dayLoadKwh);
  const shifted = Math.min(surplus2 * a.chargeEfficiency, p2.batteryKwh * a.batteryDoD, p2.nightLoadKwh);
  const self = direct + shifted;
  const leftOver = Math.max(0, surplus2 - shifted / a.chargeEfficiency);
  const usage = p2.dayLoadKwh + p2.nightLoadKwh;
  const selfUseSavingPhp = self * a.ratePhpPerKwh * a.daysPerMonth;
  const exported = net ? leftOver : 0;
  const importsPhp = Math.max(0, usage - self) * a.ratePhpPerKwh * a.daysPerMonth;
  const rawCredit = exported * Math.max(0, a.exportCreditPhpPerKwh) * a.daysPerMonth;
  const exportCreditMonthlyPhp = Math.min(rawCredit, importsPhp);
  const capped = net && rawCredit > importsPhp + 1e-9;
  const credited = rawCredit > 0 ? exported * (exportCreditMonthlyPhp / rawCredit) : 0;
  const monthlySavingPhp = selfUseSavingPhp + exportCreditMonthlyPhp;
  const billPhp = usage * a.ratePhpPerKwh * a.daysPerMonth;
  return {
    directKwhPerDay: direct,
    shiftedKwhPerDay: shifted,
    selfConsumedKwhPerDay: self,
    wastedKwhPerDay: net ? Math.max(0, exported - credited) : leftOver,
    exportedKwhPerDay: exported,
    exportCreditMonthlyPhp,
    exportCreditCapped: capped,
    selfUseSavingPhp,
    monthlySavingPhp,
    billCoverage: billPhp > 0 ? monthlySavingPhp / billPhp : 0,
    paybackYears: monthlySavingPhp > 0 ? p2.installedCostPhp / (monthlySavingPhp * 12) : Infinity,
    exportMode: net ? "net-metering" : "zero"
  };
}

// src/hourly.ts
var SEASONS = ["dry", "average", "rainy"];
var SEASON_PSH_FACTOR = { dry: 1.05, rainy: 0.8, average: 1 };
var MONTH_SEASON = ["dry", "dry", "dry", "dry", "rainy", "rainy", "rainy", "rainy", "rainy", "rainy", "dry", "dry"];
var LOAD_PROFILES = {
  // Low midnight–5 am (aircon on low, ref), morning bump, medium midday, evening peak 6–10 pm.
  residential: [0.9, 0.8, 0.75, 0.7, 0.7, 0.8, 1.1, 1.3, 1.1, 0.9, 0.9, 1, 1.1, 1, 0.95, 0.95, 1, 1.2, 1.6, 1.8, 1.8, 1.7, 1.4, 1.1],
  // Someone works from home: higher, flatter daytime.
  "home-office": [0.8, 0.7, 0.65, 0.6, 0.6, 0.7, 1, 1.2, 1.3, 1.4, 1.4, 1.4, 1.3, 1.4, 1.4, 1.4, 1.3, 1.3, 1.5, 1.6, 1.5, 1.4, 1.2, 1],
  // Shop or office open 8 am–6 pm.
  "commercial-daytime": [0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.5, 1.2, 1.8, 2, 2, 2, 1.8, 2, 2, 2, 1.9, 1.6, 0.8, 0.5, 0.4, 0.3, 0.3, 0.3]
};
var LOAD_PROFILE_NAMES = {
  residential: "Typical home",
  "home-office": "Home with someone working from home",
  "commercial-daytime": "Daytime business",
  custom: "Hourly use from a logger"
};
var SUNRISE = 6;
var SUNSET = 18;
function skewOf(a) {
  const d = a.direction ?? "unknown";
  const west = d === "W" || d === "SW" || d === "NW";
  const east = d === "E" || d === "SE" || d === "NE";
  if (!west && !east) return 0;
  const k = a.type === "wall" ? 0.9 : 0.4;
  return west ? k : -k;
}
function solarShape(skew = 0) {
  const w = Array.from({ length: 24 }, (_, h) => {
    let s = 0;
    for (let k = 0; k < 6; k++) {
      const t = h + (k + 0.5) / 6;
      if (t <= SUNRISE || t >= SUNSET) continue;
      s += Math.sin(Math.PI * (t - SUNRISE) / (SUNSET - SUNRISE)) * Math.max(0, 1 + skew * (t - 12) / 6);
    }
    return s / 6;
  });
  const total = w.reduce((a, b2) => a + b2, 0);
  return w.map((x) => x / total);
}
function solarDay(arrays, a, seasonFactor = 1) {
  const out = new Array(24).fill(0);
  for (const arr of arrays) {
    const day = arr.kWp * a.peakSunHours * seasonFactor * a.derating * arr.orientationFactor;
    solarShape(skewOf(arr)).forEach((f2, h) => out[h] += day * f2);
  }
  return out;
}
var isNight = (h) => h < SUNRISE || h >= SUNSET;
function loadDay(dailyKwh, nightShare, kind = "residential", custom) {
  const shape = kind === "custom" && custom && custom.length === 24 ? custom.map((x) => Math.max(0, x)) : LOAD_PROFILES[kind === "custom" ? "residential" : kind];
  const nightW = shape.reduce((s, x, h) => s + (isNight(h) ? x : 0), 0);
  const dayW = shape.reduce((s, x, h) => s + (isNight(h) ? 0 : x), 0);
  return shape.map((x, h) => {
    if (isNight(h)) return nightW > 0 ? x / nightW * dailyKwh * nightShare : dailyKwh * nightShare / 12;
    return dayW > 0 ? x / dayW * dailyKwh * (1 - nightShare) : dailyKwh * (1 - nightShare) / 12;
  });
}
var clockAt = (hour, frac) => {
  const min = Math.round((hour + frac) * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
};
function simulateDay(p2, season = "average") {
  const a = p2.assumptions;
  const solar = solarDay(p2.arrays, a, SEASON_PSH_FACTOR[season]);
  const load = loadDay(p2.dailyLoadKwh, a.nightShare, p2.loadProfile, p2.customLoad);
  const cap = Math.max(0, p2.batteryKwh);
  const minSoc = 1 - a.batteryDoD;
  const maxKw = p2.batteryMaxKw && p2.batteryMaxKw > 0 ? p2.batteryMaxKw : Infinity;
  let soc = minSoc;
  let rows = [];
  let emptyAt = null;
  for (let pass = 0; pass < 4; pass++) {
    rows = [];
    emptyAt = null;
    for (let k = 0; k < 24; k++) {
      const h = (SUNSET + k) % 24;
      const s = solar[h];
      const l = load[h];
      const direct = Math.min(s, l);
      let surplus2 = s - direct;
      let short = l - direct;
      let battIn = 0;
      let battOut = 0;
      if (cap > 0 && surplus2 > 0) {
        const room = (1 - soc) * cap;
        battIn = Math.min(surplus2, room / a.chargeEfficiency, maxKw);
        soc += battIn * a.chargeEfficiency / cap;
        surplus2 -= battIn;
      }
      if (cap > 0 && short > 0) {
        const avail = Math.max(0, (soc - minSoc) * cap);
        battOut = Math.min(short, avail, maxKw);
        soc -= battOut / cap;
        if (emptyAt === null && isNight(h) && soc <= minSoc + 1e-9) emptyAt = clockAt(h, battOut / short);
        short -= battOut;
      }
      soc = Math.min(1, Math.max(minSoc, soc));
      rows.push({ hour: h, solar: s, load: l, direct, battIn, battOut, export: Math.max(0, surplus2), grid: Math.max(0, short), soc });
    }
  }
  rows.sort((x, y) => x.hour - y.hour);
  const sum = (f2) => rows.reduce((t, r) => t + f2(r), 0);
  const totals = {
    solar: sum((r) => r.solar),
    load: sum((r) => r.load),
    direct: sum((r) => r.direct),
    battIn: sum((r) => r.battIn),
    battOut: sum((r) => r.battOut),
    export: sum((r) => r.export),
    grid: sum((r) => r.grid),
    selfUse: sum((r) => r.direct + r.battOut)
  };
  const nightFromGridKwh = rows.filter((r) => isNight(r.hour)).reduce((t, r) => t + r.grid, 0);
  return {
    season,
    hours: rows,
    totals,
    batteryEmptyAt: cap > 0 ? emptyAt : null,
    lastsNight: cap > 0 && nightFromGridKwh < 0.05,
    fillsUp: cap > 0 && rows.some((r) => r.soc >= 0.999),
    nightFromGridKwh
  };
}
function hourlyModel(p2, daysPerMonth = 30) {
  const days = { dry: simulateDay(p2, "dry"), rainy: simulateDay(p2, "rainy"), average: simulateDay(p2, "average") };
  const months = MONTH_SEASON.map((season, i) => {
    const t = days[season].totals;
    return {
      month: i + 1,
      season,
      solarKwh: t.solar * daysPerMonth,
      loadKwh: t.load * daysPerMonth,
      selfKwh: t.selfUse * daysPerMonth,
      gridKwh: t.grid * daysPerMonth,
      exportKwh: t.export * daysPerMonth
    };
  });
  const y = (f2) => months.reduce((s, m) => s + f2(m), 0);
  return {
    days,
    months,
    year: { solarKwh: y((m) => m.solarKwh), loadKwh: y((m) => m.loadKwh), selfKwh: y((m) => m.selfKwh), gridKwh: y((m) => m.gridKwh), exportKwh: y((m) => m.exportKwh) }
  };
}
var to12h = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
function dayCaption(d, batteryKwh) {
  const label2 = d.season === "average" ? "an average day" : d.season === "dry" ? "a dry-season day" : "a rainy-season day";
  if (batteryKwh <= 0) return `No battery: on ${label2} the house uses the grid from sunset to sunrise.`;
  if (d.lastsNight) return `On ${label2} the battery lasts the whole night until the sun is back.`;
  const fill = d.fillsUp ? "" : " The battery does not fill up on this day.";
  const at = d.batteryEmptyAt ? `the battery lasts until about ${to12h(d.batteryEmptyAt)}` : "the battery runs out during the night";
  const nightLoad = d.hours.filter((r) => isNight(r.hour)).reduce((t, r) => t + r.load, 0);
  const small2 = d.nightFromGridKwh > 0.25 * nightLoad ? " The battery is small for this night use, so the rest of the night comes from the grid." : " The rest of the night comes from the grid.";
  return `On ${label2} ${at}.${small2}${fill}`;
}

// src/quote.ts
var round2 = (x) => Math.round(x * 100) / 100;
function quoteTotals(q) {
  const markupPhp = q.equipmentPhp * q.markupPct;
  const subtotalPhp = q.equipmentPhp + markupPhp + q.laborPhp + q.permitsPhp;
  const contingencyPhp = subtotalPhp * q.contingencyPct;
  let validUntil;
  if (q.issuedOn && q.validityDays != null) {
    const d = /* @__PURE__ */ new Date(q.issuedOn + "T00:00:00Z");
    d.setUTCDate(d.getUTCDate() + q.validityDays);
    validUntil = d.toISOString().slice(0, 10);
  }
  return {
    equipmentPhp: round2(q.equipmentPhp),
    markupPhp: round2(markupPhp),
    laborPhp: round2(q.laborPhp),
    permitsPhp: round2(q.permitsPhp),
    subtotalPhp: round2(subtotalPhp),
    contingencyPhp: round2(contingencyPhp),
    totalPhp: round2(subtotalPhp + contingencyPhp),
    validUntil
  };
}
var PEE_DISCLAIMER = "Prepared for review \u2014 must be signed and sealed by a licensed PEE before permit submission.";

// src/drawings/svg.ts
var PAGE_W = 297;
var PAGE_H = 210;
var esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
var n1 = (x) => Math.abs(x) >= 100 ? Math.round(x).toLocaleString("en-US") : (Math.round(x * 10) / 10).toString();
var n0 = (x) => Math.round(x).toLocaleString("en-US");
var mm2 = (x) => `${Number.isInteger(x) && x < 10 ? x.toFixed(1) : x} mm\xB2`;
var CHAR_W = 0.5;
function wrap(text, widthMm, size) {
  const max = Math.max(8, Math.floor(widthMm / (size * CHAR_W)));
  const out = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= max) line += ` ${word}`;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}
var Svg = class {
  parts = [];
  raw(s) {
    this.parts.push(s);
    return this;
  }
  rect(x, y, w, h, s = {}, rx = 0) {
    return this.raw(
      `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${rx}"` : ""} fill="${s.fill ?? "none"}" stroke="${s.stroke ?? "#000"}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`
    );
  }
  line(x1, y1, x2, y2, s = {}) {
    return this.raw(`<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${s.stroke ?? "#000"}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`);
  }
  /** Orthogonal polyline through the points. */
  path(points, s = {}) {
    const d = points.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join(" ");
    return this.raw(`<path d="${d}" fill="none" stroke="${s.stroke ?? "#000"}" stroke-width="${s.width ?? 0.25}"${dash(s)}/>`);
  }
  circle(cx, cy, r, s = {}) {
    return this.raw(`<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${s.fill ?? "none"}" stroke="${s.stroke ?? "#000"}" stroke-width="${s.width ?? 0.25}"/>`);
  }
  text(x, y, t, ts = {}) {
    return this.raw(
      `<text x="${f(x)}" y="${f(y)}" font-size="${ts.size ?? 2.2}"${ts.anchor && ts.anchor !== "start" ? ` text-anchor="${ts.anchor}"` : ""}${ts.weight === "bold" ? ' font-weight="bold"' : ""}${ts.italic ? ' font-style="italic"' : ""} fill="${ts.fill ?? "#000"}">${esc(t)}</text>`
    );
  }
  /** Several centred or left-aligned lines; returns the y below the last line. */
  lines(x, y, ls, ts = {}, lead = 1.3) {
    const size = ts.size ?? 2.2;
    ls.forEach((l, i) => this.text(x, y + i * size * lead, l, ts));
    return y + ls.length * size * lead;
  }
  /** Wrapped paragraph; returns the y below it. */
  para(x, y, widthMm, t, ts = {}, lead = 1.3) {
    return this.lines(x, y, wrap(t, widthMm, ts.size ?? 2.2), ts, lead);
  }
  /** A labelled box with centred lines; the first line bold. */
  box(x, y, w, h, ls, s = {}, size = 2) {
    this.rect(x, y, w, h, { fill: "#fff", ...s });
    const top = y + h / 2 - (ls.length - 1) * size * 1.3 / 2 + size * 0.35;
    ls.forEach((l, i) => this.text(x + w / 2, top + i * size * 1.3, l, { size, anchor: "middle", weight: i === 0 ? "bold" : "normal" }));
    return this;
  }
  /** An image fitted inside the box, right-aligned and centred vertically (logos). */
  image(x, y, w, h, href) {
    return this.raw(`<image x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" href="${esc(href)}" preserveAspectRatio="xMaxYMid meet"/>`);
  }
  /** Earth symbol hanging below (x, y). */
  earth(x, y, color = "#2e7d32") {
    this.line(x, y, x, y + 2, { stroke: color });
    this.line(x - 2, y + 2, x + 2, y + 2, { stroke: color });
    this.line(x - 1.3, y + 2.8, x + 1.3, y + 2.8, { stroke: color });
    return this.line(x - 0.6, y + 3.6, x + 0.6, y + 3.6, { stroke: color });
  }
  toString() {
    return this.parts.join("");
  }
};
var f = (x) => (Math.round(x * 100) / 100).toString();
var dash = (s) => s.dash ? ` stroke-dasharray="${s.dash}"` : "";
var COLORS = {
  pos: "#c62828",
  neg: "#000",
  earth: "#2e7d32",
  comms: "#1565c0",
  ac: "#5e35b1",
  electrode: "#a0522d",
  muted: "#555",
  disclaimer: "#b00020",
  hold: "#fff8e1"
};
var MPPT_COLORS = [
  { fill: "#dbe8f7", stroke: "#1565c0" },
  { fill: "#f9e7c8", stroke: "#c77700" },
  { fill: "#f6d5d5", stroke: "#b71c1c" },
  { fill: "#dcefd9", stroke: "#2e7d32" },
  { fill: "#e6dcf3", stroke: "#5e35b1" },
  { fill: "#d6f0f0", stroke: "#00796b" }
];
var mpptColor = (mppt) => MPPT_COLORS[(mppt - 1) % MPPT_COLORS.length];
var mpptLetter = (mppt) => String.fromCharCode(64 + mppt);

// src/drawings/index.ts
var DEFAULT_RUNS = { pvStringM: 25, batteryM: 1.5, acM: 10 };
var SHEET_TITLES = [
  { number: "E-1", title: "General notes, legend and equipment" },
  { number: "E-2", title: "Site plan and panel layout" },
  { number: "E-3", title: "PV string wiring diagram" },
  { number: "E-4", title: "Battery wiring diagram" },
  { number: "E-5", title: "AC single-line diagram" },
  { number: "E-6", title: "Earthing diagram" },
  { number: "E-7", title: "Load schedule, wire sizing and voltage drop" }
];
var BATTERY_CABLE = [
  [16, 91],
  [25, 123],
  [35, 154],
  [50, 188],
  [70, 244],
  [95, 298],
  [120, 349],
  [150, 400],
  [185, 455]
];
function batteryCableFor(needA) {
  const c = BATTERY_CABLE.find(([, a]) => a >= needA - 1e-9) ?? BATTERY_CABLE[BATTERY_CABLE.length - 1];
  return { mm2: c[0], ampacityA: c[1] };
}
var RHO_CU_75 = 0.021;
function voltageDropPct(lengthM, currentA, areaMm2, voltageV, threePhase = false) {
  const k = threePhase ? Math.sqrt(3) : 2;
  return k * lengthM * currentA * RHO_CU_75 / areaMm2 / voltageV * 100;
}
function dcSpdClassV(vocColdV) {
  const need2 = 1.2 * vocColdV;
  return [600, 800, 1e3, 1500].find((v) => v >= need2) ?? 1500;
}
var PV_CABLE_A = 70;
function namedStrings(input) {
  const { option, panel, surfaces } = input;
  const a = option.assumptions;
  const sorted = [...option.strings].sort((x, y) => x.mppt - y.mppt || x.input - y.input);
  const count2 = {};
  return sorted.map((s) => {
    count2[s.mppt] = (count2[s.mppt] ?? 0) + 1;
    return {
      ...s,
      name: `${mpptLetter(s.mppt)}${count2[s.mppt]}`,
      surfaceName: surfaces.find((x) => x.id === s.surfaceId)?.name ?? "Surface",
      vocStcV: s.series * panel.vocV,
      vocColdV: stringVocCold(s.series, panel, a),
      vmpHotV: stringVmpHot(s.series, panel, a),
      vmpStcV: s.series * panel.vmpV,
      parallel: sorted.filter((t) => t.mppt === s.mppt && t.input === s.input).length
    };
  });
}
function context(i) {
  const o = i.option;
  const strings = namedStrings(i);
  const blocking = o.checks.filter((c) => c.status === "fail" && !i.overrides?.[c.code]);
  const hasBattery = !!i.battery && o.batteryCount > 0 && !!o.inverter.batteryClass;
  const three = i.supplyPhase === "three" || o.inverter.phase === "three";
  const kWp = o.production.kWp;
  const summary = `Hybrid solar PV${hasBattery ? " + battery" : ""} \xB7 ${o.production.panels} \xD7 ${panelLabel(i.panel)} (${n1(kWp)} kWp) \xB7 ${o.inverter.model}` + (hasBattery ? ` \xB7 ${o.batteryCount} \xD7 ${i.battery.model}` : "") + ` \xB7 ${three ? "three-phase 400 V" : "single-phase 230 V"}`;
  return { i, runs: { ...DEFAULT_RUNS, ...i.runs }, strings, blocking, hasBattery, three, summary, total: SHEET_TITLES.length, du: utilityShort(o.assumptions) };
}
var AREA = { x: 8, y: 23, w: 200, h: 148 };
var NOTES = { x: 213, y: 26, w: 77 };
var TB_Y = 173;
function frame(c, idx, subtitle) {
  const { number, title } = SHEET_TITLES[idx];
  const s = new Svg();
  s.rect(0, 0, PAGE_W, PAGE_H, { fill: "#fff", stroke: "none" });
  s.rect(5, 5, 287, 200, { width: 0.5 });
  s.text(8, 12.5, title, { size: 5, weight: "bold" });
  s.para(8, 17, 190, subtitle, { size: 2.4, fill: COLORS.muted });
  s.line(5, 20, 292, 20, { width: 0.35 });
  s.line(210, 20, 210, TB_Y, { width: 0.25 });
  if (c.blocking.length) {
    s.rect(200, 7, 90, 11, { fill: "#fdecea", stroke: COLORS.disclaimer, width: 0.4 });
    s.text(245, 11.2, "NOT FOR PERMIT: red safety checks open", { size: 2.4, anchor: "middle", weight: "bold", fill: COLORS.disclaimer });
    s.text(245, 15, wrap(c.blocking.map((b2) => b2.code).join(", "), 85, 1.9)[0], { size: 1.9, anchor: "middle", fill: COLORS.disclaimer });
  }
  const p2 = c.i.project;
  if (p2.logoUrl && /^(https:|data:image\/(png|jpeg);)/.test(p2.logoUrl)) s.image(c.blocking.length ? 160 : 250, 6.5, 38, 12, p2.logoUrl);
  s.line(5, TB_Y, 292, TB_Y, { width: 0.5 });
  const label2 = (x, t) => s.text(x, TB_Y + 3.3, t, { size: 1.7, fill: COLORS.muted });
  label2(7, "PROJECT");
  s.text(7, TB_Y + 7, p2.clientName || "Untitled project", { size: 2.8, weight: "bold" });
  s.text(7, TB_Y + 10.5, p2.siteAddress?.trim() ? p2.siteAddress : "Site address: ________________________________", { size: 2.1 });
  s.lines(7, TB_Y + 14, wrap(c.summary, 128, 1.9).slice(0, 3), { size: 1.9 }, 1.25);
  if (p2.companyName) s.text(7, TB_Y + 23.6, `Prepared by ${p2.companyName} \xB7 ARMINO4 Solar Edition`, { size: 1.9, fill: COLORS.muted });
  s.text(7, TB_Y + 27.8, PEE_DISCLAIMER, { size: 2.2, weight: "bold", fill: COLORS.disclaimer });
  s.line(138, TB_Y, 138, 205);
  label2(140, "SHEET TITLE");
  s.lines(140, TB_Y + 7.5, wrap(title, 42, 2.6), { size: 2.6, weight: "bold" });
  s.line(183, TB_Y, 183, 205);
  label2(185, "SHEET \xB7 REV \xB7 DATE");
  s.text(185, TB_Y + 9, number, { size: 4.2, weight: "bold" });
  s.text(185, TB_Y + 14.5, `Rev ${p2.revision}`, { size: 2.4 });
  s.text(185, TB_Y + 18.5, p2.date, { size: 2.4 });
  s.line(208, TB_Y, 208, 205);
  label2(210, "PAGE");
  s.text(210, TB_Y + 9, `${idx + 1} of ${c.total}`, { size: 3 });
  s.line(226, TB_Y, 226, 205);
  label2(228, "PEE SEAL");
  s.rect(228, TB_Y + 4.5, 25, 25, { stroke: "#999", dash: "1 0.8" });
  label2(256, "SIGNATURE / NAME");
  const sig = (y, t) => {
    s.line(256, y, 290, y, { stroke: "#999" });
    s.text(256, y + 2.2, t, { size: 1.6, fill: COLORS.muted });
  };
  sig(TB_Y + 10.5, "Signature over printed name (PEE)");
  sig(TB_Y + 17, "PRC Reg. No. \xB7 validity");
  sig(TB_Y + 23.5, "PTR No. \xB7 date \xB7 place");
  s.text(256, TB_Y + 30, "Date signed: ____________", { size: 1.6, fill: COLORS.muted });
  return s;
}
function notes(s, y, heading, items, opts = {}) {
  s.text(NOTES.x, y, heading, { size: 2.6, weight: "bold" });
  y += 3.6;
  items.forEach((t, k) => {
    const prefix = opts.numbered ? `${k + 1}. ` : "\u2022 ";
    const ls = wrap(t, NOTES.w - 4, 2.05);
    if (opts.highlight) s.rect(NOTES.x - 0.5, y - 2.1, NOTES.w + 0.5, ls.length * 2.65 + 0.6, { fill: COLORS.hold, stroke: "none" });
    s.text(NOTES.x, y, prefix, { size: 2.05 });
    y = s.lines(NOTES.x + 3.2, y, ls, { size: 2.05 }, 1.28) + 0.7;
  });
  return y + 2.2;
}
function legend(s, x, y, items, fromBottom = false) {
  if (fromBottom) y -= (Math.ceil(items.length / 2) - 1) * 4;
  items.forEach((it, k) => {
    const cx = x + k % 2 * 48;
    const cy = y + Math.floor(k / 2) * 4;
    s.line(cx, cy - 0.7, cx + 9, cy - 0.7, { stroke: it.color, dash: it.dash, width: it.width ?? 0.5 });
    s.text(cx + 11, cy, it.label, { size: 1.9 });
  });
}
function table(s, x, y, widths, rows, size = 1.9) {
  const lead = 1.28;
  rows.forEach((r, ri) => {
    const cells = r.map((t, ci) => wrap(t, widths[ci] - 2, size));
    const h = Math.max(...cells.map((c) => c.length)) * size * lead + 1.6;
    let cx = x;
    cells.forEach((ls, ci) => {
      s.rect(cx, y, widths[ci], h, { fill: ri === 0 ? "#eee" : "#fff", stroke: "#888", width: 0.2 });
      s.lines(cx + 1, y + size + 0.4, ls, { size, weight: ri === 0 ? "bold" : "normal" }, lead);
      cx += widths[ci];
    });
    y += h;
  });
  return y;
}
var surfaceName = (c, id) => c.i.surfaces.find((x) => x.id === id)?.name ?? "Surface";
function sheetGeneral(c) {
  const { option: o, panel: pv, battery } = c.i;
  const s = frame(c, 0, "PEC 2017 \xB7 ratings from the datasheets \xB7 every number shows the assumption behind it");
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, battery, o.batteryCount) : null;
  s.text(AREA.x, AREA.y + 3, "Design summary", { size: 2.8, weight: "bold" });
  let y = table(s, AREA.x, AREA.y + 5, [42, 56], [
    ["Item", "Value"],
    ["PV array", `${o.production.panels} panels \xB7 ${n1(o.production.kWp)} kWp`],
    ["Inverter", `${o.inverter.acKw} kW AC \xB7 ${o.inverter.phase}-phase`],
    ["PV / inverter ratio", `${(o.production.kWp / o.inverter.acKw).toFixed(2)} (max ${n1(o.inverter.maxPvKwp)} kWp)`],
    ["Battery", c.hasBattery ? `${o.batteryCount} \xD7 ${battery.kwh} kWh = ${n1(o.batteryCount * battery.kwh)} kWh` : "none"],
    ["Strings", `${c.strings.length} on ${new Set(c.strings.map((x) => x.mppt)).size} MPPT(s)`],
    ["Production (est.)", `${n1(o.production.dailyKwh)} kWh/day \xB7 ${n0(o.production.monthlyKwh)} kWh/month`],
    ["Bill offset (option)", `${Math.round(o.offset * 100)} %`],
    ["Supply", c.three ? "Three-phase 400/230 V, 60 Hz" : "Single-phase 230 V, 60 Hz"]
  ]);
  s.text(AREA.x + 104, AREA.y + 3, "Assumptions behind the numbers", { size: 2.8, weight: "bold" });
  const a = o.assumptions;
  table(s, AREA.x + 104, AREA.y + 5, [52, 44], [
    ["Assumption", "Value"],
    ["Peak sun hours \xD7 derating", `${a.peakSunHours} h \xD7 ${a.derating}`],
    ["Cold Voc factor", `\xD7 ${a.coldVocFactor}`],
    ["Hot cell temperature", `${a.hotCellTempC} \xB0C`],
    ["MPPT minimum margin", `${Math.round(a.mpptMinMargin * 100)} %`],
    ["Backup (essential) load", `${backupLoadKwOf(a)} kW`],
    ["Protection sizing", "125 % of datasheet current"],
    ["PV run / battery / AC run", `${c.runs.pvStringM} m / ${c.runs.batteryM} m / ${c.runs.acM} m`]
  ]);
  y += 6;
  s.text(AREA.x, y, "Equipment schedule", { size: 2.8, weight: "bold" });
  const rows = [
    ["Item", "Make and model", "Qty", "Ratings (datasheet)"],
    [
      "PV module",
      panelLabel(pv),
      String(o.production.panels),
      `Pmax ${pv.watts} W \xB7 Voc ${pv.vocV} V \xB7 Vmp ${pv.vmpV} V \xB7 Isc ${pv.iscA} A \xB7 Imp ${pv.impA} A \xB7 ${n0(pv.lengthMm)} \xD7 ${n0(pv.widthMm)} mm${pv.tier1 ? " \xB7 BNEF Tier 1" : ""}`
    ],
    [
      "Inverter",
      o.inverter.model,
      "1",
      `${o.inverter.acKw} kW \xB7 ${o.inverter.mpptCount} MPPT \xB7 ${o.inverter.mpptRangeV[0]}\u2013${o.inverter.mpptRangeV[1]} V MPPT \xB7 ${o.inverter.maxDcV} V max DC \xB7 AC ${n1(ac.currentA)} A max${o.inverter.batteryClass ? ` \xB7 ${o.inverter.batteryClass} battery` : " \xB7 grid-tie"}${o.inverter.specsUnverified ? " \xB7 SPECS UNVERIFIED" : ""}`
    ]
  ];
  if (c.hasBattery)
    rows.push([
      "Battery",
      battery.model,
      String(o.batteryCount),
      `${battery.nominalV} V \xB7 ${battery.ah} Ah \xB7 ${battery.kwh} kWh${battery.ip ? ` \xB7 ${battery.ip}` : ""}${battery.maxDischargeA ? ` \xB7 ${battery.maxDischargeA} A max discharge` : ""}`
    ]);
  rows.push(["AC protection", `MCB ${ac.breakerA} A ${c.three ? "4P" : "2P"}, curve C, 10 kA`, "2", "Grid port and load (back-up) port"]);
  if (bp) rows.push(["DC protection", `DC MCCB ${bp.mccbA} A 2P + Class T ${bp.fuseA} A per battery`, `${1 + o.batteryCount}`, `Battery circuit ${n0(bp.currentA)} A \xD7 1.25 = ${n0(bp.needA)} A`]);
  y = table(s, AREA.x, y + 2, [24, 62, 10, 104], rows);
  y += 6;
  s.text(AREA.x, y, "Legend", { size: 2.8, weight: "bold" });
  legend(s, AREA.x, y + 5, [
    { color: COLORS.pos, label: "DC positive (+)" },
    { color: COLORS.neg, label: "DC negative (\u2212)" },
    { color: COLORS.ac, label: "AC circuit (L + N + PE)" },
    { color: COLORS.earth, label: "Equipment earth (green)" },
    { color: COLORS.comms, dash: "1.2 0.8", label: "Communication / metering" },
    { color: COLORS.electrode, label: "Grounding electrode conductor", width: 0.8 }
  ]);
  s.text(AREA.x + 104, y, "Sheet index", { size: 2.8, weight: "bold" });
  SHEET_TITLES.forEach((t, k) => s.text(AREA.x + 104, y + 5 + k * 3, `${t.number}   ${t.title}`, { size: 2 }));
  let ny = notes(s, NOTES.y, "General notes", [
    "All work per the Philippine Electrical Code (PEC 2017) Part 1, including Art. 6.90 (solar photovoltaic systems), and the manufacturers\u2019 installation manuals.",
    "Conductors copper. AC: THHN/THWN-2, 75 \xB0C terminals. DC strings: PV1-F / H1Z2Z2-K 6 mm\xB2, UV-rated, red (+) and black (\u2212).",
    "Overcurrent devices and conductors sized at 125 % of the maximum continuous current from the datasheets; next standard size up.",
    "Equipment grounding conductors per PEC Table 2.50.6.13. The inverter is transformerless: do not earth PV+ or PV\u2212.",
    "Single system earth: all electrodes bonded to the existing service electrode (E-6). Target < 5 \u03A9.",
    'Label every panel board "DUAL POWER SOURCE" with a breaker schedule; label DC boxes "PV DC \u2014 live in daylight".',
    `Interconnection with ${c.du} (net-metering or zero-export) per the DU application; no export until approved.`,
    "Roof, wall and carport structures checked by a licensed civil/structural engineer for dead load and typhoon wind uplift (NSCP 2015).",
    "Field-verify all lengths, roof dimensions, shading and the existing main breaker and busbar ratings before installation."
  ], { numbered: true });
  const open = o.checks.filter((x) => x.status !== "pass");
  if (open.length)
    notes(
      s,
      ny,
      "Open safety-check items",
      open.slice(0, 8).map((x) => `${x.status === "fail" ? c.i.overrides?.[x.code] ? "RED, overridden by " + c.i.overrides[x.code].by : "RED" : "AMBER"} ${x.code}: ${x.message}`),
      { highlight: true }
    );
  return wrapSvg(s);
}
function sheetLayout(c) {
  const { option: o, panel: pv } = c.i;
  const s = frame(c, 1, `${o.production.panels} \xD7 ${panelLabel(pv)} = ${n1(o.production.kWp)} kWp \xB7 plan view, schematic \xB7 panel rows as entered on the project screen`);
  const GAP = 20;
  const EDGE = 300;
  const arrays = o.arrays.filter((a) => a.panels > 0);
  const plans = arrays.map((a) => {
    const surf = c.i.surfaces.find((x) => x.id === a.surfaceId);
    const rows = rowsFromArrays([a], surf?.panelsPerRow ?? 7);
    const across = Math.max(...rows.map((r) => r.panels));
    const wMm = across * pv.widthMm + (across - 1) * GAP + 2 * EDGE;
    const hMm = rows.length * pv.lengthMm + (rows.length - 1) * GAP + 2 * EDGE;
    const labels = [];
    for (const st of c.strings.filter((x) => x.surfaceId === a.surfaceId)) for (let k = 1; k <= st.series; k++) labels.push({ name: `${st.name}-${k}`, mppt: st.mppt });
    return { a, surf, rows, wMm, hMm, labels };
  });
  const cols = Math.min(3, Math.max(1, plans.length));
  const gridRows = Math.ceil(plans.length / cols);
  const cellW = AREA.w / cols;
  const cellH = (AREA.h - 16) / Math.max(1, gridRows);
  const scale = Math.min(...plans.map((p2) => Math.min((cellW - 12) / p2.wMm, (cellH - 16) / p2.hMm)), 0.012);
  plans.forEach((p2, k) => {
    const cx = AREA.x + k % cols * cellW;
    const cy = AREA.y + Math.floor(k / cols) * cellH;
    const strs = c.strings.filter((x) => x.surfaceId === p2.a.surfaceId);
    s.text(cx, cy + 4, `${p2.surf?.name ?? "Surface"} \xB7 ${p2.a.panels} panels \xB7 ${strs.map((x) => x.name).join(" + ") || "not strung"}${strs.length ? ` \u2192 MPPT ${[...new Set(strs.map((x) => x.mppt))].join(", ")}` : ""}`, {
      size: 2.1,
      weight: "bold"
    });
    const meta = [p2.surf?.type ?? "", p2.surf?.direction && p2.surf.direction !== "unknown" ? `faces ${p2.surf.direction}` : "direction TBC"].filter(Boolean).join(" \xB7 ");
    s.text(cx, cy + 7, meta, { size: 1.8, fill: COLORS.muted });
    const ox = cx + 6;
    const oy = cy + 9;
    s.rect(ox, oy, p2.wMm * scale, p2.hMm * scale, { fill: "#f4f4f4", stroke: "#444", width: 0.3 });
    let idx = 0;
    p2.rows.forEach((r, ri) => {
      for (let j = 0; j < r.panels; j++) {
        const x = ox + (EDGE + j * (pv.widthMm + GAP)) * scale;
        const y2 = oy + (EDGE + ri * (pv.lengthMm + GAP)) * scale;
        const lab = p2.labels[idx++];
        const col = lab ? mpptColor(lab.mppt) : { fill: "#fff", stroke: "#999" };
        s.rect(x, y2, pv.widthMm * scale, pv.lengthMm * scale, { fill: col.fill, stroke: col.stroke, width: 0.25 });
        const fs = Math.min(1.7, pv.widthMm * scale / 3.2);
        s.text(x + pv.widthMm * scale / 2, y2 + pv.lengthMm * scale / 2 + fs / 3, lab?.name ?? "\u2014", { size: fs, anchor: "middle" });
      }
    });
    const w = p2.wMm * scale;
    const h = p2.hMm * scale;
    s.line(ox, oy + h + 2, ox + w, oy + h + 2, { stroke: COLORS.muted, width: 0.2 });
    s.text(ox + w / 2, oy + h + 4.6, `${n0(p2.wMm)}`, { size: 1.8, anchor: "middle", fill: COLORS.muted });
    s.line(ox - 2, oy, ox - 2, oy + h, { stroke: COLORS.muted, width: 0.2 });
    s.raw(`<text x="${ox - 3}" y="${oy + h / 2}" font-size="1.8" fill="${COLORS.muted}" text-anchor="middle" transform="rotate(-90 ${ox - 3} ${oy + h / 2})">${n0(p2.hMm)}</text>`);
  });
  for (const u of o.unstrung.filter((x) => x.panels > 0)) s.text(AREA.x, AREA.y + AREA.h - 10, `Not strung: ${u.panels} panel(s) on ${surfaceName(c, u.surfaceId)}`, { size: 2, fill: COLORS.disclaimer });
  const bar = 5e3 * scale;
  const by = AREA.y + AREA.h - 4;
  s.rect(AREA.x, by - 1.2, bar / 2, 1.2, { fill: "#000", stroke: "#000", width: 0.2 });
  s.rect(AREA.x + bar / 2, by - 1.2, bar / 2, 1.2, { fill: "#fff", stroke: "#000", width: 0.2 });
  s.text(AREA.x, by + 2.4, "0", { size: 1.8 });
  s.text(AREA.x + bar, by + 2.4, "5 m", { size: 1.8, anchor: "middle" });
  s.text(AREA.x + bar + 6, by, `Scale 1:${n0(1 / scale)} on A4 \xB7 dimensions in mm = minimum clear area (panels + ${GAP} mm gaps + ${EDGE} mm edge clearance)`, { size: 1.9, fill: COLORS.muted });
  const mppts = [...new Set(c.strings.map((x) => x.mppt))];
  legend(
    s,
    AREA.x + 120,
    AREA.y + AREA.h - 12,
    mppts.map((m) => ({ color: mpptColor(m).stroke, label: `MPPT ${m} (strings ${mpptLetter(m)}\u2026)`, width: 1.5 }))
  );
  let y = notes(s, NOTES.y, "Panel", [
    `${panelLabel(pv)}: ${n0(pv.lengthMm)} \xD7 ${n0(pv.widthMm)} mm, drawn in portrait rows.`,
    `Label A1-3 = string A1, panel 3 in series. Colour = MPPT.`
  ]);
  y = notes(s, y, "Energy (assumptions)", [
    `${o.production.panels} \xD7 ${pv.watts / 1e3} kWp \xD7 ${o.assumptions.peakSunHours} h \xD7 ${o.assumptions.derating} \u2248 ${n1(o.production.dailyKwh)} kWh/day (orientation factors applied per surface).`
  ]);
  notes(s, y, "Check on site", [
    "Actual slope length, purlin spacing and roof direction.",
    "Shading from parapets, tanks, trees and neighbours (9 am\u20133 pm).",
    "Carport or wall frames: structural engineer\u2019s check and building permit; keep \u2265 2.1 m clear height under bifacial panels.",
    "Strings of different surfaces on one MPPT must be the same length (E-3)."
  ], { numbered: true });
  return wrapSvg(s);
}
function sheetStrings(c) {
  const { option: o, panel: pv } = c.i;
  const inv = o.inverter;
  const a = o.assumptions;
  const s = frame(
    c,
    2,
    `${o.production.panels} \xD7 ${panelLabel(pv)} \xB7 ${c.strings.length} strings \xB7 ` + [...new Set(c.strings.map((x) => x.mppt))].map((m) => `${[...new Set(c.strings.filter((x) => x.mppt === m).map((x) => x.surfaceName))].join(" + ")} \u2192 MPPT ${m}`).join(", ")
  );
  const n2 = c.strings.length;
  const rowH = Math.min(30, (AREA.h - 10) / Math.max(1, n2));
  const maxShown = 12;
  const pw = 8;
  const pg = 1.6;
  const fuse = stringFuseA(pv);
  const maxVoc = Math.max(0, ...c.strings.map((x) => x.vocColdV));
  const spd = dcSpdClassV(maxVoc);
  const boxX = 150;
  const invX = 176;
  const mppts = summariseMppts(o.strings, pv, a);
  c.strings.forEach((st, k) => {
    const y0 = AREA.y + 2 + k * rowH;
    s.text(AREA.x, y0 + 2.4, `String ${st.name} \xB7 ${st.surfaceName}`, { size: 2.2, weight: "bold" });
    s.text(AREA.x + 40, y0 + 2.4, `${st.series} in series \xB7 Voc ${n0(st.vocStcV)} V (cold ${n0(st.vocColdV)} V) \xB7 Vmp ${n0(st.vmpStcV)} V (hot ${n0(st.vmpHotV)} V) \xB7 Isc ${pv.iscA} A`, {
      size: 1.9,
      fill: COLORS.muted
    });
    const py = y0 + 4.5;
    const ph = Math.min(7, rowH - 11);
    const show = st.series <= maxShown ? [...Array(st.series).keys()].map((x2) => x2 + 1) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -1, st.series];
    show.forEach((num4, j) => {
      const x2 = AREA.x + j * (pw + pg);
      if (num4 === -1) {
        s.text(x2 + pw / 2, py + ph / 2 + 0.8, "\u2026", { size: 3, anchor: "middle" });
        return;
      }
      s.rect(x2, py, pw, ph, { fill: mpptColor(st.mppt).fill, stroke: "#333", width: 0.25 });
      s.text(x2 + pw / 2, py + ph / 2 + 0.7, String(num4), { size: 2, anchor: "middle" });
      if (j > 0) s.line(x2 - pg, py + ph + 1.2, x2, py + ph + 1.2, { stroke: "#666", width: 0.2 });
    });
    const endX = AREA.x + show.length * (pw + pg) - pg;
    const yp = py + ph + 3;
    const yn = py + ph + 5.4;
    s.path([[AREA.x, py + ph / 2], [AREA.x - 1.5, py + ph / 2], [AREA.x - 1.5, yp], [boxX, yp]], { stroke: COLORS.pos, width: 0.45 });
    s.path([[endX, py + ph / 2], [endX + 1.5, py + ph / 2], [endX + 1.5, yn], [boxX, yn]], { stroke: COLORS.neg, width: 0.45 });
    s.text(endX + 4, yp - 0.6, `PV1-F ${PV_CABLE_MM2} mm\xB2 +`, { size: 1.7, fill: COLORS.pos });
    s.text(endX + 4, yn + 2.2, `PV1-F ${PV_CABLE_MM2} mm\xB2 \u2212`, { size: 1.7 });
    let x = boxX + 2;
    if (fuse) {
      s.rect(x, yp - 1, 4, 2, { fill: "#fff" });
      s.rect(x, yn - 1, 4, 2, { fill: "#fff" });
      s.text(x + 2, yn + 3, `gPV ${fuse} A`, { size: 1.5, anchor: "middle" });
      x += 5;
    }
    s.line(boxX, yp, x, yp, { stroke: COLORS.pos, width: 0.45 });
    s.line(boxX, yn, x, yn, { stroke: COLORS.neg, width: 0.45 });
    s.rect(x, yp - 1.6, 6, yn - yp + 3.2, { fill: "#fff" });
    s.text(x + 3, (yp + yn) / 2 + 0.6, "ISO", { size: 1.6, anchor: "middle" });
    s.line(x + 6, yp, invX, yp, { stroke: COLORS.pos, width: 0.45 });
    s.line(x + 6, yn, invX, yn, { stroke: COLORS.neg, width: 0.45 });
    s.text(invX - 1, yp - 0.6, `PV${mppts.findIndex((m) => m.mppt === st.mppt) >= 0 ? `${st.mppt}.${st.input}` : ""}`, { size: 1.7, anchor: "end", weight: "bold" });
  });
  for (const m of mppts) {
    const ks = c.strings.map((x, k) => x.mppt === m.mppt ? k : -1).filter((k) => k >= 0);
    const top = AREA.y + 2 + ks[0] * rowH + 2.5;
    const bottom = AREA.y + 2 + ks[ks.length - 1] * rowH + rowH - 2;
    s.rect(boxX - 2, top, 22, bottom - top, { stroke: mpptColor(m.mppt).stroke, dash: "1.5 1", width: 0.35 });
    s.text(boxX + 9, top + 2.6, `DC box ${mpptLetter(m.mppt)} (MPPT ${m.mppt})`, { size: 1.7, anchor: "middle", weight: "bold" });
    s.box(boxX + 12, bottom - 6, 7, 4, [`SPD T2`], {}, 1.4);
    s.earth(boxX + 15.5, bottom - 2, COLORS.earth);
  }
  const limit = designDcLimitV(inv);
  const invTop = AREA.y + 4;
  const invH = Math.max(60, n2 * rowH - 8);
  s.rect(invX, invTop, 31, invH, { fill: "#fff8e1", stroke: "#8d6e00", width: 0.4 });
  const invLines = [
    ...wrap(inv.model, 29, 2),
    "",
    `${inv.mpptCount} MPPT \xB7 ${inv.mpptRangeV[0]}\u2013${inv.mpptRangeV[1]} V`,
    `${limit < inv.maxDcV ? `${limit} V standby \xB7 ` : ""}${inv.maxDcV} V max DC`,
    ...[...Array(inv.mpptCount).keys()].map((k) => {
      const l = mpptLimits(inv, k + 1);
      return `MPPT ${k + 1}: ${l.inputs} in \xB7 ${l.maxInputCurrentA} A / ${l.maxIscA} A Isc`;
    }),
    inv.maxInputCurrentPerInputA ? `${inv.maxInputCurrentPerInputA} A per string input` : "",
    `max PV ${n1(inv.maxPvKwp)} kWp`,
    inv.specsUnverified ? "SPECS UNVERIFIED" : ""
  ].filter((x, k, arr) => x !== "" || k > 0 && arr[k - 1] !== "");
  invLines.forEach((t, k) => s.text(invX + 15.5, invTop + 4 + k * 2.6, t, { size: k < 2 ? 1.9 : 1.7, anchor: "middle", weight: k === 0 ? "bold" : "normal" }));
  s.earth(invX + 15.5, invTop + invH, COLORS.earth);
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.pos, label: "positive (+)" },
    { color: COLORS.neg, label: "negative (\u2212)" }
  ], true);
  const ratio = o.production.kWp / inv.acKw;
  const checkLines = mppts.flatMap((m) => {
    const lim = mpptLimits(inv, m.mppt);
    const maxIn = Math.max(...m.perInput.map((p2) => p2.impA));
    return [
      `MPPT ${m.mppt}: cold Voc ${n0(m.vocColdV)} V \u2264 ${limit} V ${m.vocColdV <= limit ? "\u2713" : "\u2717"} \xB7 hot Vmp ${n0(m.vmpHotV)} V \u2265 ${inv.mpptRangeV[0]} V ${m.vmpHotV >= inv.mpptRangeV[0] ? "\u2713" : "\u2717"}`,
      `MPPT ${m.mppt}: Imp ${n1(m.impTotalA)} A \u2264 ${lim.maxInputCurrentA} A, Isc ${n1(m.iscTotalA)} A \u2264 ${lim.maxIscA} A${inv.maxInputCurrentPerInputA ? `, ${n1(maxIn)} A per input \u2264 ${inv.maxInputCurrentPerInputA} A` : ""}`
    ];
  });
  let y = notes(s, NOTES.y, "Safety checks (doc 02 \xA74)", [
    `Cold Voc = series \xD7 ${pv.vocV} V \xD7 ${a.coldVocFactor}; hot Vmp at ${a.hotCellTempC} \xB0C cell.`,
    ...checkLines,
    `PV / inverter: ${n1(o.production.kWp)} kWp \xF7 ${inv.acKw} kW = ${ratio.toFixed(2)} (max ${n1(inv.maxPvKwp)} kWp).`
  ], { numbered: true });
  const paralleled = c.strings.some((x) => x.parallel > 1);
  y = notes(s, y, "Protection", [
    fuse ? `gPV string fuse ${fuse} A, 1000 V DC, in + and \u2212 of every string${paralleled ? " (required: strings are paralleled)" : ""} (\u2265 1.56 \xD7 Isc = ${n1(1.56 * pv.iscA)} A${pv.maxSeriesFuseA ? `, \u2264 ${pv.maxSeriesFuseA} A panel max series fuse` : ""}).` : `gPV string fuse in + and \u2212 of every string: no standard size between 1.56 \xD7 Isc = ${n1(1.56 * pv.iscA)} A and the panel's max series fuse; check the datasheet.`,
    `DC isolator per string, \u2265 1000 V DC, \u2265 32 A, lockable.`,
    `DC SPD Type 2 per MPPT, Ucpv \u2265 1.2 \xD7 ${n0(maxVoc)} = ${n0(1.2 * maxVoc)} V \u2192 ${spd} V DC class. Earth lead < 0.5 m.`,
    `Cable PV1-F ${PV_CABLE_MM2} mm\xB2 (\u2248 ${PV_CABLE_A} A free air) \u2265 1.56 \xD7 Isc = ${n1(1.56 * pv.iscA)} A per string \u2713. Voltage drop on E-7.`
  ]);
  notes(s, y, "Commissioning", [
    "With isolators OFF, measure each string\u2019s Voc and polarity. Strings of equal length should read within \u2248 5 V.",
    "Record Voc, Isc and insulation resistance on the commissioning sheet."
  ]);
  return wrapSvg(s);
}
function sheetBattery(c) {
  const { option: o, battery } = c.i;
  const inv = o.inverter;
  if (!c.hasBattery) {
    const s2 = frame(c, 3, "This option has no battery");
    s2.text(AREA.x + AREA.w / 2, AREA.y + AREA.h / 2, "No battery in this design option. Sheet kept for numbering.", { size: 3, anchor: "middle", fill: COLORS.muted });
    return wrapSvg(s2);
  }
  const b2 = battery;
  const nb = o.batteryCount;
  const bp = batteryProtection(inv, b2, nb);
  const perA = Math.min(b2.maxDischargeA ?? bp.currentA / nb, bp.currentA);
  const branch = batteryCableFor(1.25 * perA);
  const egc = egcMm2(bp.mccbA);
  const s = frame(
    c,
    3,
    `${nb} \xD7 ${b2.model}${nb > 1 ? " in parallel on a busbar pair" : ""} \xB7 one 2-pole ${bp.mccbA} A DC breaker \xB7 ${b2.nominalV} V DC to ${inv.model}`
  );
  const shown = nb <= 4 ? [...Array(nb).keys()] : [0, 1, 2, nb - 1];
  const bw = 34;
  const gap = 8;
  const bx0 = AREA.x + 6;
  const by = AREA.y + 14;
  const bh = 20;
  const busP = by + bh + 22;
  const busN = busP + 26;
  const busEnd = bx0 + shown.length * (bw + gap) - gap + 6;
  const brX = busEnd + 12;
  const invX = 168;
  shown.forEach((k, j) => {
    const x = bx0 + j * (bw + gap);
    if (nb > 4 && j === 3) s.text(x - gap / 2, by + bh / 2, "\u2026", { size: 4, anchor: "middle" });
    s.box(x, by, bw, bh, [`Battery ${k + 1}${nb > 1 ? k === 0 ? " \xB7 MASTER" : " \xB7 SLAVE" : ""}`, ...wrap(b2.model, bw - 2, 1.7), `${b2.nominalV} V \xB7 ${b2.ah} Ah`, nb > 1 ? `address ${k + 1}` : "built-in BMS"], { fill: "#eef3fb" }, 1.7);
    const xp = x + 8;
    const xn = x + bw - 8;
    s.line(xp, by + bh, xp, by + bh + 6, { stroke: COLORS.pos, width: 0.5 });
    s.rect(xp - 1.5, by + bh + 6, 3, 6, { fill: "#fff" });
    s.text(xp + 2.5, by + bh + 9, `${bp.fuseA} A`, { size: 1.7 });
    s.text(xp + 2.5, by + bh + 11.3, "Class T", { size: 1.7 });
    s.line(xp, by + bh + 12, xp, busP, { stroke: COLORS.pos, width: 0.5 });
    s.line(xn, by + bh, xn, busN, { stroke: COLORS.neg, width: 0.5 });
    s.text(xp - 1, busP - 2, `${branch.mm2} mm\xB2`, { size: 1.6, anchor: "end", fill: COLORS.pos });
    s.text(xn - 1, busN - 2, `${branch.mm2} mm\xB2`, { size: 1.6, anchor: "end" });
    s.earth(x + bw / 2, by + bh, COLORS.earth);
  });
  if (nb > 1) {
    s.rect(bx0 - 2, busP - 1, busEnd - bx0 + 2, 2, { fill: "#f6d5d5", stroke: COLORS.pos, width: 0.3 });
    s.text(bx0, busP + 4, `+ busbar \xB7 copper \xB7 \u2265 ${Math.max(400, bp.mccbA)} A \xB7 insulated cover`, { size: 1.8 });
    s.rect(bx0 - 2, busN - 1, busEnd - bx0 + 2, 2, { fill: "#e0e0e0", stroke: "#000", width: 0.3 });
    s.text(bx0, busN + 4, `\u2212 busbar \xB7 copper \xB7 \u2265 ${Math.max(400, bp.mccbA)} A \xB7 insulated cover`, { size: 1.8 });
  }
  s.box(brX, busP - 4, 22, busN - busP + 8, ["DC breaker", "2-pole MCCB", `${bp.mccbA} A \xB7 \u2265 80 V DC`, "lockable OFF"], {}, 1.8);
  s.line(busEnd - 6, busP, brX, busP, { stroke: COLORS.pos, width: 0.6 });
  s.line(busEnd - 6, busN, brX, busN, { stroke: COLORS.neg, width: 0.6 });
  s.line(brX + 22, busP, invX, busP, { stroke: COLORS.pos, width: 0.6 });
  s.line(brX + 22, busN, invX, busN, { stroke: COLORS.neg, width: 0.6 });
  s.text(brX + 23, busP - 1, `${bp.mm2} mm\xB2 \u2248 ${c.runs.batteryM} m`, { size: 1.7, fill: COLORS.pos });
  s.text(brX + 23, busN - 1, `${bp.mm2} mm\xB2`, { size: 1.7 });
  s.box(invX, by + 6, 36, busN - by + 6, [...wrap(inv.model, 34, 1.9), "", `${inv.batteryClass} battery \xB7 ${inv.batteryVoltageRangeV ? `${inv.batteryVoltageRangeV[0]}\u2013${inv.batteryVoltageRangeV[1]} V` : ""}`, `max ${n0(bp.currentA)} A charge / discharge`, "", "BAT+ / BAT\u2212", "BMS (CAN / RS485)"], { fill: "#fff8e1", stroke: "#8d6e00" }, 1.8);
  s.earth(invX + 18, busN + 12, COLORS.earth);
  s.path([[bx0 + bw / 2, by], [bx0 + bw / 2, by - 6], [invX + 30, by - 6], [invX + 30, by + 6]], { stroke: COLORS.comms, dash: "1.2 0.8", width: 0.4 });
  s.text(bx0 + bw / 2 + 2, by - 7, `${nb > 1 ? "master " : ""}BMS COMM \u2192 inverter BMS port \xB7 protocol and pin-out per both manuals`, { size: 1.8, fill: COLORS.comms });
  if (nb > 1) s.text(bx0 + bw + 1, by + bh / 2, "link", { size: 1.6, fill: COLORS.comms });
  s.text(AREA.x, busN + 14, `Earth: battery cases and rack, DC breaker enclosure and inverter chassis \u2192 main earth bar, ${mm2(egc)} green (EGC for a ${bp.mccbA} A OCPD, PEC Table 2.50.6.13).`, {
    size: 1.9,
    fill: COLORS.earth
  });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.pos, label: "positive (+)" },
    { color: COLORS.neg, label: "negative (\u2212)" },
    { color: COLORS.comms, dash: "1.2 0.8", label: "communication" },
    { color: COLORS.earth, label: `earth (${mm2(egc)})` }
  ], true);
  const compat = o.checks.find((x) => x.code === "BATTERY_COMPAT");
  let y = notes(s, NOTES.y, "Sizing basis (125 %, datasheets)", [
    `Battery circuit: lower of the inverter max (${n0(bp.currentA)} A) and ${nb} \xD7 battery max \u2192 ${n0(bp.currentA)} A \xD7 1.25 = ${n0(bp.needA)} A.`,
    `Main cable ${mm2(bp.mm2)} flexible copper (\u2248 ${bp.cableA} A at 40 \xB0C) \xB7 DC MCCB ${bp.mccbA} A 2-pole.`,
    `Each battery: ${n0(perA)} A \xD7 1.25 = ${n0(1.25 * perA)} A \u2192 ${mm2(branch.mm2)} branch cable and Class T ${bp.fuseA} A fuse. Check the fuse \u2264 the battery BMS breaker.`
  ]);
  y = notes(s, y, "Open before purchase", [
    compat?.status === "pass" ? `Compatibility: ${compat.message}` : `Written inverter \u2194 battery compatibility including CAN protocol${nb > 1 ? ` and ${nb} packs in parallel` : ""}. ${compat?.message ?? ""}`,
    b2.ip && /IP2/.test(b2.ip) ? `${b2.ip}: indoor only. Rack sized for the pack weight on the datasheet.` : "Mount per the battery manual; keep clear of direct sun."
  ], { highlight: compat?.status !== "pass" });
  notes(s, y, "Wiring", [
    nb > 1 ? "Battery \u2192 busbar cables equal length (\xB1 5 cm). Match voltages within 0.1 V before paralleling." : "Battery to breaker cable as short as possible (< 2 m).",
    "Tinned copper tube lugs, hydraulic crimp, heat-shrink; torque to spec.",
    "ON: battery switches \u2192 DC breaker \u2192 inverter. OFF: reverse."
  ]);
  return wrapSvg(s);
}
function sheetAc(c) {
  const { option: o } = c.i;
  const inv = o.inverter;
  const ac = acProtection(inv);
  const egc = egcMm2(ac.breakerA);
  const poles = c.three ? "4P" : "2P";
  const cond = c.three ? `${mm2(ac.mm2)} 3L+N + ${mm2(egc)} G` : `${mm2(ac.mm2)} L+N + ${mm2(egc)} G`;
  const backupA = backupLoadKwOf(o.assumptions) * 1e3 / (c.three ? Math.sqrt(3) * 400 : 230);
  const rccbA = rccbRatingA(ac);
  const ts = transferSwitch(ac, o.assumptions);
  const s = frame(c, 4, `${c.du} \u2192 main panel \u2192 inverter GRID port \xB7 inverter BACK-UP port \u2192 ${ts.ats ? "ATS" : "changeover"} \u2192 essential-loads panel \xB7 every run = ${c.three ? "3L + N + PE" : "L + N + PE"}`);
  const W2 = { stroke: COLORS.ac, width: 0.55 };
  s.box(AREA.x, AREA.y + 12, 26, 13, [c.du, "service drop", c.three ? "400/230 V 3-ph" : "230 V 1-ph"], { fill: "#eee" }, 1.9);
  s.line(AREA.x + 13, AREA.y + 25, AREA.x + 13, AREA.y + 40, W2);
  s.box(AREA.x, AREA.y + 40, 26, 11, ["kWh meter", `${c.du} (net / bi-dir.)`], { fill: "#eee" }, 1.9);
  s.line(AREA.x + 13, AREA.y + 51, AREA.x + 13, AREA.y + 70, W2);
  s.circle(AREA.x + 13, AREA.y + 62, 2, { stroke: COLORS.comms });
  s.text(AREA.x + 16, AREA.y + 62.6, "CT", { size: 1.8, fill: COLORS.comms });
  const mp = { x: AREA.x + 32, y: AREA.y + 50, w: 46, h: 62 };
  s.rect(mp.x, mp.y, mp.w, mp.h, { width: 0.4 });
  s.text(mp.x, mp.y - 1.5, "Main panel (existing) \xB7 N\u2013E bond here", { size: 2, weight: "bold" });
  s.line(AREA.x + 13, AREA.y + 70, mp.x + 4, AREA.y + 70, W2);
  s.box(mp.x + 4, mp.y + 16, 15, 7, ["Main " + poles, "existing, size TBC"], {}, 1.6);
  const ways = [
    [`Solar feed ${poles} ${ac.breakerA} A`, "\u2192 inverter GRID"],
    [`Bypass feed ${poles} ${ac.breakerA} A`, ts.ats ? "\u2192 ATS reserve" : "\u2192 changeover II"],
    ["Non-backup loads", "everything not on the brownout list"]
  ];
  ways.forEach((w, k) => s.box(mp.x + 24, mp.y + 4 + k * 14, 20, 9, w, {}, 1.6));
  s.line(mp.x + 19, mp.y + 19.5, mp.x + 22, mp.y + 19.5, { width: 0.4 });
  s.line(mp.x + 22, mp.y + 8, mp.x + 22, mp.y + 4 + 2 * 14 + 4.5, { width: 0.6 });
  ways.forEach((_, k) => s.line(mp.x + 22, mp.y + 8.5 + k * 14, mp.x + 24, mp.y + 8.5 + k * 14, { width: 0.4 }));
  s.earth(mp.x + 8, mp.y + mp.h, COLORS.earth);
  const iv = { x: mp.x + mp.w + 16, y: AREA.y + 34, w: 36, h: 58 };
  s.box(iv.x, iv.y, iv.w, iv.h, [...wrap(inv.model, 34, 1.9), `${inv.acKw} kW \xB7 ${inv.phase}-phase`, "", "GRID port", `max ${n1(ac.currentA)} A`, "", "BACK-UP (load) port", ac.passThroughA ? `pass-through ${ac.passThroughA} A` : "", "", "(PV: E-3 \xB7 battery: E-4)"], { fill: "#fff8e1", stroke: "#8d6e00" }, 1.8);
  const feedY = mp.y + 8.5;
  s.path([[mp.x + 44, feedY], [iv.x - 8, feedY], [iv.x - 8, iv.y + 20], [iv.x, iv.y + 20]], W2);
  s.text(mp.x + 46, feedY - 1, cond, { size: 1.7, fill: COLORS.ac });
  s.box(iv.x - 13, iv.y + 3, 10, 7, ["AC SPD T2", c.three ? "4P 275 V" : "2P 275 V"], {}, 1.5);
  s.line(iv.x - 8, iv.y + 10, iv.x - 8, iv.y + 20, { stroke: COLORS.earth, width: 0.25, dash: "0.8 0.6" });
  const co = { x: iv.x + iv.w + 20, y: iv.y + 32, w: 22, h: 16 };
  s.box(iv.x + iv.w + 3, iv.y + 38, 14, 7, [`Load out`, `${poles} ${ac.breakerA} A`], {}, 1.6);
  s.line(iv.x + iv.w, iv.y + 41.5, iv.x + iv.w + 3, iv.y + 41.5, W2);
  s.line(iv.x + iv.w + 17, iv.y + 41.5, co.x, iv.y + 41.5, W2);
  s.box(co.x, co.y, co.w, co.h, ts.ats ? ["ATS (automatic)", `${poles} ${ts.ratingA} A`, "normal = inverter", "reserve = grid"] : ["Changeover", `${poles} ${ts.ratingA} A I-0-II`, "break-before-make", "I = inverter \xB7 II = grid"], {}, 1.6);
  const bypassY = mp.y + 4 + 14 + 4.5;
  s.path([[mp.x + 44, bypassY], [mp.x + 48, bypassY], [mp.x + 48, mp.y + mp.h + 6], [co.x + co.w / 2, mp.y + mp.h + 6], [co.x + co.w / 2, co.y + co.h]], W2);
  s.text(mp.x + 50, mp.y + mp.h + 5, `${cond} (grid direct, maintenance bypass)`, { size: 1.7, fill: COLORS.ac });
  const bk = { x: co.x - 8, y: AREA.y + 4, w: 40, h: 46 };
  s.rect(bk.x, bk.y, bk.w, bk.h, { width: 0.4 });
  s.text(bk.x, bk.y - 1.5, "Essential-loads panel \xB7 N and PE separate", { size: 1.9, weight: "bold" });
  s.box(bk.x + 2, bk.y + 3, 17, 7, [`RCCB ${poles} ${rccbA} A`, "30 mA type A"], {}, 1.5);
  s.box(bk.x + 21, bk.y + 3, 17, 7, ["AC SPD T2", c.three ? "4P 275 V" : "2P 275 V"], {}, 1.5);
  ["Lights", "Outlets", "Ref", "Wi-Fi / CCTV", "Water pump", "Spare"].forEach((t, k) => s.box(bk.x + 2 + k % 2 * 19, bk.y + 13 + Math.floor(k / 2) * 9, 17, 7, [`MCB __ A`, t], {}, 1.5));
  s.text(bk.x + 2, bk.y + bk.h - 2, `essential loads \u2264 ${backupLoadKwOf(o.assumptions)} kW (\u2248 ${n0(backupA)} A)`, { size: 1.6, fill: COLORS.muted });
  s.line(co.x + co.w / 2, co.y, co.x + co.w / 2, bk.y + bk.h, W2);
  s.text(co.x + co.w / 2 + 1, co.y - 3, cond, { size: 1.7, fill: COLORS.ac });
  s.rect(iv.x + 1, iv.y + iv.h + 6, 26, 11, { fill: COLORS.hold, stroke: COLORS.disclaimer, dash: "1 0.7" });
  s.lines(iv.x + 14, iv.y + iv.h + 9.6, ["N\u2013PE bond relay", "only if the inverter has none", "closes on grid loss"], { size: 1.6, anchor: "middle", fill: COLORS.disclaimer });
  s.box(AREA.x, AREA.y + AREA.h - 24, 34, 12, ["Smart meter + CT", "RS485 \u2192 inverter METER port", "(confirm in the box)"], { fill: "#e3f2fd", stroke: COLORS.comms }, 1.7);
  s.path([[AREA.x + 13, AREA.y + 64], [AREA.x + 4, AREA.y + 64], [AREA.x + 4, AREA.y + AREA.h - 24]], { stroke: COLORS.comms, dash: "1.2 0.8", width: 0.35 });
  s.path([[AREA.x + 34, AREA.y + AREA.h - 18], [iv.x + 32, AREA.y + AREA.h - 18], [iv.x + 32, iv.y + iv.h]], { stroke: COLORS.comms, dash: "1.2 0.8", width: 0.35 });
  s.text(AREA.x + 36, AREA.y + AREA.h - 19, "RS485 / CAT6 to inverter meter port \xB7 enables zero-export", { size: 1.7, fill: COLORS.comms });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.ac, label: `new solar AC wiring (${c.three ? "3L+N+G" : "L+N+G"})` },
    { color: COLORS.comms, dash: "1.2 0.8", label: "metering / comms" }
  ], true);
  const grid75 = ac.currentA > ac.breakerA;
  let y = notes(s, NOTES.y, "Sizing basis (125 %, datasheets)", [
    `Inverter max AC current ${n1(ac.currentA)} A (larger of output and grid input) \xD7 1.25 = ${n1(ac.needA)} A \u2192 ${poles} MCB ${ac.breakerA} A, curve C, 10 kA.`,
    `THHN ${mm2(ac.mm2)} = ${ac.wireA} A at 75 \xB0C \u2265 ${n1(ac.needA)} A \u2713.`,
    `EGC ${mm2(egc)} for a ${ac.breakerA} A OCPD (PEC Table 2.50.6.13).`,
    `${ts.ats ? "The ATS" : "Changeover"} is break-before-make, so the inverter output can never be paralleled with ${c.du}.`
  ]);
  y = notes(s, y, "Hold points", [
    "Backup neutral earthing: in outage mode the inverter opens grid L and N. Confirm it bonds N\u2013PE inside; if not, fit the external N\u2013PE relay so the 30 mA RCCB can trip.",
    `Existing main breaker and busbar: size unknown. The main must be \u2265 the ${ac.breakerA} A solar feed and the busbar must take the back-fed current (120 % rule) unless export is held at zero.`,
    ...ac.passThroughA ? [`Whole-house pass-through (${ac.passThroughA} A): if the whole house runs through the inverter, size the feed to the main breaker instead.`] : [],
    ...grid75 ? [`Grid draw ${n1(ac.currentA)} A exceeds ${ac.breakerA} A: limit grid charging in the inverter settings.`] : []
  ], { numbered: true, highlight: true });
  notes(s, y, "Labels", ['All panels "DUAL POWER SOURCE" with a breaker schedule (PEC).', `Apply to ${c.du} for net-metering or zero-export before energising export.`]);
  return wrapSvg(s);
}
function sheetEarthing(c) {
  const { option: o } = c.i;
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, c.i.battery, o.batteryCount) : null;
  const egcPv = Math.max(8, egcMm2(ac.breakerA));
  const egcBat = bp ? egcMm2(bp.mccbA) : 0;
  const s = frame(c, 5, "One common earth for PV, DC, battery and AC \xB7 every metal part bonds to one main earth bar, then to the ground rods");
  const G = { stroke: COLORS.earth, width: 0.5 };
  const arrays = o.arrays.filter((a) => a.panels > 0);
  const aw = Math.min(48, (AREA.w - 10) / Math.max(1, arrays.length) - 6);
  const meb = AREA.y + 88;
  arrays.forEach((a, k) => {
    const x = AREA.x + 6 + k * (aw + 6);
    const surf = c.i.surfaces.find((u) => u.id === a.surfaceId);
    s.box(x, AREA.y + 8, aw, 11, [`${surf?.name ?? "Surface"} array`, `${a.panels} panels \xB7 rails + frames${surf?.type === "carport" ? " + steel" : ""}`], { fill: "#eef3fb" }, 1.8);
    s.line(x + aw / 2, AREA.y + 19, x + aw / 2, AREA.y + 34, G);
    s.text(x + aw / 2 + 1, AREA.y + 27, `${mm2(egcPv)} green`, { size: 1.7, fill: COLORS.earth });
  });
  s.line(AREA.x + 6 + aw / 2, AREA.y + 34, AREA.x + 6 + (arrays.length - 1) * (aw + 6) + aw / 2, AREA.y + 34, G);
  const mppts = [...new Set(c.strings.map((x) => x.mppt))];
  const eq = [
    ...mppts.map((m) => ({ name: `DC box ${mpptLetter(m)}`, sub: "PE bar + DC SPD", egc: egcPv })),
    { name: "Inverter", sub: "chassis PE terminal", egc: egcPv },
    ...bp ? [{ name: "Battery rack", sub: "rack + cases + DC breaker", egc: egcBat, hl: true }] : [],
    { name: "Main panel", sub: "PE bus \xB7 N\u2013E bond", egc: 0 },
    { name: "Essential-loads panel", sub: "PE bar + AC SPD", egc: egcPv }
  ];
  const ew = Math.min(30, (AREA.w - 8) / eq.length - 3);
  s.line(AREA.x + 6 + aw / 2, AREA.y + 34, AREA.x + 6 + aw / 2, AREA.y + 46, G);
  eq.forEach((e, k) => {
    const x = AREA.x + 4 + k * (ew + 3);
    s.box(x, AREA.y + 46, ew, 10, [e.name, e.sub], { fill: e.hl ? "#fff3cd" : "#fff" }, 1.6);
    s.line(x + ew / 2, AREA.y + 56, x + ew / 2, meb, G);
    s.text(x + ew / 2 + 1, AREA.y + 72, e.egc ? `${mm2(e.egc)} green` : "PE bus \u2192 MEB", { size: 1.6, fill: COLORS.earth, weight: e.hl ? "bold" : "normal" });
  });
  const mebW = eq.length * (ew + 3) + 2;
  s.rect(AREA.x + 2, meb, mebW, 5, { fill: "#e8c9a0", stroke: "#6d4c41", width: 0.4 });
  s.text(AREA.x + 2 + mebW / 2, meb + 3.4, "MAIN EARTH BAR (MEB) \xB7 copper \xB7 near the main panel / inverter", { size: 1.9, anchor: "middle", weight: "bold" });
  const E = { stroke: COLORS.electrode, width: 0.9 };
  const rodY = meb + 26;
  const mid = AREA.x + 2 + mebW / 2;
  const xs = [mid - 50, mid, mid + 50];
  s.line(mid, meb + 5, mid, meb + 14, E);
  s.text(mid + 1.5, meb + 10, "22 mm\xB2 bare copper (GEC)", { size: 1.7, fill: COLORS.electrode });
  s.line(xs[0], meb + 14, xs[2], meb + 14, E);
  xs.forEach((x, k) => {
    s.line(x, meb + 14, x, rodY + 10, { stroke: COLORS.electrode, width: 1.6 });
    s.text(x, rodY + 14, `Rod ${k + 1}`, { size: 1.9, anchor: "middle", weight: "bold" });
  });
  s.text((xs[0] + xs[1]) / 2, rodY + 3, "\u2265 2.4 m", { size: 1.8, anchor: "middle" });
  s.text((xs[1] + xs[2]) / 2, rodY + 3, "\u2265 2.4 m", { size: 1.8, anchor: "middle" });
  s.text(mid, rodY + 18, '3 \xD7 copper-bonded rods 16 mm (5/8") \xD7 2.4 m, bronze clamps \xB7 bond to the existing service electrode', { size: 1.8, anchor: "middle" });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.earth, label: "equipment earth" },
    { color: COLORS.electrode, label: "grounding electrode system (22 mm\xB2)", width: 0.9 }
  ], true);
  notes(s, NOTES.y, "Rules", [
    "Target < 5 \u03A9, measured with a 3-pole tester in the dry season. If higher, add a rod or enhancement compound.",
    `One system only. Any extra rod (e.g. a carport footing) bonds to this same system and to the existing ${c.du} service electrode.`,
    "Do NOT earth PV+ or PV\u2212. The inverter is transformerless, so only frames and enclosures are earthed.",
    "Bond every rail run with a lug, and every panel with bonding clips under the clamps (anodizing blocks contact).",
    "SPD earth leads < 0.5 m and straight.",
    "N\u2013E bond only in the main service panel. The essential-loads panel keeps N and PE apart, except via the inverter\u2019s N\u2013PE relay in outage mode (E-5).",
    `EGC sizes per PEC Table 2.50.6.13: ${mm2(egcPv)} for PV and ${ac.breakerA} A AC circuits${bp ? `, ${mm2(egcBat)} for the ${bp.mccbA} A battery circuit` : ""}. GEC 22 mm\xB2 bare copper.`
  ], { numbered: true });
  return wrapSvg(s);
}
function sheetLoads(c) {
  const { option: o, panel: pv } = c.i;
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, c.i.battery, o.batteryCount) : null;
  const vAc = c.three ? 400 : 230;
  const egcAc = egcMm2(ac.breakerA);
  const backupA = backupLoadKwOf(o.assumptions) * 1e3 / (c.three ? Math.sqrt(3) * 400 : 230);
  const poles = c.three ? "4P" : "2P";
  const s = frame(c, 6, "New circuits added by the solar system \xB7 conductor ampacity and voltage drop \xB7 lengths are estimates until measured on site");
  s.text(AREA.x, AREA.y + 3, "Load schedule (new solar circuits)", { size: 2.8, weight: "bold" });
  const sched = [
    ["Ckt", "Description", "Load", "Volts", "Amps (design)", "Protection", "Conductor", "EGC"],
    ["1", `Solar feed: main panel \u2192 inverter GRID port`, `${n0(o.inverter.acKw * 1e3)} VA`, `${vAc}`, `${n1(ac.currentA)} \xD7 1.25 = ${n1(ac.needA)}`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)],
    ["2", `Inverter BACK-UP port \u2192 ${o.assumptions.transferSwitch === "ats" ? "ATS" : "changeover"} \u2192 essential-loads panel`, `${n0(backupLoadKwOf(o.assumptions) * 1e3)} VA (essential)`, `${vAc}`, `${n1(backupA)} (max ${n1(ac.currentA)})`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)],
    ["3", `Bypass feed: main panel \u2192 ${o.assumptions.transferSwitch === "ats" ? "ATS reserve" : "changeover II"}`, "as ckt 2", `${vAc}`, `${n1(ac.currentA)}`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)]
  ];
  if (bp)
    sched.push(["4", `Battery DC: ${o.batteryCount} \xD7 ${c.i.battery.kwh} kWh \u2192 inverter`, `${n0(bp.currentA * c.i.battery.nominalV)} W`, `${c.i.battery.nominalV} DC`, `${n0(bp.currentA)} \xD7 1.25 = ${n0(bp.needA)}`, `DC MCCB 2P ${bp.mccbA} A`, `flex Cu ${mm2(bp.mm2)}`, mm2(egcMm2(bp.mccbA))]);
  sched.push([
    bp ? "5" : "4",
    `PV DC strings (${c.strings.length}), each to its own inverter input`,
    `${n0(o.production.kWp * 1e3)} Wp`,
    `\u2264 ${n0(Math.max(...c.strings.map((x) => x.vocColdV)))} DC`,
    `Isc ${pv.iscA} \xD7 1.56 = ${n1(1.56 * pv.iscA)}`,
    c.strings.some((x) => x.parallel > 1) ? `gPV ${stringFuseA(pv) ?? "\u2014"} A + isolator` : "DC isolator",
    `PV1-F ${PV_CABLE_MM2} mm\xB2`,
    mm2(Math.max(8, egcAc))
  ]);
  let y = table(s, AREA.x, AREA.y + 5, [9, 50, 22, 13, 30, 26, 26, 14], sched, 1.8);
  y += 6;
  s.text(AREA.x, y, "Voltage drop (copper at 75 \xB0C, \u03C1 = 0.021 \u03A9\xB7mm\xB2/m)", { size: 2.8, weight: "bold" });
  const vdRows = [["Circuit", "Current A", "Length m (one way)", "Size", "Voltage V", "Drop V", "Drop %", "Limit"]];
  const pushVd = (name2, i, l, a, v, three, limit) => {
    const pct5 = voltageDropPct(l, i, a, v, three);
    vdRows.push([name2, n1(i), n1(l), mm2(a), n0(v), n1(pct5 / 100 * v), `${pct5.toFixed(2)} %`, `${limit} % ${pct5 <= limit ? "\u2713" : "\u2717"}`]);
  };
  for (const st of c.strings) pushVd(`PV string ${st.name} (${st.surfaceName}), at hot Vmp`, pv.impA * st.parallel, c.runs.pvStringM, PV_CABLE_MM2, st.vmpHotV, false, 3);
  if (bp) pushVd("Battery \u2192 inverter", bp.currentA, c.runs.batteryM, bp.mm2, c.i.battery.nominalV, false, 2);
  pushVd("Inverter GRID port \u2194 main panel", ac.currentA, c.runs.acM, ac.mm2, vAc, c.three, 3);
  pushVd("Inverter BACK-UP port \u2192 essential loads", Math.min(backupA, ac.currentA), c.runs.acM, ac.mm2, vAc, c.three, 3);
  table(s, AREA.x, y + 2, [62, 17, 22, 15, 17, 16, 18, 23], vdRows.slice(0, 14), 1.8);
  let ny = notes(s, NOTES.y, "Method", [
    `Drop % = ${c.three ? "\u221A3 (AC 3-ph) or 2" : "2"} \xD7 L \xD7 I \xD7 \u03C1 \xF7 A \xF7 V \xD7 100.`,
    "Limits: 3 % per PV or AC circuit, 2 % on the 48 V battery circuit, 5 % total feeder + branch (PEC recommendation).",
    "PV strings use Imp at hot-day Vmp (worst case). AC uses the inverter\u2019s max current."
  ]);
  ny = notes(s, ny, "Assumed lengths (change in the app)", [
    `PV string run ${c.runs.pvStringM} m one way (same as the purchasing list).`,
    `Battery ${c.runs.batteryM} m \xB7 AC runs ${c.runs.acM} m.`,
    "Measure on site and re-issue if any circuit fails."
  ]);
  notes(s, ny, "Existing house", [
    "Attach the existing load schedule of the main panel. The main breaker and service entrance must carry the house load plus the solar feed (E-5 hold point 2)."
  ], { highlight: true });
  return wrapSvg(s);
}
function wrapSvg(s) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}mm" height="${PAGE_H}mm" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Arial, Helvetica, sans-serif">${s.toString()}</svg>`;
}
function drawingSet(input) {
  const c = context(input);
  const svgs = [sheetGeneral(c), sheetLayout(c), sheetStrings(c), sheetBattery(c), sheetAc(c), sheetEarthing(c), sheetLoads(c)];
  return SHEET_TITLES.map((t, k) => ({ ...t, svg: svgs[k] }));
}
function drawingSetHtml(input) {
  const sheets = drawingSet(input);
  const title = `Permit drawings \xB7 ${input.project.clientName || "Untitled project"} \xB7 ${input.option.label} \xB7 Rev ${input.project.revision}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, "")}</title><style>
@page { size: A4 landscape; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.sheet { width: 297mm; height: 210mm; page-break-after: always; break-after: page; overflow: hidden; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
.sheet svg { display: block; width: 297mm; height: 210mm; }
</style></head><body>${sheets.map((x) => `<div class="sheet">${x.svg}</div>`).join("")}</body></html>`;
}

// src/net-metering-pack.ts
var MERALCO_NM_CHECKED = "2026-12-06";
var MERALCO_PAGE = "https://www.meralco.com.ph/residential/energy-solutions/solar-and-renewables/re-net-metering-application";
var MERALCO_NM_FORMS = [
  {
    code: "application_form",
    name: "Net Metering Application Form for Solar PV Systems",
    version: "June 2026",
    url: "https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/3b/meralco-doc-3b89fc1f6f585fa6.pdf"
  },
  {
    code: "req_checklist",
    name: "Documentary Requirements Checklist",
    version: "June 2026",
    url: "https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/d1/meralco-doc-d16de1e97a4937d1.pdf"
  },
  {
    code: "annex",
    name: "Application Annex (several panel, inverter or battery models)",
    version: "June 2026",
    url: "https://www.meralco.com.ph/uploads/documents/legacy-documents/v3/net-metering/36/meralco-doc-36720039cf9ed31d.pdf"
  }
];
var MERALCO_NM_SOURCE = MERALCO_PAGE;
var MERALCO_HOSTING_1PH = [
  { kva: 10, kw: 7 },
  { kva: 15, kw: 7 },
  { kva: 25, kw: 10 },
  { kva: 50, kw: 19 },
  { kva: 100, kw: 38 }
];
var NET_METERING_CAP_KW = 100;
var EXPORT_CREDIT_NOTE = "Exports are credited at Meralco\u2019s monthly blended generation cost (about \u20B110.63/kWh, Nov 2026 generation charge), not the retail rate. Credits roll over month to month (ERC Res. 15 s. 2025).";
var APPLICANT_LABEL = {
  owner: "Residential \u2013 Individual (Owner)",
  lessee: "Residential \u2013 Individual (Lessee)",
  non_residential: "Non-residential"
};
var INSTALLATION_LABEL = { rooftop: "Rooftop", ground: "Ground-mounted", floating: "Floating" };
function defaultNetMeteringForm(seed = {}) {
  return {
    applicantType: "owner",
    can: "",
    serviceId: "",
    customerName: "",
    serviceAddress: "",
    contact: "",
    email: "",
    installationType: "rooftop",
    installStart: "",
    installEnd: "",
    recMeter: true,
    useRepresentative: true,
    repName: "",
    repPosition: "",
    repContact: "",
    repEmail: "",
    repIdType: "",
    repIdNo: "",
    authKind: "letter",
    nmaSignatory: "customer",
    transformerKva: null,
    ...seed
  };
}
var r2 = (x) => Math.round(x * 100) / 100;
var noBrand = (brand, model) => model.toLowerCase().startsWith(`${brand.toLowerCase()} `) ? model.slice(brand.length + 1) : model;
function netMeteringSystem(option, supplyPhase) {
  const p2 = option.panel;
  const inv = option.inverter;
  const count2 = option.production.panels;
  const kWp = r2(count2 * p2.watts / 1e3);
  const three = inv.phase === "three" || supplyPhase === "three";
  const b2 = option.battery;
  return {
    panel: { brand: p2.brand, model: noBrand(p2.brand, panelCode(p2) || p2.model), wp: p2.watts, count: count2, kWp },
    inverter: {
      brand: inv.brand,
      model: noBrand(inv.brand, inv.model),
      acKwPerUnit: inv.acKw,
      units: 1,
      ratedVoltageV: three ? "400 (230 line to neutral)" : "230",
      frequencyHz: 60,
      phase: three ? "Three phase" : "Single phase",
      totalAcKw: inv.acKw
    },
    battery: option.batteryCount > 0 ? {
      brand: b2.brand,
      model: noBrand(b2.brand, b2.model),
      // The engine counts whole units on the inverter's battery bus: LV packs in parallel; an HV
      // stack is one catalog unit. Check the real wiring against sheet E-4.
      unitsInSeries: 1,
      nominalVPerUnit: b2.nominalV,
      parallelStrings: option.batteryCount,
      ahPerUnit: b2.ah,
      kwhPerUnit: b2.kwh,
      transferSwitch: "Automatic",
      totalKwh: r2(option.batteryKwh)
    } : null,
    dcAcRatio: r2(kWp / inv.acKw),
    annualKwh: Math.round(option.production.dailyKwh * 365),
    annexNeeded: false
  };
}
function netMeteringWarnings(sys, form, ctx) {
  const w = [];
  if (ctx.exportMode !== "net-metering")
    w.push({ level: "warn", text: "The design is set to zero export. Set Export to net metering in Project & assumptions so savings, permits and this pack agree." });
  if (ctx.blockingChecks > 0) w.push({ level: "fail", text: `${ctx.blockingChecks} safety check(s) fail. Fix them before filing: the drawings say NOT FOR PERMIT.` });
  if (sys.inverter.totalAcKw > NET_METERING_CAP_KW)
    w.push({ level: "fail", text: `Inverter output ${sys.inverter.totalAcKw} kW is over the ${NET_METERING_CAP_KW} kW net-metering limit.` });
  const tx = form.transformerKva;
  if (sys.inverter.phase === "Single phase") {
    const row = tx ? [...MERALCO_HOSTING_1PH].reverse().find((r) => r.kva <= tx) : null;
    if (row && sys.inverter.totalAcKw > row.kw)
      w.push({ level: "warn", text: `Meralco\u2019s indicative hosting capacity for a ${tx} kVA transformer is ${row.kw} kW, below this ${sys.inverter.totalAcKw} kW inverter. Meralco may approve less, or ask for a study.` });
    else if (!tx && sys.inverter.totalAcKw > MERALCO_HOSTING_1PH[0].kw)
      w.push({ level: "info", text: `Above ${MERALCO_HOSTING_1PH[0].kw} kW: on a 10\u201315 kVA transformer Meralco may approve less. Enter the transformer kVA (on the pole tag) to check.` });
  }
  const missing = [];
  if (!form.customerName.trim()) missing.push("customer name");
  if (!form.can.trim()) missing.push("Customer Account Number (CAN)");
  if (!form.serviceId.trim()) missing.push("Service ID Number");
  if (!form.serviceAddress.trim()) missing.push("service address");
  if (!form.contact.trim()) missing.push("contact number");
  if (!form.installStart || !form.installEnd) missing.push("installation dates");
  if (form.useRepresentative && !form.repName.trim()) missing.push("representative\u2019s name");
  if (form.useRepresentative && (!form.repIdType.trim() || !form.repIdNo.trim())) missing.push("representative\u2019s ID");
  if (missing.length) w.push({ level: "warn", text: `Still blank on the pack: ${missing.join(", ")}.` });
  if (form.can.trim() && !/^\d{10}$/.test(form.can.replace(/\D/g, "")))
    w.push({ level: "info", text: "Meralco CANs are 10 digits. Check it against the bill." });
  return w;
}
var esc2 = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
var blank = (s, w = 60) => s.trim() ? esc2(s) : `<span class="blank" style="min-width:${w}mm"></span>`;
var box = (on) => on ? "\u2612" : "\u2610";
var dmy = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
var longDate = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? (/* @__PURE__ */ new Date(`${iso}T00:00:00Z`)).toLocaleDateString("en-PH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : iso;
var n = (x, d = 2) => x.toLocaleString("en-PH", { maximumFractionDigits: d });
var PACK_SHEETS = ["NM-1 Cover and checklist", "NM-2 Application form data", "NM-3 Technical summary", "NM-4 Authorization letter"];
function netMeteringPackHtml(i) {
  const { form: f2, installer } = i;
  const sys = netMeteringSystem(i.option, i.supplyPhase);
  const warnings = netMeteringWarnings(sys, f2, { blockingChecks: i.blockingChecks, exportMode: i.exportMode });
  const total = PACK_SHEETS.length;
  const client = f2.customerName.trim() || "Customer";
  const page = (k, title, body) => `<section class="page">
<header><div>${installer.logoUrl ? `<img src="${esc2(installer.logoUrl)}" alt="" class="logo">` : ""}<strong>${esc2(installer.name || "Installer")}</strong></div>
<div class="right">Net-metering pack \xB7 ${esc2(client)}<br>${esc2(PACK_SHEETS[k].split(" ")[0])} \xB7 ${esc2(i.today)}</div></header>
<h1>${esc2(title)}</h1>
${body}
<footer><span>${esc2(PEE_DISCLAIMER)}</span><span>Page ${k + 1} of ${total}</span></footer>
</section>`;
  const steps = [
    ["Net Metering Application Form for Solar PV Systems (June 2026), signed by the customer", "Copy NM-2 onto Meralco\u2019s form.", null],
    ["Documentary Requirements Checklist (June 2026)", "This page follows it.", null],
    [`Application Annex`, sys.annexNeeded ? "Needed: more than one model." : "Not needed: one panel, one inverter and one battery model.", sys.annexNeeded ? null : true],
    [
      `${f2.authKind === "spa" ? "Special Power of Attorney" : "Authorization Letter"} and one valid ID of the representative`,
      f2.useRepresentative ? "NM-4. Must name the representative and who signs the Net Metering Agreement." : "Not needed: the customer files in person.",
      f2.useRepresentative ? null : true
    ],
    ["CFEI from the LGU", "Or, if deemed approved but not issued: the Acknowledgment Receipt and Official Receipt (JMC No. 001 s. 2026, Sec. 6.4.3).", null],
    ["Amended Net Metering Agreement and Fixed-Asset Boundary Document", "Meralco provides them. Notarization not mandatory; e-signatures allowed (ERC advisory 22 Sep 2025).", null],
    ["ERC Certificate of Compliance fee, \u20B11,500", "Paid through ERC\u2013LBP Link.BizPortal on the ERC Statement of Account.", null],
    [
      f2.recMeter ? "REC meter: customer accepts" : "REC meter declined: notarized affidavit and waiver",
      f2.recMeter ? "Meralco installs the REC meter." : "Meralco provides the affidavit form; it must be notarized.",
      null
    ],
    ["Difference in meter cost, if the old meter is replaced", "At most \u20B13,000 for residential customers.", null],
    ["Keep on file (not filed with Meralco): as-built single-line diagram signed and sealed by the PEE, and the engineer\u2019s Certificate of Compliance", `Sheet E-5 of drawing set Rev ${i.drawings.revision} (${i.drawings.date}). The LGU\u2019s CFEI inspection uses them.`, null]
  ];
  const nm1 = page(
    0,
    "Meralco net-metering application pack",
    `<table class="kv kv4">
<tr><th>Customer</th><td>${esc2(client)}</td><th>CAN</th><td>${blank(f2.can, 40)}</td></tr>
<tr><th>Service address</th><td colspan="3">${blank(f2.serviceAddress, 120)}</td></tr>
<tr><th>System</th><td colspan="3">${n(sys.panel.kWp)} kWp solar PV, ${n(sys.inverter.totalAcKw)} kW ${esc2(sys.inverter.phase.toLowerCase())} inverter${sys.battery ? `, ${n(sys.battery.totalKwh)} kWh battery` : ""} (${esc2(i.option.label)} option)</td></tr>
<tr><th>Installer</th><td colspan="3">${esc2(installer.name)}${installer.address ? `, ${esc2(installer.address)}` : ""}${installer.contact ? ` \xB7 ${esc2(installer.contact)}` : ""}</td></tr>
</table>
<h2>In this pack</h2>
<ol class="tight">${PACK_SHEETS.map((s) => `<li>${esc2(s)}</li>`).join("")}<li>File with it: permit drawing set E-1 to E-7, Rev ${esc2(i.drawings.revision)} (signed and sealed)</li></ol>
${warnings.length ? `<h2>Check before filing</h2><ul class="warn">${warnings.map((w) => `<li class="${w.level}">${esc2(w.text)}</li>`).join("")}</ul>` : ""}
<h2>Meralco documentary requirements (June 2026 checklist)</h2>
<table class="grid"><tr><th style="width:8mm"></th><th>Document</th><th>Notes</th></tr>
${steps.map(([d, note, done]) => `<tr><td class="c">${box(!!done)}</td><td>${esc2(d)}</td><td>${esc2(note)}</td></tr>`).join("")}
</table>
<p class="small">${esc2(EXPORT_CREDIT_NOTE)} Net metering is open to systems up to ${NET_METERING_CAP_KW} kW; Meralco\u2019s transformer limit is usually lower.</p>
<p class="small muted">Requirements read on ${MERALCO_NM_CHECKED} from ${esc2(MERALCO_PAGE)} and its June 2026 forms. Rules change: check Meralco\u2019s page before each filing. Stages: application, evaluation (Distribution Impact Study), inspection, completion (agreement), energization and commissioning; Meralco then files with the ERC.</p>`
  );
  const row = (label2, value) => `<tr><th>${esc2(label2)}</th><td>${value}</td></tr>`;
  const nm2 = page(
    1,
    "Application form data (copy onto Meralco\u2019s June 2026 form)",
    `<p class="small muted">Meralco\u2019s own Net Metering Application Form for Solar PV Systems must be used. These are the entries for each box, from the client file and the saved design.</p>
<h2>Type of applicant</h2>
<p>${["owner", "lessee", "non_residential"].map((t) => `${box(f2.applicantType === t)} ${esc2(APPLICANT_LABEL[t])}`).join(" &nbsp; ")}</p>
<h2>I. Customer information</h2>
<table class="kv">
${row("Full customer name", blank(f2.customerName))}
${row("Customer Account Number (CAN)", blank(f2.can, 40))}
${row("Service ID Number", blank(f2.serviceId, 40))}
${row("Service address (location of the PV system)", blank(f2.serviceAddress, 100))}
${row("Contact number", blank(f2.contact, 40))}
${row("Email address", blank(f2.email, 60))}
${f2.useRepresentative ? `${row("Authorized representative", blank(f2.repName))}${row("Representative contact number", blank(f2.repContact, 40))}${row("Representative email", blank(f2.repEmail, 60))}` : row("Authorized representative", "None: the customer files in person")}
</table>
<h2>II. Installation details</h2>
<table class="kv">
${row("Installation start date (dd/mm/yyyy)", blank(dmy(f2.installStart), 30))}
${row("Installation completion date (dd/mm/yyyy)", blank(dmy(f2.installEnd), 30))}
${row("Name of solar company / installer", esc2(installer.name))}
${row("Type of installation", ["rooftop", "ground", "floating"].map((t) => `${box(f2.installationType === t)} ${INSTALLATION_LABEL[t]}`).join(" &nbsp; "))}
${row("REC meter", `${box(f2.recMeter)} Yes &nbsp; ${box(!f2.recMeter)} No (affidavit and waiver)`)}
</table>
<h2>III.A Solar PV panels</h2>
<table class="kv">
${row("Manufacturer / brand", esc2(sys.panel.brand))}
${row("Model", esc2(sys.panel.model))}
${row("Rated capacity per panel (Wp)", n(sys.panel.wp, 0))}
${row("Number of panels", n(sys.panel.count, 0))}
${row("Total installed capacity (kWp)", n(sys.panel.kWp))}
</table>
<h2>III.B Inverter</h2>
<table class="kv">
${row("Manufacturer / brand", esc2(sys.inverter.brand))}
${row("Model", esc2(sys.inverter.model))}
${row("Max AC power per unit (kW)", n(sys.inverter.acKwPerUnit))}
${row("Number of units", String(sys.inverter.units))}
${row("Rated AC voltage (V)", esc2(sys.inverter.ratedVoltageV))}
${row("Rated frequency (Hz)", String(sys.inverter.frequencyHz))}
${row("Single or three phase", esc2(sys.inverter.phase))}
${row("Total inverter AC max output (kW)", n(sys.inverter.totalAcKw))}
</table>
<h2>III.C Battery (optional)</h2>
${sys.battery ? `<table class="kv">
${row("Manufacturer / brand", esc2(sys.battery.brand))}
${row("Model", esc2(sys.battery.model))}
${row("Units in series", String(sys.battery.unitsInSeries))}
${row("Nominal voltage per unit (V)", n(sys.battery.nominalVPerUnit, 1))}
${row("Parallel strings", String(sys.battery.parallelStrings))}
${row("Ah per unit / kWh per unit", `${n(sys.battery.ahPerUnit, 0)} Ah / ${n(sys.battery.kwhPerUnit)} kWh`)}
${row("Transfer switch", `${box(true)} Automatic &nbsp; ${box(false)} Manual`)}
${row("Total battery capacity (kWh)", n(sys.battery.totalKwh))}
</table>` : "<p>No battery in this design: leave III.C blank.</p>"}
<h2>IV. Declaration</h2>
<p class="small">Signed by the customer${f2.useRepresentative ? " (or the authorized representative, per NM-4)" : ""}: name, signature and date on Meralco\u2019s form.</p>`
  );
  const strings = namedStrings({ option: i.option, panel: i.option.panel, surfaces: i.surfaces });
  const nm3 = page(
    2,
    "Technical summary for Meralco evaluation",
    `<table class="kv">
${row("PV array", `${n(sys.panel.count, 0)} \xD7 ${esc2(sys.panel.brand)} ${esc2(sys.panel.model)} ${n(sys.panel.wp, 0)} Wp = ${n(sys.panel.kWp)} kWp`)}
${row("Inverter", `${esc2(sys.inverter.brand)} ${esc2(sys.inverter.model)}, ${n(sys.inverter.totalAcKw)} kW AC, ${esc2(sys.inverter.phase.toLowerCase())}, ${esc2(sys.inverter.ratedVoltageV)} V, 60 Hz`)}
${row("DC/AC ratio", n(sys.dcAcRatio))}
${row("Battery", sys.battery ? `${sys.battery.parallelStrings} \xD7 ${esc2(sys.battery.brand)} ${esc2(sys.battery.model)} = ${n(sys.battery.totalKwh)} kWh, automatic transfer` : "None")}
${row("Estimated generation", `${n(sys.annualKwh, 0)} kWh per year (${n(i.option.production.dailyKwh, 1)} kWh/day; ${esc2(String(i.option.assumptions.peakSunHours))} sun hours, ${esc2(String(Math.round(i.option.assumptions.derating * 100)))} % derating)`)}
${row("Interconnection", `Inverter GRID port to the main panel, on the customer side of the Meralco meter. Single-line diagram: sheet E-5, Rev ${esc2(i.drawings.revision)}.`)}
${row("Distribution transformer", f2.transformerKva ? `${n(f2.transformerKva, 0)} kVA` : blank("", 30) + " kVA (pole tag)")}
</table>
<h2>PV strings</h2>
<table class="grid"><tr><th>String</th><th>Surface</th><th>Panels in series</th><th>MPPT / input</th><th>Voc at STC (V)</th><th>Voc cold (V)</th></tr>
${strings.map((s) => `<tr><td>${esc2(s.name)}</td><td>${esc2(s.surfaceName)}</td><td class="c">${s.series}</td><td class="c">${s.mppt} / ${s.input}</td><td class="c">${n(s.vocStcV, 1)}</td><td class="c">${n(s.vocColdV, 1)}</td></tr>`).join("")}
</table>
<h2>Grid protection to confirm at commissioning</h2>
<ul class="small">
<li>Anti-islanding: the inverter disconnects within 2 seconds of a grid outage and reconnects only after the grid has been back for 10 minutes (Meralco).</li>
<li>Inverter grid code / country setting and the export setting match net metering (export allowed, no zero-export limit).</li>
<li>${sys.battery ? "Back-up (EPS) loads stay isolated from the grid during an outage (automatic transfer inside the inverter)." : "No battery back-up."}</li>
<li>Commissioning test results (Voc, polarity, insulation, earth resistance) are on the app\u2019s commissioning report.</li>
</ul>
<h2>REC meter</h2>
<p class="small">${f2.recMeter ? "The customer accepts the Renewable Energy Certificate (REC) meter." : `The customer declines the REC meter. Meralco\u2019s notarized affidavit and waiver estimates the yearly kWh from the installed capacity and a capacity factor (rooftop 18.05 %). The app\u2019s own estimate is ${n(sys.annualKwh, 0)} kWh per year.`}</p>`
  );
  const doc = f2.authKind === "spa" ? "Special Power of Attorney" : "Authorization Letter";
  const nm4 = page(
    3,
    doc,
    f2.useRepresentative ? `<p class="right">${esc2(longDate(i.today))}</p>
<p>MANILA ELECTRIC COMPANY (Meralco)<br>Net Metering / Distributed Energy Resources<br>Business Center serving: ${blank("", 60)}</p>
<p>Re: Net-metering application, CAN ${blank(f2.can, 40)}, Service ID ${blank(f2.serviceId, 30)}</p>
<p>I, <strong>${blank(f2.customerName)}</strong>, the ${f2.applicantType === "lessee" ? "lessee" : "registered customer"} of the account above at ${blank(f2.serviceAddress, 100)}, authorize <strong>${blank(f2.repName)}</strong>${f2.repPosition.trim() ? `, ${esc2(f2.repPosition)}` : ""} of <strong>${esc2(installer.name)}</strong>, to file and follow up my net-metering application for a ${n(sys.panel.kWp)} kWp solar PV system, to submit and receive documents, and to sign the forms that Meralco requires for this application on my behalf.</p>
<p>The <strong>Net Metering Agreement</strong> will be signed by: ${box(f2.nmaSignatory === "customer")} me, the customer &nbsp; ${box(f2.nmaSignatory === "representative")} the representative named above.</p>
<p>The representative will present one valid ID: ${blank(f2.repIdType, 40)} No. ${blank(f2.repIdNo, 40)}.</p>
<table class="sign"><tr>
<td><div class="line"></div>${blank(f2.customerName)}<br><span class="small">Customer (signature over printed name)</span><br><span class="small">Valid ID: ____________________</span></td>
<td><div class="line"></div>${blank(f2.repName)}<br><span class="small">Authorized representative (specimen signature)</span><br><span class="small">${f2.repContact.trim() ? esc2(f2.repContact) : ""}${f2.repEmail.trim() ? ` \xB7 ${esc2(f2.repEmail)}` : ""}</span></td>
</tr></table>
${f2.authKind === "spa" ? '<p class="small muted">A Special Power of Attorney must be notarized. Attach copies of both IDs.</p>' : '<p class="small muted">Attach a copy of the customer\u2019s ID and the representative\u2019s ID.</p>'}` : "<p>Not needed: the customer files the application in person.</p>"
  );
  return `<!doctype html><html><head><meta charset="utf-8"><title>Net-metering pack \xB7 ${esc2(client)}</title>
<style>
@page { size: A4 portrait; margin: 12mm 14mm; }
* { box-sizing: border-box; }
body { font: 9pt/1.25 system-ui, -apple-system, 'Segoe UI', Arial, sans-serif; color: #111; background: #fff; margin: 0; }
.page { display: flex; flex-direction: column; min-height: 268mm; break-after: page; }
.page:last-child { break-after: auto; }
header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #111; padding-bottom: 4px; margin-bottom: 6px; }
header .logo { height: 10mm; vertical-align: middle; margin-right: 6px; }
.right { text-align: right; }
h1 { font-size: 13pt; margin: 2px 0 4px; } h2 { font-size: 10pt; margin: 6px 0 2px; border-bottom: 1px solid #bbb; }
table { border-collapse: collapse; width: 100%; }
.kv th { text-align: left; font-weight: 600; width: 38%; vertical-align: top; padding: 1px 6px 1px 0; }
.kv td { padding: 1px 0; border-bottom: 1px dotted #bbb; }
.kv4 th { width: 16%; } .kv4 td { width: 34%; }
.grid th, .grid td { border: 1px solid #999; padding: 1px 4px; vertical-align: top; }
.grid th { background: #f2f2f2; text-align: left; }
.c { text-align: center; }
.blank { display: inline-block; border-bottom: 1px solid #111; height: 1.1em; vertical-align: bottom; }
.small { font-size: 8pt; } ul, ol { margin: 2px 0; } .muted { color: #555; } .tight li { margin: 0; }
ul.warn { padding-left: 16px; } ul.warn li.fail { color: #a00; font-weight: 600; } ul.warn li.warn { color: #8a5a00; }
.sign td { width: 50%; padding: 18mm 8mm 0 0; vertical-align: top; } .sign .line { border-top: 1px solid #111; margin-bottom: 2px; }
footer { margin-top: auto; display: flex; justify-content: space-between; border-top: 1px solid #999; padding-top: 3px; font-size: 8pt; color: #333; }
</style></head><body>
${nm1}
${nm2}
${nm3}
${nm4}
</body></html>`;
}

// src/near-zero.ts
var MERALCO_FIXED_CHARGES_PHP = 25.76;
var MERALCO_FIXED_CHARGES_DATE = "2026-11";
var CANCELLED_PHP = 1;
function fixedChargesOf(a) {
  return Math.max(0, a.fixedChargesPhpPerMonth ?? MERALCO_FIXED_CHARGES_PHP);
}
function nearZeroBill(p2) {
  const a = p2.assumptions;
  const net = a.exportMode === "net-metering";
  const fixed = fixedChargesOf(a);
  const usage = p2.dayLoadKwh + p2.nightLoadKwh;
  const month = (factor) => {
    const s = savings({
      productionKwhPerDay: p2.productionKwhPerDay * factor,
      dayLoadKwh: p2.dayLoadKwh,
      nightLoadKwh: p2.nightLoadKwh,
      batteryKwh: p2.batteryKwh,
      installedCostPhp: 0,
      assumptions: { ...a, exportMode: "zero" }
    });
    const importsPhp = Math.max(0, usage - s.selfConsumedKwhPerDay) * a.ratePhpPerKwh * a.daysPerMonth;
    const creditPhp = net ? s.wastedKwhPerDay * Math.max(0, a.exportCreditPhpPerKwh) * a.daysPerMonth : 0;
    return { importsPhp, creditPhp };
  };
  const months = MONTH_SEASON.map((season) => month(SEASON_PSH_FACTOR[season]));
  let bank = 0;
  let energy = [];
  for (let pass = 0; pass < 2; pass++) {
    energy = months.map((m) => {
      const avail = bank + m.creditPhp;
      const used = Math.min(avail, m.importsPhp);
      bank = avail - used;
      return m.importsPhp - used;
    });
  }
  const capped = net && (p2.kWp ?? 0) > NET_METERING_CAP_KW;
  const cancelled = energy.every((x) => x <= CANCELLED_PHP);
  const bills = energy.map((x) => fixed + (x <= CANCELLED_PHP ? 0 : x));
  return {
    reached: cancelled && !capped,
    blockedBy: capped ? "net-metering-cap" : cancelled ? null : "roof",
    basis: net ? "year-with-banked-credits" : "rainy-season-day",
    fixedChargesPhp: fixed,
    fixedChargesDate: a.fixedChargesDate ?? MERALCO_FIXED_CHARGES_DATE,
    monthlyBillsPhp: bills,
    highestBillPhp: Math.max(...bills),
    averageBillPhp: bills.reduce((s, x) => s + x, 0) / bills.length,
    billBeforePhp: usage * a.ratePhpPerKwh * a.daysPerMonth + fixed
  };
}

// src/financing.ts
var FINANCING_AS_OF = "2026-12-01";
var DEFAULT_FINANCING_PLANS = [
  { id: "cash", name: "Cash", kind: "cash", rate: 0, rateBasis: "annual", termMonths: 0, downPaymentPct: 1, source: "Full payment", enabled: true },
  {
    // context.ph 28 Jul 2026: "fixed interest rates as low as 5.99 percent for the first year"; its example
    // (₱1M over 10 years ≈ ₱11,090/mo) matches 5.99 %/yr amortised. bpi.com.ph solar mortgage page (1 Dec 2026):
    // Top-Up Equity Loan from ₱400,000, 1 to 20 years; Multi-Purpose Loan from ₱200,000, 1 to 5 years.
    id: "bpi",
    name: "BPI solar loan",
    kind: "loan",
    rate: 0.0599,
    rateBasis: "annual",
    termMonths: 120,
    downPaymentPct: 0,
    source: "BPI solar mortgage: from 5.99%/yr fixed for year 1, then repriced; from \u20B1400,000, up to 20 years (bpi.com.ph and context.ph, checked 1 Dec 2026)",
    enabled: true
  },
  {
    // rcbc.com/solar-power-loans and /home-solar-panel-financing (1 Dec 2026): personal loan up to ₱5M, up to 60 months.
    // RCBC does not publish the rate. 1 %/month add-on is a placeholder, so this plan starts switched off.
    id: "rcbc",
    name: "RCBC solar loan",
    kind: "loan",
    rate: 0.01,
    rateBasis: "addOnMonthly",
    termMonths: 60,
    downPaymentPct: 0,
    source: "RCBC personal loan for solar: up to \u20B15M, up to 60 months (rcbc.com, checked 1 Dec 2026). Rate not published: 1%/mo add-on is a placeholder until RCBC confirms",
    enabled: false
  },
  {
    // rcbc.com/solar-power-loans (1 Dec 2026): "0% installment for up to 36 months" at partner solar merchants.
    // BPI FlexipayZero at solar merchants: up to 24 months. Only works if the installer is a partner merchant.
    id: "card0",
    name: "0% card installment",
    kind: "card",
    rate: 0,
    rateBasis: "addOnMonthly",
    termMonths: 36,
    downPaymentPct: 0,
    source: "Credit card 0% installment at partner solar merchants: RCBC up to 36 months, BPI up to 24 months (checked 1 Dec 2026); needs a merchant tie-up and enough card limit",
    enabled: true
  }
];
var r22 = (x) => Math.round(x * 100) / 100;
var clamp01 = (x) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));
function monthlyPayment(amount, plan) {
  const n2 = Math.round(plan.termMonths);
  if (amount <= 0 || n2 <= 0) return 0;
  const rate = Math.max(0, plan.rate);
  if (plan.rateBasis === "addOnMonthly") return amount * (1 / n2 + rate);
  const i = rate / 12;
  if (i === 0) return amount / n2;
  return amount * i / (1 - Math.pow(1 + i, -n2));
}
var planTermsText = (p2) => {
  if (p2.kind === "cash") return "Full price upfront";
  const pctTxt2 = `${Math.round(p2.rate * 1e4) / 100}%`;
  const rate = p2.rate === 0 ? "0% interest" : p2.rateBasis === "annual" ? `${pctTxt2}/yr` : `${pctTxt2}/mo add-on`;
  const dp = p2.downPaymentPct > 0 ? `, ${Math.round(p2.downPaymentPct * 100)}% down` : "";
  return `${rate}, ${Math.round(p2.termMonths)} mo${dp}`;
};
function financingRows(totalPhp, monthlySavingPhp, plans) {
  return plans.filter((p2) => p2.enabled !== false).map((p2) => {
    const cash = p2.kind === "cash" || p2.termMonths <= 0;
    const downPaymentPhp = cash ? totalPhp : totalPhp * clamp01(p2.downPaymentPct);
    const principal = totalPhp - downPaymentPhp;
    const financedPhp = principal * (1 + Math.max(0, p2.feePct ?? 0));
    const termMonths = cash ? 0 : Math.round(p2.termMonths);
    const pay = cash ? 0 : monthlyPayment(financedPhp, p2);
    const totalPaid = downPaymentPhp + pay * termMonths;
    return {
      planId: p2.id,
      name: p2.name,
      kind: p2.kind,
      termMonths,
      downPaymentPhp: r22(downPaymentPhp),
      financedPhp: r22(financedPhp),
      monthlyPaymentPhp: r22(pay),
      totalPaidPhp: r22(totalPaid),
      costOfCreditPhp: r22(Math.max(0, totalPaid - totalPhp)),
      monthlySavingPhp: r22(monthlySavingPhp),
      netMonthlyPhp: r22(pay - monthlySavingPhp),
      terms: planTermsText(p2)
    };
  });
}
function parseFinancingPlans(x) {
  if (!Array.isArray(x)) return "financing must be a list";
  if (x.length > 8) return "financing: at most 8 plans";
  const out = [];
  for (const [k, raw] of x.entries()) {
    const o = raw && typeof raw === "object" ? raw : {};
    const name2 = typeof o.name === "string" ? o.name.trim().slice(0, 60) : "";
    const kind = o.kind === "cash" || o.kind === "loan" || o.kind === "card" ? o.kind : null;
    const rateBasis = o.rateBasis === "annual" || o.rateBasis === "addOnMonthly" ? o.rateBasis : null;
    const num4 = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
    const rate = num4(o.rate, 0, 1);
    const termMonths = num4(o.termMonths, 0, 360);
    const downPaymentPct = num4(o.downPaymentPct, 0, 1);
    const feePct = o.feePct == null ? 0 : num4(o.feePct, 0, 0.5);
    if (!name2 || !kind || !rateBasis || rate === null || termMonths === null || downPaymentPct === null || feePct === null)
      return `financing[${k}] needs name, kind (cash/loan/card), rateBasis (annual/addOnMonthly), rate 0\u20131, termMonths 0\u2013360, downPaymentPct 0\u20131`;
    if (kind !== "cash" && termMonths < 1) return `financing[${k}]: termMonths must be at least 1`;
    out.push({
      id: typeof o.id === "string" && o.id ? o.id.slice(0, 40) : `plan${k + 1}`,
      name: name2,
      kind,
      rate,
      rateBasis,
      termMonths: Math.round(termMonths),
      downPaymentPct,
      ...feePct ? { feePct } : {},
      ...typeof o.source === "string" && o.source.trim() ? { source: o.source.trim().slice(0, 200) } : {},
      enabled: o.enabled !== false
    });
  }
  return out;
}

// src/pricing.ts
var MOBILIZATION_TIERS = [
  { tier: "T1", label: "Metro Manila" },
  { tier: "T2", label: "Nearby provinces" },
  { tier: "T3", label: "Far Luzon" },
  { tier: "T4", label: "Visayas\u2013Mindanao" }
];
function taxOf(t) {
  if (t.taxMode === "non-vat") return { vatPct: 0, percentageTaxPct: t.percentageTaxPct ?? 0.03, mode: "non-vat" };
  if (t.taxMode === "vat") return { vatPct: t.vatPct, percentageTaxPct: 0, mode: "vat" };
  return { vatPct: t.vatPct, percentageTaxPct: 0, mode: "legacy" };
}
var DEFAULT_PRICING = {
  extraBosPct: 0.03,
  laborPerKwpPhp: 8e3,
  peePlansPhp: 35e3,
  lguPermitCfeiPhp: 15e3,
  meralcoNmPhp: 1e4,
  haulingPhp: 1e4,
  mobilizationPhp: { T1: 15e3, T2: 3e4, T3: 5e4, T4: 8e4 },
  firstYearMaintenancePhp: 8e3,
  firstYearMaintenanceFree: true,
  warrantyReservePct: 0.03,
  contingencyPct: 0.05,
  overheadPct: 0.1,
  marginPct: 0.2,
  vatPct: 0.12,
  taxMode: "vat",
  percentageTaxPct: 0.03,
  depositPhp: 3e4,
  preInstallPct: 0.5,
  energizedNmPct: 0.5,
  maintenanceAnnualPct: 0.015,
  mobilizationTier: "T1",
  structuresPhp: 0
};
var r23 = (x) => Math.round(x * 100) / 100;
var peso = (x) => "\u20B1" + Math.round(x).toLocaleString("en-PH");
var pctTxt = (x) => `${Math.round(x * 1e3) / 10}%`;
function turnkeyPricing(i) {
  const t = i.terms;
  const materials = Math.max(0, i.materialsPhp);
  const extraBos = materials * t.extraBosPct;
  const labor = t.laborPerKwpPhp * i.kWp;
  const mob = t.mobilizationPhp[t.mobilizationTier] ?? 0;
  const warranty = (materials + labor) * t.warrantyReservePct;
  const lines = [];
  const add = (key, label2, basis, amount) => lines.push({ key, label: label2, basis, amount });
  add("materials", "Materials", "Purchasing list at supplier cost", materials);
  add("extraBos", "Extra BOS not in the purchasing list", `${pctTxt(t.extraBosPct)} of materials`, extraBos);
  add("labor", "Installation labour", `${peso(t.laborPerKwpPhp)}/kWp \xD7 ${i.kWp.toFixed(2)} kWp`, labor);
  add("peePlans", "PEE plans, signing & sealing", "Lump sum", t.peePlansPhp);
  add("lguPermit", "LGU electrical permit + CFEI", "Lump sum", t.lguPermitCfeiPhp);
  const nm = t.netMetering !== false;
  if (nm) add("meralcoNm", `${i.utility ?? "Meralco"} net-metering processing`, "Lump sum", t.meralcoNmPhp);
  add("hauling", "Hauling, delivery, scaffolding", "Lump sum (local)", t.haulingPhp);
  add("mobilization", "Mobilization", `${t.mobilizationTier} ${MOBILIZATION_TIERS.find((m) => m.tier === t.mobilizationTier)?.label ?? ""}`.trim(), mob);
  add(
    "firstYearMaintenance",
    t.firstYearMaintenanceFree ? "First-year maintenance (free to client)" : "First-year maintenance",
    "Lump sum",
    t.firstYearMaintenancePhp
  );
  add("structures", "Structures (carport, raised frames)", "Lump sum", t.structuresPhp);
  add("warrantyReserve", "Warranty reserve", `${pctTxt(t.warrantyReservePct)} of materials + labour`, warranty);
  const contBase = lines.filter((l) => l.key !== "mobilization" && l.key !== "firstYearMaintenance").reduce((s, l) => s + l.amount, 0);
  const contingency = contBase * t.contingencyPct;
  add("contingency", "Contingency", `${pctTxt(t.contingencyPct)} of the lines above except mobilization and first-year maintenance`, contingency);
  const totalCost = lines.reduce((s, l) => s + l.amount, 0);
  const overhead = totalCost * t.overheadPct;
  const margin = Math.min(0.95, Math.max(0, t.marginPct));
  const tax = taxOf(t);
  const listPrice = (totalCost + overhead) / Math.max(0.05, 1 - margin - tax.percentageTaxPct);
  const discount = Math.min(Math.max(0, t.discountPhp ?? 0), listPrice);
  const priceBeforeVat = listPrice - discount;
  const ptax = priceBeforeVat * tax.percentageTaxPct;
  const profit = priceBeforeVat - totalCost - overhead - ptax;
  const vat = priceBeforeVat * tax.vatPct;
  const selling = r23(priceBeforeVat + vat);
  const factor = totalCost > 0 ? listPrice / totalCost : 1;
  const nmCost = t.peePlansPhp + t.lguPermitCfeiPhp + (nm ? t.meralcoNmPhp : 0);
  const vatR = r23(vat);
  const discR = r23(discount);
  const cat = (key, label2, cost) => ({ key, label: label2, amountPhp: r23(cost * factor) });
  const fixed = [
    cat("inverter", "Inverter", i.inverterPhp),
    cat("battery", "Battery", i.batteryPhp),
    nm ? cat("netMetering", "Net metering", nmCost) : cat("permits", "Permits & PEE plans", nmCost),
    cat("mobilization", "Mobilization", mob)
  ];
  const remainder = r23(selling - vatR + discR - fixed.reduce((s, c) => s + c.amountPhp, 0));
  const categories = [
    ...fixed,
    { key: "solarInstallation", label: "Solar, wiring, mounting, design & installation", amountPhp: remainder },
    { key: "discount", label: "Special discount", amountPhp: -discR },
    { key: "vat", label: tax.vatPct > 0 ? `VAT ${pctTxt(tax.vatPct)}` : "VAT (not VAT-registered)", amountPhp: vatR }
  ].filter((c) => c.amountPhp !== 0 || c.key === "solarInstallation" || c.key === "vat" && tax.mode === "legacy");
  const nmAmount = nm ? r23(nmCost * factor * (1 + tax.vatPct)) : 0;
  const nonNm = r23(selling - nmAmount);
  const p1 = r23(Math.min(t.depositPhp, selling));
  const p2 = r23(Math.max(0, nonNm * t.preInstallPct - p1));
  const p4 = nm ? r23(nmAmount * (1 - t.energizedNmPct)) : 0;
  const p3 = r23(selling - p1 - p2 - p4);
  const allMilestones = [
    { no: 1, key: "signing", label: "Deposit", due: "On signing the contract", basis: "Fixed amount", amountPhp: p1 },
    {
      no: 2,
      key: "pre_install",
      label: "Pre-installation",
      due: "1 day before installation",
      basis: nm ? `${pctTxt(t.preInstallPct)} of the system price (excluding net metering service), less the deposit` : `${pctTxt(t.preInstallPct)} of the system price, less the deposit`,
      amountPhp: p2
    },
    {
      no: 3,
      key: "energized",
      label: "System energized",
      due: "7 days after commissioning",
      basis: nm ? `Rest of the system price + ${pctTxt(t.energizedNmPct)} of the net metering service` : "Rest of the system price",
      amountPhp: p3
    },
    {
      no: 4,
      key: "net_metering",
      label: "Net metering approved",
      due: `7 days after the ${i.utility ?? "Meralco"} net-metering contract`,
      basis: "Rest of the net metering service",
      amountPhp: p4
    }
  ];
  const milestones = nm ? allMilestones : allMilestones.filter((m) => m.key !== "net_metering");
  const needed = r23(materials + extraBos + t.structuresPhp);
  const paidBefore = r23(p1 + p2);
  const short = r23(Math.max(0, needed - paidBefore));
  const annualFee = r23(selling * t.maintenanceAnnualPct);
  const g = t.guarantee?.enabled ? t.guarantee : null;
  const pricePerKwp = i.kWp > 0 ? selling / i.kWp : 0;
  const kwpRange = t.pricePerKwpMinPhp == null && t.pricePerKwpMaxPhp == null ? null : t.pricePerKwpMinPhp != null && pricePerKwp < t.pricePerKwpMinPhp ? "below" : t.pricePerKwpMaxPhp != null && pricePerKwp > t.pricePerKwpMaxPhp ? "above" : "inside";
  const warnings = [];
  const effMargin = priceBeforeVat > 0 ? profit / priceBeforeVat : 0;
  if (t.minMarginPct != null && effMargin < t.minMarginPct - 1e-9) warnings.push(`Margin ${pctTxt(effMargin)} is under your minimum of ${pctTxt(t.minMarginPct)}.`);
  if (kwpRange === "below") warnings.push(`Price per kWp ${peso(pricePerKwp)} is below your range (from ${peso(t.pricePerKwpMinPhp)}).`);
  if (kwpRange === "above") warnings.push(`Price per kWp ${peso(pricePerKwp)} is above your range (up to ${peso(t.pricePerKwpMaxPhp)}).`);
  if (short > 0) warnings.push(`Short by ${peso(short)} \u2014 raise deposit or payment 2 %.`);
  if (discount > 0 && profit < 0) warnings.push(`The ${peso(discount)} discount is more than your profit: this job loses ${peso(-profit)}.`);
  else if (discount > 0) warnings.push(`Discount ${peso(discount)} comes out of your profit (now ${peso(profit)}).`);
  return {
    costLines: lines.map((l) => ({ key: l.key, label: l.label, basis: l.basis, amountPhp: r23(l.amount) })),
    totalCostPhp: r23(totalCost),
    overheadPhp: r23(overhead),
    profitPhp: r23(profit),
    listPriceBeforeVatPhp: r23(listPrice),
    discountPhp: discR,
    percentageTaxPhp: r23(ptax),
    netMetering: nm,
    taxMode: tax.mode,
    priceBeforeVatPhp: r23(priceBeforeVat),
    vatPhp: vatR,
    sellingPricePhp: selling,
    factor,
    categories,
    netMeteringAmountPhp: nmAmount,
    milestones,
    cashFlow: {
      neededPhp: needed,
      paidBeforeInstallPhp: paidBefore,
      shortPhp: short,
      ok: short === 0,
      message: short > 0 ? `Short by ${peso(short)} \u2014 raise deposit or payment 2 %` : null
    },
    maintenance: {
      firstYearFree: t.firstYearMaintenanceFree,
      annualPct: t.maintenanceAnnualPct,
      annualFeePhp: annualFee,
      text: (t.firstYearMaintenanceFree ? "Year 1: FREE. " : "") + `From year ${t.firstYearMaintenanceFree ? 2 : 1}: ${peso(annualFee)} per year (${pctTxt(t.maintenanceAnnualPct)} of the system price), optional.`
    },
    guarantee: g ? {
      days: g.days,
      refundPctPerDay: g.refundPctPerDay,
      refundPerDayPhp: r23(selling * g.refundPctPerDay),
      text: `Installed within ${g.days} days, or we refund ${pctTxt(g.refundPctPerDay)} of the price (${peso(selling * g.refundPctPerDay)}) per day of delay.`
    } : null,
    profit: {
      grossProfitPhp: r23(priceBeforeVat - ptax - totalCost),
      grossProfitPct: priceBeforeVat > 0 ? (priceBeforeVat - ptax - totalCost) / priceBeforeVat : 0,
      netProfitPhp: r23(profit),
      netProfitPct: priceBeforeVat > 0 ? profit / priceBeforeVat : 0,
      pricePerKwpPhp: r23(pricePerKwp),
      pricePerBatteryKwhPhp: i.batteryKwh > 0 ? r23(selling / i.batteryKwh) : null,
      kwpRange,
      warnings
    }
  };
}
function includedLines(t, workmanship) {
  return [
    { label: "Design & engineering", value: "Included" },
    { label: "Transfer switch / bypass", value: "Included" },
    { label: "Workmanship warranty", value: workmanship?.trim() ? `Included (${workmanship.trim()})` : "Included" },
    { label: "Monitoring setup", value: "Included" },
    ...t.firstYearMaintenanceFree ? [{ label: "First-year maintenance", value: "FREE" }] : []
  ];
}
var clientPricing = (p2, t, workmanship) => ({
  sellingPricePhp: p2.sellingPricePhp,
  vatPhp: p2.vatPhp,
  categories: p2.categories,
  included: includedLines(t, workmanship),
  milestones: p2.milestones,
  maintenance: p2.maintenance,
  guarantee: p2.guarantee,
  netMetering: p2.netMetering,
  taxNote: p2.taxMode === "non-vat" ? "No VAT: we are not VAT-registered (non-VAT), so no VAT is added to this price." : p2.taxMode === "vat" && p2.vatPhp > 0 ? `Price includes ${pctTxt(t.vatPct)} VAT (${peso(p2.vatPhp)}).` : null
});
var num = (x, min, max) => typeof x === "number" && Number.isFinite(x) && x >= min && x <= max ? x : void 0;
function parsePricingTerms(x, base5 = DEFAULT_PRICING) {
  if (x == null) return base5;
  if (typeof x !== "object" || Array.isArray(x)) return "pricing must be an object";
  const o = x;
  const out = { ...base5, mobilizationPhp: { ...base5.mobilizationPhp } };
  const fracs = [
    "extraBosPct",
    "warrantyReservePct",
    "contingencyPct",
    "overheadPct",
    "vatPct",
    "percentageTaxPct",
    "preInstallPct",
    "energizedNmPct",
    "maintenanceAnnualPct"
  ];
  for (const k of fracs) {
    if (o[k] == null) continue;
    const v = num(o[k], 0, 1);
    if (v === void 0) return `pricing.${k} must be a fraction from 0 to 1`;
    out[k] = v;
  }
  if (o.marginPct != null) {
    const v = num(o.marginPct, 0, 0.9);
    if (v === void 0) return "pricing.marginPct must be a fraction from 0 to 0.9";
    out.marginPct = v;
  }
  const amounts = [
    "laborPerKwpPhp",
    "peePlansPhp",
    "lguPermitCfeiPhp",
    "meralcoNmPhp",
    "haulingPhp",
    "firstYearMaintenancePhp",
    "depositPhp",
    "structuresPhp",
    "discountPhp"
  ];
  for (const k of amounts) {
    if (o[k] == null) continue;
    const v = num(o[k], 0, 1e9);
    if (v === void 0) return `pricing.${k} must be zero or more`;
    out[k] = v;
  }
  if (o.mobilizationPhp != null) {
    if (typeof o.mobilizationPhp !== "object") return "pricing.mobilizationPhp must be { T1, T2, T3, T4 }";
    const m = o.mobilizationPhp;
    for (const tier of ["T1", "T2", "T3", "T4"]) {
      if (m[tier] == null) continue;
      const v = num(m[tier], 0, 1e9);
      if (v === void 0) return `pricing.mobilizationPhp.${tier} must be zero or more`;
      out.mobilizationPhp[tier] = v;
    }
  }
  if (o.mobilizationTier != null) {
    if (!["T1", "T2", "T3", "T4"].includes(String(o.mobilizationTier))) return "pricing.mobilizationTier must be T1, T2, T3 or T4";
    out.mobilizationTier = o.mobilizationTier;
  }
  if (o.firstYearMaintenanceFree != null) out.firstYearMaintenanceFree = o.firstYearMaintenanceFree === true;
  if (o.netMetering != null) out.netMetering = o.netMetering !== false;
  if (o.taxMode != null) {
    if (o.taxMode !== "vat" && o.taxMode !== "non-vat") return "pricing.taxMode must be 'vat' or 'non-vat'";
    out.taxMode = o.taxMode;
  } else if (o.vatPct === 0) delete out.taxMode;
  for (const k of ["minMarginPct"]) {
    if (o[k] === null) delete out[k];
    else if (o[k] != null) {
      const v = num(o[k], 0, 0.9);
      if (v === void 0) return `pricing.${k} must be a fraction from 0 to 0.9`;
      out[k] = v;
    }
  }
  for (const k of ["pricePerKwpMinPhp", "pricePerKwpMaxPhp"]) {
    if (o[k] === null) delete out[k];
    else if (o[k] != null) {
      const v = num(o[k], 0, 1e7);
      if (v === void 0) return `pricing.${k} must be zero or more`;
      out[k] = v;
    }
  }
  if (o.guarantee === null) delete out.guarantee;
  else if (o.guarantee != null) {
    const g = o.guarantee;
    const days = num(g.days, 1, 365);
    const refund = num(g.refundPctPerDay, 0, 0.1);
    if (typeof g !== "object" || days === void 0 || refund === void 0)
      return "pricing.guarantee needs days (1\u2013365) and refundPctPerDay (0 to 0.1)";
    out.guarantee = { enabled: g.enabled === true, days: Math.round(days), refundPctPerDay: refund };
  }
  return out;
}

// src/client-scope.ts
var val = (rows, re) => rows.find((r) => re.test(r.label))?.value ?? null;
function scopeOfWork(i) {
  const panels = val(i.system, /^solar panels$/i);
  const inverter = val(i.system, /^inverter$/i);
  const battery = val(i.system, /^battery$/i);
  const hasBattery = !!battery && !/^(none|no battery)/i.test(battery);
  const sections = new Set((i.equipment ?? []).map((s) => s.section.toLowerCase()));
  const labels = i.price.map((p2) => p2.label);
  const has2 = (re) => labels.some((l) => re.test(l));
  const out = [];
  out.push({
    title: "Solar panels",
    detail: `${panels ? panels + ", " : ""}supplied and installed on the roof with aluminium rails, clamps and roof hooks, sealed against leaks.`
  });
  if (inverter)
    out.push({
      title: "Inverter",
      detail: `${inverter}, supplied, wall-mounted and connected to the panels${hasBattery ? ", the battery" : ""} and your house panel board.`
    });
  if (hasBattery)
    out.push({
      title: "Battery",
      detail: `${battery}, supplied, installed and connected to the inverter with its DC cables, breaker and communication cable.`
    });
  out.push({
    title: "Wiring and protection",
    detail: [
      "PV cables and MC4 connectors",
      "DC and AC breakers, surge protection (SPD) and fuses as the design requires",
      "conduits, junction boxes and enclosures",
      sections.has("earthing") || !sections.size ? "grounding (earthing) rod and cables" : "",
      "tie-in to your main panel board with a transfer/bypass switch"
    ].filter(Boolean).join("; ") + "."
  });
  out.push({
    title: "Design and engineering",
    detail: "Site survey, system sizing, string and safety checks (voltage, current, inverter and battery match), single-line diagram and roof layout."
  });
  out.push({
    title: "Installation labour",
    detail: "Licensed electrician and installation crew: roof mounting, panel installation, DC and AC wiring, inverter and battery setup, panel board tie-in, earthing, clean-up and hauling of debris."
  });
  out.push({
    title: "Testing and commissioning",
    detail: "String voltage and polarity tests, insulation and earthing checks, start-up, settings for your use, online monitoring app setup, handover and orientation on how to use the system."
  });
  if (has2(/net metering/i) || has2(/permit/i) && i.netMetering === true)
    out.push({
      title: "Net metering service",
      detail: `Electrical plans signed and sealed by a licensed PEE, LGU electrical permit and CFEI, ${i.utility ?? "Meralco"} net-metering application, and follow-up until the bidirectional meter is installed.`
    });
  else if (has2(/permit/i))
    out.push({
      title: "Permits and PEE plans",
      detail: "Electrical plans signed and sealed by a licensed PEE, LGU electrical permit and certificate of final electrical inspection (CFEI)."
    });
  if (has2(/mobili[sz]ation/i))
    out.push({ title: "Mobilization", detail: "Delivery of all equipment and materials, tools and crew transport to your site." });
  for (const l of i.included ?? []) {
    if (/design|transfer switch|bypass|monitoring/i.test(l.label)) continue;
    out.push({ title: l.label, detail: l.value });
  }
  const disc = i.price.find((p2) => /discount/i.test(p2.label) && p2.amountPhp !== 0);
  if (disc) out.push({ title: "Special discount", detail: "Already deducted from the total price." });
  return out;
}
function totalTaxLine(price, taxNote) {
  const vat = price.find((p2) => /^VAT/i.test(p2.label));
  if (vat && vat.amountPhp > 0) {
    const m = /VAT\s*([\d.]+%)/i.exec(vat.label);
    return `Total price, VAT${m ? ` ${m[1]}` : ""} included.`;
  }
  if (taxNote && /non-vat|not vat-registered/i.test(taxNote)) return "Total price. No VAT: we are not VAT-registered.";
  return null;
}

// src/quote-doc.ts
var RECOMMENDED_LABOR = { perKwpPhp: 0, fixedPhp: 0, pctOfEquipment: 0.1 };
var RECOMMENDED_PERMITS = { fixedPhp: 0, pctOfEquipment: 0.04 };
var up100 = (x) => x > 0 ? Math.ceil(x / 100 - 1e-9) * 100 : 0;
var standardLaborPhp = (r, kWp, equipmentPhp = 0) => up100(r.perKwpPhp * kWp + r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);
var standardPermitsPhp = (r, equipmentPhp) => up100(r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);
var OLD_PRICE_DAYS = 60;
var dayNo = (d) => Math.floor(Date.parse(d.slice(0, 10) + "T00:00:00Z") / 864e5);
function priceDateLine(lines, issuedOn, oldDays = OLD_PRICE_DAYS) {
  const dated = lines.filter((l) => l.priceDate && /^\d{4}-\d{2}-\d{2}/.test(l.priceDate));
  if (!dated.length) return `Equipment prices as of ${issuedOn}.`;
  const dates = [...new Set(dated.map((l) => l.priceDate.slice(0, 10)))].sort();
  const oldest = dates[0];
  const newest = dates[dates.length - 1];
  const head = oldest === newest ? `Equipment prices as of ${oldest}.` : `Equipment prices as of ${oldest} (oldest) to ${newest}.`;
  const today = dayNo(issuedOn);
  const old = /* @__PURE__ */ new Map();
  for (const l of [...dated].sort((a, b2) => a.priceDate.localeCompare(b2.priceDate))) {
    if (Number.isFinite(today) && today - dayNo(l.priceDate) > oldDays) {
      const name2 = clientText(l.description);
      if (!old.has(name2)) old.set(name2, l.priceDate.slice(0, 10));
    }
  }
  if (!old.size) return head;
  const list = [...old].map(([n2, d]) => `${n2} (${d})`).join("; ");
  return `${head} Prices older than ${oldDays} days, to be confirmed with the supplier before ordering: ${list}.`;
}
var DEFAULT_TERMS = {
  markupPct: 0.2,
  laborPhp: 0,
  permitsPhp: 0,
  contingencyPct: 0.05,
  validityDays: 15,
  warranties: {}
};
function quoteBrownoutFrom(x) {
  if (typeof x !== "object" || x === null) return null;
  const r = x;
  const n2 = (v, inf = false) => typeof v === "number" && Number.isFinite(v) ? v : inf && v === null ? Infinity : NaN;
  const out = {
    hoursTypical: n2(r.hoursTypical, true),
    hoursAllOn: n2(r.hoursAllOn, true),
    runningKw: n2(r.runningKw),
    dailyKwh: n2(r.dailyKwh),
    inverterKw: n2(r.inverterKw),
    ...typeof r.efficiency === "number" ? { efficiency: r.efficiency } : {},
    loadNames: Array.isArray(r.loadNames) ? r.loadNames.map(String).slice(0, 60) : []
  };
  return [out.hoursTypical, out.hoursAllOn, out.runningKw, out.dailyKwh, out.inverterKw].some((v) => Number.isNaN(v)) ? null : out;
}
function quoteNearZeroFrom(x) {
  if (typeof x !== "object" || x === null) return null;
  const r = x;
  const num4 = (v) => typeof v === "number" && Number.isFinite(v) ? v : NaN;
  const out = {
    reached: r.reached === true,
    blockedBy: r.blockedBy === "roof" || r.blockedBy === "net-metering-cap" ? r.blockedBy : null,
    basis: r.basis === "year-with-banked-credits" ? "year-with-banked-credits" : "rainy-season-day",
    fixedChargesPhp: num4(r.fixedChargesPhp),
    fixedChargesDate: typeof r.fixedChargesDate === "string" ? r.fixedChargesDate.slice(0, 20) : "",
    highestBillPhp: num4(r.highestBillPhp)
  };
  return Number.isNaN(out.fixedChargesPhp) || Number.isNaN(out.highestBillPhp) ? null : out;
}
function nearZeroClientLine(n2, utility = "Meralco") {
  if (!n2.reached) return n2.blockedBy === "net-metering-cap" ? "Not possible here: it would need more than the 100 kW net-metering limit." : "Roof too small for near-zero.";
  return `Only ${utility} fixed charges remain: about ${peso2(n2.fixedChargesPhp)}/month (${utility} ${n2.fixedChargesDate}). Not a \u20B10 bill.`;
}
var SECTION_NAMES = {
  panels: "Solar panels",
  inverter: "Inverter",
  battery: "Battery",
  mounting: "Mounting",
  dc: "DC cables and connectors",
  protection: "Protection",
  ac: "AC side",
  earthing: "Earthing",
  other: "Other"
};
var peso2 = (x) => "\u20B1" + x.toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
var pct = (x) => `${Math.round(x * 100)}%`;
var r24 = (x) => Math.round(x * 100) / 100;
var to12h2 = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
var equipmentCostPhp = (o) => r24(o.lines.reduce((s, l) => s + (l.unitPricePhp ?? 0) * l.qty, 0));
var optionLaborPhp = (o, t) => t.laborRates ? standardLaborPhp(t.laborRates, o.kWp, o.equipmentPhp ?? 0) : t.laborPhp;
var optionPermitsPhp = (o, t) => t.permitRates ? standardPermitsPhp(t.permitRates, o.equipmentPhp ?? 0) : t.permitsPhp;
var sectionCostPhp = (o, section) => r24(o.lines.filter((l) => l.section === section).reduce((s, l) => s + (l.unitPricePhp ?? 0) * l.qty, 0));
function optionTotals(o, t) {
  const equipmentPhp = equipmentCostPhp(o);
  if (t.pricing) {
    const tk = turnkeyPricing({
      materialsPhp: equipmentPhp,
      inverterPhp: sectionCostPhp(o, "inverter"),
      batteryPhp: sectionCostPhp(o, "battery"),
      kWp: o.kWp,
      batteryKwh: o.batteryKwh,
      terms: t.pricing,
      utility: t.utility
    });
    const amt = (...keys) => r24(tk.costLines.filter((l) => keys.includes(l.key)).reduce((s, l) => s + l.amountPhp, 0));
    const contingencyPhp = amt("contingency");
    const base5 = quoteTotals({ equipmentPhp: 0, markupPct: 0, laborPhp: 0, permitsPhp: 0, contingencyPct: 0, validityDays: t.validityDays, issuedOn: t.issuedOn });
    return {
      equipmentPhp: amt("materials", "extraBos", "structures"),
      markupPhp: r24(tk.overheadPhp + tk.profitPhp),
      laborPhp: amt("labor", "hauling", "mobilization", "firstYearMaintenance", "warrantyReserve"),
      permitsPhp: amt("peePlans", "lguPermit", "meralcoNm"),
      subtotalPhp: r24(tk.totalCostPhp - contingencyPhp),
      contingencyPhp,
      totalPhp: tk.sellingPricePhp,
      validUntil: base5.validUntil,
      vatPhp: tk.vatPhp,
      turnkey: tk
    };
  }
  return quoteTotals({
    equipmentPhp,
    markupPct: t.markupPct,
    laborPhp: optionLaborPhp({ kWp: o.kWp, equipmentPhp }, t),
    permitsPhp: optionPermitsPhp({ equipmentPhp }, t),
    contingencyPct: t.contingencyPct,
    validityDays: t.validityDays,
    issuedOn: t.issuedOn
  });
}
var paybackYears = (totalPhp, monthlySavingPhp) => monthlySavingPhp > 0 ? Math.round(totalPhp / (monthlySavingPhp * 12) * 10) / 10 : null;
var unresolvedReds = (o) => o.checks.filter((c) => c.status === "fail" && !c.override);
function repeatedOptions(opts, key, keep) {
  const groups = /* @__PURE__ */ new Map();
  for (const o of opts) {
    const k = key(o);
    groups.set(k, [...groups.get(k) ?? [], o]);
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const kept = g.find((o) => o.label === keep) ?? g[0];
    for (const o of g) if (o !== kept) out.push({ label: o.label, sameAs: kept.label });
  }
  return out.sort((a, b2) => opts.findIndex((o) => o.label === a.label) - opts.findIndex((o) => o.label === b2.label));
}
function clientText(text) {
  return text.replace(/\s*\([^()]*(₱|PHP|Php)[^()]*\)/g, "").replace(/\s*(₱|PHP\s?|Php\s?)\s?[\d,]+(\.\d+)?(\s*\+\s*\d+%\s*VAT)?/g, "").replace(/,\s*(model|specs?|price)\s+(to confirm|unverified)(?=\))/gi, "").replace(/\s*\((specs unverified|[^()]*\bto confirm)\)/gi, "").replace(/\s+—\s*m$/, ", in metres").replace(/\s{2,}/g, " ").trim();
}
var systemLine = (o) => `${o.panels} \xD7 ${clientText(o.panelName)} = ${o.kWp.toFixed(2)} kWp`;
var batteryLine = (o) => o.batteryCount > 0 && o.batteryName ? `${o.batteryCount} \xD7 ${clientText(o.batteryName)} = ${o.batteryKwh.toFixed(1)} kWh` : "None";
var brownoutShort = (o) => o.batteryCount > 0 && o.brownout ? `; brownout backup ${atLeastHoursText(o.brownout.hoursAllOn).replace(/ hours?$/, " h")}` : "";
var brownoutLine = (b2) => `${atLeastHoursText(b2.hoursAllOn).replace(/^at/, "At").replace(/^under/, "Under")} with your chosen loads (${b2.runningKw.toFixed(1)} kW) all running, from a full battery` + (b2.runningKw > b2.inverterKw + 1e-9 ? `. Warning: that is more than the inverter's ${b2.inverterKw} kW backup output, so not everything can run together.` : ".");
var nightLine = (o) => o.batteryCount === 0 ? "No battery" : o.lastsNight ? "Whole night (6 pm to 6 am) on an average day" : `${pct(o.nightShareCovered)} of night use${o.runsOutAt ? `, lasts until about ${to12h2(o.runsOutAt)}` : ""}`;
var financingLine = (r) => {
  if (r.kind === "cash" || r.termMonths === 0) return { label: r.name, value: `${peso2(r.downPaymentPhp)} upfront; saves ${peso2(r.monthlySavingPhp)}/month from day one` };
  const down = r.downPaymentPhp > 0 ? `${peso2(r.downPaymentPhp)} down, then ` : "";
  const net = r.netMonthlyPhp <= 0 ? `the saving covers it with ${peso2(-r.netMonthlyPhp)}/month to spare` : `about ${peso2(r.netMonthlyPhp)}/month more than the saving`;
  return { label: `${r.name} (${r.terms})`, value: `${down}${peso2(r.monthlyPaymentPhp)}/month; saves ${peso2(r.monthlySavingPhp)}/month, so ${net}` };
};
function buildQuoteDocument(i) {
  const t = { ...i.terms, utility: i.terms.utility ?? utilityShort(i.assumptions) };
  const plans = t.financing ?? DEFAULT_FINANCING_PLANS;
  const options = i.options.filter((o) => o.label !== "Near-zero" || o.nearZero?.reached === true || o.label === i.selected);
  const sel = options.find((o) => o.label === i.selected);
  if (!sel) throw new Error(`Option ${i.selected} is not saved`);
  const totals = optionTotals(sel, t);
  const reds = unresolvedReds(sel);
  const finRows = financingRows(totals.totalPhp, sel.monthlySavingPhp, plans);
  const repeats = repeatedOptions(
    options,
    (o) => [systemLine(o), batteryLine(o), o.inverterName, Math.round(optionTotals(o, t).totalPhp)].join("|"),
    sel.label
  );
  const loanPlans = plans.filter((p2) => p2.enabled !== false && p2.kind !== "cash");
  const cp = totals.turnkey && t.pricing ? clientPricing(totals.turnkey, t.pricing, t.warranties.workmanship) : null;
  const sections = /* @__PURE__ */ new Map();
  for (const l of sel.lines) {
    if (l.qty <= 0) continue;
    const name2 = SECTION_NAMES[l.section] ?? l.section;
    if (!sections.has(name2)) sections.set(name2, []);
    sections.get(name2).push({ description: clientText(l.description), qty: l.qty });
  }
  const unpriced = sel.lines.filter((l) => l.qty > 0 && l.unitPricePhp == null).length;
  const w = t.warranties;
  const netMetering = i.assumptions.exportMode === "net-metering";
  const du = utilityShort(i.assumptions);
  const duPossessive = possessive(du);
  const manuf = "Per manufacturer's warranty";
  const nearZeroOf = (o) => o.nearZero ?? options.find((x) => x.nearZero?.reached && repeats.some((r) => r.label === x.label && r.sameAs === o.label))?.nearZero ?? null;
  const selNearZero = nearZeroOf(sel);
  const shownNearZero = options.map(nearZeroOf).find((n2) => n2?.reached);
  const doc = {
    quoteNo: i.quoteNo,
    issuedOn: t.issuedOn,
    validUntil: totals.validUntil ?? t.issuedOn,
    company: i.company,
    client: i.client,
    selected: sel.label,
    draft: reds.length > 0,
    draftReasons: reds.map((c) => c.message),
    sameAs: repeats,
    summary: options.filter((o) => !repeats.some((r) => r.label === o.label)).map((o) => {
      const ot = optionTotals(o, t);
      const nz = nearZeroOf(o);
      return {
        ...nz ? { billAfter: nearZeroClientLine(nz, du) } : {},
        label: o.label,
        system: systemLine(o),
        battery: batteryLine(o) + brownoutShort(o),
        offset: o.offset,
        monthlySavingPhp: o.monthlySavingPhp,
        totalPhp: ot.totalPhp,
        paybackYears: paybackYears(ot.totalPhp, o.monthlySavingPhp),
        blocked: unresolvedReds(o).length > 0,
        monthlyByPlan: financingRows(ot.totalPhp, o.monthlySavingPhp, plans).map((r) => ({ planId: r.planId, name: r.name, monthlyPaymentPhp: r.monthlyPaymentPhp }))
      };
    }),
    system: [
      { label: "Solar panels", value: systemLine(sel) },
      { label: "Inverter", value: clientText(sel.inverterName) },
      { label: "Battery", value: batteryLine(sel) },
      { label: "Expected production", value: `${sel.dailyKwh.toFixed(1)} kWh/day, about ${Math.round(sel.monthlyKwh).toLocaleString("en-PH")} kWh/month` },
      { label: "Share of your use", value: pct(sel.offset) },
      { label: "Night coverage", value: nightLine(sel) },
      ...sel.batteryCount > 0 && sel.brownout ? [{ label: "Brownout backup", value: brownoutLine(sel.brownout) }] : []
    ],
    equipment: [...sections].map(([section, items]) => ({ section, items })),
    price: cp ? cp.categories.map((c) => ({ label: c.label, amountPhp: c.amountPhp })) : [
      { label: "Equipment and materials", amountPhp: r24(totals.equipmentPhp + totals.markupPhp) },
      { label: "Installation labour", amountPhp: totals.laborPhp },
      { label: "Permits and processing", amountPhp: totals.permitsPhp },
      { label: "Contingency", amountPhp: totals.contingencyPhp }
    ].filter((p2) => p2.amountPhp > 0 || p2.label === "Equipment and materials"),
    totals,
    clientPricing: cp,
    savings: [
      { label: "Current bill", value: `${peso2(i.monthlyBillPhp)}/month (${Math.round(i.monthlyUseKwh).toLocaleString("en-PH")} kWh)` },
      { label: "Estimated saving", value: `${peso2(sel.monthlySavingPhp)}/month, ${peso2(sel.monthlySavingPhp * 12)}/year` },
      ...netMetering && (sel.exportCreditMonthlyPhp ?? 0) > 0 ? [
        {
          label: "Net-metering credit",
          value: `${peso2(sel.exportCreditMonthlyPhp)}/month of the saving, for about ${Math.round((sel.exportedKwhPerDay ?? 0) * 30).toLocaleString("en-PH")} kWh/month sent to ${du}`
        }
      ] : [],
      { label: "Share of the bill covered", value: pct(sel.billCoverage) },
      ...selNearZero ? [{ label: "Bill after solar", value: nearZeroClientLine(selNearZero, du) }] : [],
      {
        label: "Simple payback",
        value: paybackYears(totals.totalPhp, sel.monthlySavingPhp) != null ? `${paybackYears(totals.totalPhp, sel.monthlySavingPhp)} years on the total price` : "n/a"
      }
    ],
    financingRows: finRows,
    financing: finRows.map(financingLine),
    overrides: sel.checks.filter((c) => c.status === "fail" && c.override).map((c) => ({ message: c.message, by: c.override.by, reason: c.override.reason, at: c.override.at.slice(0, 10) })),
    warranties: [
      { label: "Solar panels", value: w.panels?.trim() || manuf },
      { label: "Inverter", value: w.inverter?.trim() || manuf },
      { label: "Battery", value: w.battery?.trim() || manuf },
      { label: "Workmanship", value: w.workmanship?.trim() || "To be confirmed by the installer" }
    ],
    assumptions: [
      `${du} rate \u20B1${i.assumptions.ratePhpPerKwh.toFixed(2)}/kWh (${i.assumptions.rateDate}); peak sun ${i.assumptions.peakSunHours} h/day; system derating ${pct(i.assumptions.derating)}.`,
      ...i.assumptions.usageSource === "appliances" && i.assumptions.loadList?.length ? [
        `No bill history: monthly use is estimated from the client's appliance list (watts \xD7 hours \xD7 use factor, plus ${pct(i.assumptions.loadAllowance ?? 0.1)} for unlisted loads). Real use can differ; the design should be checked against the first months of bills.`
      ] : [],
      `Night use (6 pm to 6 am) taken as ${pct(i.assumptions.nightShare)} of daily use${i.assumptions.usageSource === "appliances" && i.assumptions.loadList?.length ? " (from the appliance list)" : ""}. ` + (netMetering ? `Net metering: surplus solar is sent to ${du} and credited at \u20B1${(i.assumptions.exportCreditPhpPerKwh ?? 0).toFixed(2)}/kWh (blended generation cost, ${i.assumptions.exportCreditDate ?? "date not set"}), not the full rate; credits only reduce the bill. Needs ${duPossessive} net-metering approval and a bidirectional meter.` : "Zero export: savings count only energy used on site, no net metering."),
      ...sel.batteryCount > 0 && sel.brownout ? [
        `Brownout backup assumes every chosen load runs at once (${sel.brownout.loadNames.join(", ")}), so most brownouts last longer; it counts the battery only (daytime sun adds more): battery kWh \xD7 ${pct(i.assumptions.batteryDoD ?? 0.9)} usable \xD7 ${pct(sel.brownout.efficiency ?? 0.95)} battery-to-AC.`
      ] : [],
      ...shownNearZero ? [
        `Near-zero bill: sized so the energy charges are cancelled ${shownNearZero.basis === "year-with-banked-credits" ? "over the year, with net-metering credits banked from the sunny months for the rainy months" : "even on an average rainy-season day (sun 20% lower), with the battery covering the night"}. ${capFirst(duPossessive)} fixed charges (\u20B1${shownNearZero.fixedChargesPhp.toFixed(2)}/month as of ${shownNearZero.fixedChargesDate}) always remain while connected to ${du}; several cloudy days in a row or higher use add to the bill.`
      ] : [],
      ...loanPlans.length ? [
        `Monthly payments are estimates from published bank offers (${loanPlans.map((p2) => p2.source ?? p2.name).join("; ")}). The bank sets the final rate, term and fees on approval. Defaults as of ${FINANCING_AS_OF}.`
      ] : [],
      `${priceDateLine(sel.lines, i.terms.issuedOn)}${unpriced ? ` Includes ${unpriced} minor item(s) sourced locally.` : ""}`
    ],
    notes: t.notes?.trim() || null,
    disclaimers: [
      "Production and savings are estimates from the assumptions above; actual results depend on weather, shading and how the household uses power.",
      "Final design is subject to a site survey. " + PEE_DISCLAIMER,
      "Prices are valid until the date shown at the top of this quotation and may change after that."
    ],
    snapshot: { designId: sel.designId, terms: t, totals, lines: sel.lines }
  };
  return {
    ...doc,
    scope: scopeOfWork({ price: doc.price, system: doc.system, equipment: doc.equipment, netMetering, included: cp?.included, utility: du }),
    taxLine: totalTaxLine(doc.price, cp?.taxNote ?? null)
  };
}
function quoteOptionFromProject(po, ctx) {
  const o = po.option;
  return {
    label: o.label,
    designId: ctx.designId,
    panelName: panelLabel(ctx.panel),
    panelWatts: ctx.panel.watts,
    panels: o.production.panels,
    kWp: o.production.kWp,
    inverterName: o.inverter.model,
    batteryName: ctx.batteryName,
    batteryCount: o.batteryCount,
    batteryKwh: o.batteryKwh,
    dailyKwh: o.production.dailyKwh,
    monthlyKwh: o.production.monthlyKwh,
    offset: o.offset,
    nightShareCovered: o.night.nightShareCovered,
    runsOutAt: o.night.runsOutAt,
    lastsNight: o.night.lastsNight,
    monthlySavingPhp: po.savings.monthlySavingPhp,
    billCoverage: po.savings.billCoverage,
    exportedKwhPerDay: po.savings.exportedKwhPerDay ?? 0,
    exportCreditMonthlyPhp: po.savings.exportCreditMonthlyPhp ?? 0,
    brownout: o.brownout ?? null,
    ...o.nearZero ? { nearZero: quoteNearZeroFrom(o.nearZero) } : {},
    lines: po.bom.lines.map((l) => ({
      description: l.description,
      section: l.section,
      qty: l.qty,
      unitPricePhp: l.unitPricePhp,
      supplier: l.supplier ?? null,
      priceDate: l.priceDate ?? null
    })),
    checks: o.checks.map((c) => ({ code: c.code, status: c.status, message: c.message, override: ctx.overrides?.[`${o.label}:${c.code}`] }))
  };
}

// src/sizing.ts
var OPTION_LABELS = ["Good", "Better", "Best", "Near-zero"];
function runnerUps(ranked, chosen, brand, n2 = 2) {
  const rest = ranked.filter((x) => x !== chosen);
  const out = [];
  const seen = new Set(chosen ? [brand(chosen).toLowerCase()] : []);
  for (const x of rest) {
    if (out.length >= n2) break;
    if (!seen.has(brand(x).toLowerCase())) {
      out.push(x);
      seen.add(brand(x).toLowerCase());
    }
  }
  for (const x of rest) if (out.length < n2 && !out.includes(x)) out.push(x);
  return out;
}
function fillSurfaces(targetDailyKwh, surfaces, panel, inv, a) {
  const alloc = new StringAllocator(panel, inv, a);
  const perPanel = panel.watts / 1e3 * specificYield(a);
  const ordered = [...surfaces].sort((x, y) => y.orientationFactor - x.orientationFactor || y.maxPanels - x.maxPanels);
  const arrays = [];
  const skipped = [];
  let remaining = targetDailyKwh;
  for (const s of ordered) {
    if (remaining <= 1e-9) break;
    const options = [];
    for (let n3 = 1; n3 <= s.maxPanels; n3++) if (alloc.fit(s, n3)) options.push(n3);
    if (options.length === 0) {
      if (s.maxPanels > 0) {
        const reasons = [];
        if (s.maxPanels < alloc.nMin) reasons.push("too-short");
        if (!alloc.hasRoomFor(s)) reasons.push("inputs-full");
        skipped.push({
          surfaceId: s.id,
          reasons,
          inverterModel: inv.model,
          minSeries: alloc.nMin,
          hotVmpV: Math.round(stringVmpHot(s.maxPanels, panel, a)),
          mpptMinV: inv.mpptRangeV[0]
        });
      }
      continue;
    }
    const need2 = Math.ceil(remaining / (perPanel * s.orientationFactor) - 1e-9);
    const n2 = options.find((x) => x >= need2) ?? options[options.length - 1];
    alloc.place(s, n2);
    arrays.push({ surfaceId: s.id, panels: n2 });
    remaining -= n2 * perPanel * s.orientationFactor;
  }
  return { arrays, strings: alloc.strings, limitedBySite: remaining > 1e-9, skipped };
}
function inverterBatteryFit(i, b2) {
  return i.compatibleBatteryIds.includes(b2.id) ? 0 : (b2.inverterBrandsListed ?? []).some((x) => x.toLowerCase() === i.brand.toLowerCase()) ? 1 : 2;
}
function candidates(input) {
  const ranked = rankedInverters(input);
  const best = Math.min(...ranked.map((i) => inverterBatteryFit(i, input.battery)));
  return ranked.filter((i) => inverterBatteryFit(i, input.battery) === best);
}
function rankedInverters(input) {
  const b2 = input.battery;
  const fit = (i) => inverterBatteryFit(i, b2);
  const price = (i) => input.inverterPrices?.[i.id] ?? Infinity;
  const all = input.inverters.filter((i) => i.phase === input.supplyPhase && i.batteryClass != null).filter((i) => i.batteryClass === (b2.nominalV <= 60 ? "LV" : "HV") && batteryVoltageFits(i, b2));
  const unpriced = (i) => input.inverterPrices && input.inverterPrices[i.id] == null ? 1 : 0;
  const quality = (i) => {
    const t = INVERTER_CURRENTS[i.id];
    return [i.acPassThroughA ?? t?.acPassThroughA, i.maxBatteryCurrentA ?? t?.maxBatteryCurrentA, i.mpptCount];
  };
  const better = (x, y) => {
    const a = quality(x);
    const b3 = quality(y);
    for (let k = 0; k < a.length; k++) if (a[k] != null && b3[k] != null && a[k] !== b3[k]) return b3[k] - a[k];
    return 0;
  };
  return [...all].sort(
    (x, y) => fit(x) - fit(y) || unpriced(x) - unpriced(y) || x.acKw - y.acKw || (x.specsUnverified ? 1 : 0) - (y.specsUnverified ? 1 : 0) || better(x, y) || price(x) - price(y)
  );
}
function pickInverter(kwp, input) {
  const fits = candidates(input);
  const ok = fits.find((i) => i.maxPvKwp >= kwp);
  const chosen = ok ?? fits[fits.length - 1] ?? input.inverters[0];
  if (!chosen) throw new Error("No inverter candidates");
  return chosen;
}
function pickInverterForArrays(kwp, arrays, input) {
  const fallback = pickInverter(Infinity, input);
  for (const inv of candidates(input).filter((i) => i.maxPvKwp >= kwp)) {
    if (proposeStrings(arrays, input.surfaces, input.panel, inv, input.assumptions).unstrung.length === 0) return inv;
  }
  return fallback;
}
function provisionalInverter(targetDailyKwh, input) {
  const fits = candidates(input);
  const first = pickInverter(Infinity, input);
  const largestPerBrand = [...new Set(fits.map((i) => i.brand))].map((brand) => fits.filter((i) => i.brand === brand).at(-1));
  const placed = (inv) => fillSurfaces(targetDailyKwh, input.surfaces, input.panel, inv, input.assumptions).arrays.reduce((n2, x) => n2 + x.panels, 0);
  let best = first;
  let most = placed(first);
  for (const inv of largestPerBrand) {
    const n2 = placed(inv);
    if (n2 > most) [best, most] = [inv, n2];
  }
  return best;
}
function optionInput(label2, input) {
  const eq = input.perOption?.[label2];
  if (!eq) return input;
  const fixed = eq.inverterId ? input.inverters.find((x) => x.id === eq.inverterId) : void 0;
  return {
    ...input,
    panel: eq.panel ?? input.panel,
    battery: eq.battery ?? input.battery,
    inverters: fixed ? [fixed] : input.inverters
  };
}
function buildOption(label2, targetOffset, shared) {
  const input = optionInput(label2, shared);
  const rule = shared.perOption?.[label2]?.inverterRule ?? "top";
  const { consumption: c, surfaces, panel, battery, assumptions: a } = input;
  const provisional = provisionalInverter(c.dailyKwh * targetOffset, input);
  let { arrays, limitedBySite, skipped } = fillSurfaces(c.dailyKwh * targetOffset, surfaces, panel, provisional, a);
  let prod = production(arrays, surfaces, panel, a);
  let sur = surplus(prod.dailyKwh, c.dayKwh);
  const unit = battery.kwh;
  let batteryCount;
  if (label2 === "Good") batteryCount = 1;
  else if (label2 === "Better") {
    const want = Math.min(batteryKwhForTarget(c.nightKwh, a), batteryCapBySurplus(sur, a));
    batteryCount = Math.max(1, Math.round(want / unit));
  } else {
    const want = batteryKwhForTarget(c.nightKwh, a) + a.brownoutReserveKwh / a.batteryDoD;
    batteryCount = Math.max(1, Math.ceil(want / unit - 1e-9));
    const needDaily = c.dayKwh + batteryCount * unit * a.batteryDoD / a.chargeEfficiency;
    if (needDaily > prod.dailyKwh) {
      const r = fillSurfaces(needDaily, surfaces, panel, provisional, a);
      arrays = r.arrays;
      limitedBySite = limitedBySite || r.limitedBySite;
      skipped = r.skipped;
      prod = production(arrays, surfaces, panel, a);
      sur = surplus(prod.dailyKwh, c.dayKwh);
    }
    if (label2 === "Near-zero") {
      const batteryKwh2 = batteryCount * unit;
      const bill = () => nearZeroBill({ productionKwhPerDay: prod.dailyKwh, dayLoadKwh: c.dayKwh, nightLoadKwh: c.nightKwh, batteryKwh: batteryKwh2, assumptions: a, kWp: prod.kWp });
      const step = panel.watts / 1e3 * specificYield(a) * 0.5;
      for (let k = 0; k < 400 && !bill().reached && !limitedBySite; k++) {
        if (a.exportMode === "net-metering" && prod.kWp > NET_METERING_CAP_KW) break;
        const r = fillSurfaces(prod.dailyKwh + step, surfaces, panel, provisional, a);
        const next = production(r.arrays, surfaces, panel, a);
        limitedBySite = r.limitedBySite;
        if (next.dailyKwh <= prod.dailyKwh + 1e-9) break;
        arrays = r.arrays;
        skipped = r.skipped;
        prod = next;
        sur = surplus(prod.dailyKwh, c.dayKwh);
      }
    }
  }
  const batteryKwh = batteryCount * unit;
  const top = pickInverterForArrays(prod.kWp, arrays, input);
  const takesAll = (i) => i.maxPvKwp >= prod.kWp && proposeStrings(arrays, surfaces, panel, i, a).unstrung.length === 0;
  const alternatives = rankedInverters(input).filter(
    (i) => i === top || inverterBatteryFit(i, battery) <= Math.max(1, inverterBatteryFit(top, battery)) && takesAll(i)
  );
  let inverter = top;
  if (rule === "second") inverter = runnerUps(alternatives, top, (i) => i.brand, 1)[0] ?? top;
  else if (rule === "cheapest") {
    const priced = alternatives.filter((i) => input.inverterPrices?.[i.id] != null);
    inverter = [...priced].sort((x, y) => input.inverterPrices[x.id] - input.inverterPrices[y.id])[0] ?? top;
  }
  const { strings, unstrung } = proposeStrings(arrays, surfaces, panel, inverter, a);
  const inverterRunnerUps = runnerUps(alternatives, inverter, (i) => i.brand);
  const cutoff = 1 - a.batteryDoD;
  const socAt6pm = Math.min(1, cutoff + sur * a.chargeEfficiency / batteryKwh);
  const checks = runSafetyChecks({
    supplyPhase: input.supplyPhase,
    panel,
    inverter,
    battery,
    batteryCount,
    strings,
    surfaces,
    totalPanels: prod.panels,
    assumptions: a,
    avoidBrands: input.avoidBrands
  });
  const nearZero = label2 === "Near-zero" ? nearZeroBill({ productionKwhPerDay: prod.dailyKwh, dayLoadKwh: c.dayKwh, nightLoadKwh: c.nightKwh, batteryKwh, assumptions: a, kWp: prod.kWp }) : void 0;
  return {
    label: label2,
    targetOffset: nearZero ? offset(prod.monthlyKwh, c.monthlyKwh) : targetOffset,
    panel,
    battery,
    arrays,
    production: prod,
    offset: offset(prod.monthlyKwh, c.monthlyKwh),
    surplusKwh: sur,
    inverter,
    batteryCount,
    batteryKwh,
    batteryFillsOnAverageDay: batteryKwh <= batteryCapBySurplus(sur, a) + 1e-9,
    strings,
    unstrung,
    night: nightCoverage({ capacityKwh: batteryKwh, socAt6pm, nightLoadKwh: c.nightKwh, assumptions: a }),
    socAt6pm,
    brownout: brownoutBackup({ batteryKwh, socAt6pm, inverterKw: inverter.acKw, assumptions: a }),
    checks,
    limitedBySite,
    skippedSurfaces: skipped,
    inverterRunnerUps,
    ...nearZero ? { nearZero } : {},
    assumptions: a
  };
}
function sizeOptions(input) {
  const a = input.assumptions;
  const targets = {
    Good: a.targetOffsetGood,
    Better: a.targetOffsetBetter,
    Best: a.targetOffsetBest,
    "Near-zero": a.targetOffsetBest
  };
  return (input.labels ?? OPTION_LABELS).map((label2) => buildOption(label2, targets[label2], input));
}

// src/catalog/primetech-2026-11-28.ts
var primetech_2026_11_28_exports = {};
__export(primetech_2026_11_28_exports, {
  AVOID_BRANDS: () => AVOID_BRANDS,
  GOODWE_ES_UNIQ_12K: () => GOODWE_ES_UNIQ_12K,
  GOODWE_GW12K_ET: () => GOODWE_GW12K_ET,
  ITEM: () => ITEM,
  PRICES: () => PRICES,
  PRICE_DATE: () => PRICE_DATE,
  SUPPLIER: () => SUPPLIER,
  TCL_615: () => TCL_615,
  TIANNENG_16: () => TIANNENG_16,
  TIANNENG_5: () => TIANNENG_5
});
var SUPPLIER = "Prime Tech Philippines";
var PRICE_DATE = "2026-11-28";
var MAIN_VALID = "2026-12-27";
var ACC_VALID = "2026-12-17";
var TCL_615 = {
  id: "tcl-615",
  brand: "TCL",
  model: "TCL-MI615-DT210RP-66NS 615 W N-type TOPCon bifacial",
  watts: 615,
  vocV: 49.2,
  vmpV: 41.8,
  iscA: 15.6,
  impA: 14.72,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 30,
  lengthMm: 2413,
  // TCL catalogue; doc 02 §7 / doc 04 use 2,384 — confirm with Prime Tech datasheet
  widthMm: 1134,
  // Not found on the BNEF Tier 1 list Q4 2026 (dated 18 Nov 2026), checked 4 Dec 2026; Billy chose to drop the flag.
  tier1: false
};
var GOODWE_ES_UNIQ_12K = {
  id: "goodwe-gw12k-es-c10",
  brand: "GoodWe",
  model: "GoodWe ES Uniq 12 kW (GW12K-ES-C10)",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  acKw: 12,
  mpptCount: 2,
  inputsPerMppt: 2,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerMpptA: 32,
  maxIscPerMpptA: 48,
  maxInputCurrentPerInputA: 16,
  maxPvKwp: 24,
  compatibleBatteryIds: [],
  // Tianneng not confirmed in writing (doc 04 open item 2)
  tier1OrKnownBrand: true
};
var GOODWE_GW12K_ET = {
  id: "goodwe-gw12k-et",
  brand: "GoodWe",
  model: "GoodWe GW12K-ET",
  phase: "three",
  batteryClass: "HV",
  acKw: 12,
  mpptCount: 2,
  inputsPerMppt: 2,
  mpptRangeV: [200, 850],
  maxDcV: 1e3,
  maxInputCurrentPerMpptA: 25,
  maxIscPerMpptA: 32,
  maxPvKwp: 18,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var TIANNENG_16 = {
  id: "tianneng-16kwh",
  brand: "Tianneng",
  model: "Tianneng 16 kWh (314 Ah) 51.2 V IP20",
  nominalV: 51.2,
  ah: 314,
  kwh: 16,
  ip: "IP20",
  knownBrand: true
};
var TIANNENG_5 = {
  id: "tianneng-5kwh",
  brand: "Tianneng",
  model: "Tianneng 5 kWh (100 Ah) 51.2 V IP20",
  nominalV: 51.2,
  ah: 100,
  kwh: 5,
  ip: "IP20",
  knownBrand: true
};
var AVOID_BRANDS = ["Ipvisola", "Hosun"];
var p = (itemId, description, unitPricePhp, validUntil) => ({
  itemId,
  description,
  unitPricePhp,
  supplier: SUPPLIER,
  priceDate: PRICE_DATE,
  validUntil
});
var ITEM = {
  panelTcl615: "tcl-615",
  inverterEsUniq12: "goodwe-gw12k-es-c10",
  battery16: "tianneng-16kwh",
  battery5: "tianneng-5kwh",
  rail: "goomax-rail-2400",
  lFoot: "goomax-lfoot-tek75",
  midClamp: "goomax-mid-30",
  endClamp: "goomax-end-30",
  splice: "goomax-splice",
  lug: "goomax-ground-lug",
  clip: "goomax-earth-clip",
  dc6Red: "leader-dc6-red-100m",
  dc6Black: "leader-dc6-black-100m",
  dc4Red: "leader-dc4-red-100m",
  dc4Black: "leader-dc4-black-100m",
  mc4: "mc4-6mm-pair"
};
var PRICES = [
  p(ITEM.panelTcl615, "TCL Solar 615 W N-type TOPCon bifacial", 6500, MAIN_VALID),
  p("ae-meteor-620", "AE Meteor 620 Wp N-type bifacial", 6700, MAIN_VALID),
  p("dah-640", "DAH 640 W bifacial", 6500, MAIN_VALID),
  p("goodwe-hybrid-6k", "GoodWe hybrid 6 kW", 50800, MAIN_VALID),
  p("goodwe-hybrid-8k", "GoodWe hybrid 8 kW", 73400, MAIN_VALID),
  p("goodwe-hybrid-10k", "GoodWe hybrid 10 kW", 82e3, MAIN_VALID),
  p(ITEM.inverterEsUniq12, "GoodWe hybrid 12 kW (confirm: ES Uniq GW12K-ES-C10)", 86e3, MAIN_VALID),
  p(ITEM.battery5, "Tianneng 5 kWh (100 Ah) 51.2 V IP20", 5e4, MAIN_VALID),
  p(ITEM.battery16, "Tianneng 16 kWh (314 Ah) 51.2 V IP20", 11e4, MAIN_VALID),
  // FoxESS 5.76 / 11.52 kWh removed 2026-11-30 at Billy's request: high-voltage (192 V) EP6, no inverter in the app fits (migration 15).
  p(ITEM.rail, "GOOMAX PV rail 2.4 m", 665, ACC_VALID),
  p(ITEM.lFoot, "GOOMAX L-foot with 75 mm Tek screw", 75, ACC_VALID),
  p(ITEM.midClamp, "GOOMAX mid clamp 30 mm", 50, ACC_VALID),
  p(ITEM.endClamp, "GOOMAX end clamp 30 mm", 50, ACC_VALID),
  p(ITEM.splice, "GOOMAX rail connector splicing kit", 55, ACC_VALID),
  p(ITEM.lug, "GOOMAX grounding lug", 30, ACC_VALID),
  p(ITEM.clip, "GOOMAX earthing clip", 25, ACC_VALID),
  p(ITEM.dc4Red, "DC cable LEADER 4 mm\xB2 red, 100 m", 4600, ACC_VALID),
  p(ITEM.dc4Black, "DC cable LEADER 4 mm\xB2 black, 100 m", 4600, ACC_VALID),
  p(ITEM.dc6Red, "DC cable LEADER 6 mm\xB2 red, 100 m", 6600, ACC_VALID),
  p(ITEM.dc6Black, "DC cable LEADER 6 mm\xB2 black, 100 m", 6600, ACC_VALID),
  p("dc4-twin-100m", "DC cable 4 mm\xB2 twin-core, 100 m", 9100, ACC_VALID),
  p("dc6-twin-100m", "DC cable 6 mm\xB2 twin-core, 100 m", 13400, ACC_VALID),
  p(ITEM.mc4, "MC4 connector 6 mm\xB2 (pair)", 85, ACC_VALID),
  p("hanger-m10-200", "Hanger bolt M10 200 mm", 75, ACC_VALID),
  p("hanger-m10-250", "Hanger bolt M10 250 mm", 80, ACC_VALID)
];

// src/catalog/dyness-2026-11-29.ts
var dyness_2026_11_29_exports = {};
__export(dyness_2026_11_29_exports, {
  DYNESS_BATTERIES: () => DYNESS_BATTERIES,
  DYNESS_DL5: () => DYNESS_DL5,
  DYNESS_POWERBOX_G3: () => DYNESS_POWERBOX_G3,
  DYNESS_POWERBRICK_MAX20: () => DYNESS_POWERBRICK_MAX20,
  DYNESS_POWERDEPOT_G2: () => DYNESS_POWERDEPOT_G2,
  DYNESS_STACK_LV: () => DYNESS_STACK_LV
});
var base = { brand: "Dyness", nominalV: 51.2, knownBrand: true, inverterBrandsListed: ["GoodWe"] };
var DYNESS_DL5 = {
  ...base,
  id: "dyness-dl5.0f",
  model: "Dyness DL5.0F 5.12 kWh (100 Ah) 51.2 V IP20",
  ah: 100,
  kwh: 5.12,
  maxChargeA: 75,
  maxDischargeA: 100,
  ip: "IP20",
  inverterBrandsListed: ["SMA", "Schneider", "Victron Energy", "Ingeteam", "Solis", "GoodWe", "Growatt", "Solplanet", "Luxpower", "Deye", "APsystems"],
  cycleLife: 8e3,
  dodPct: 95,
  warrantyYears: 10
};
var DYNESS_STACK_LV = { ...base, id: "dyness-stack-lv", model: "Dyness STACK LV module 5.12 kWh (100 Ah) 51.2 V IP20", ah: 100, kwh: 5.12, maxChargeA: 75, maxDischargeA: 100, ip: "IP20" };
var DYNESS_POWERDEPOT_G2 = { ...base, id: "dyness-powerdepot-g2", model: "Dyness PowerDepot G2 5.12 kWh (100 Ah) 51.2 V IP66", ah: 100, kwh: 5.12, maxChargeA: 75, maxDischargeA: 100, ip: "IP66" };
var DYNESS_POWERBOX_G3 = { ...base, id: "dyness-powerbox-g3", model: "Dyness Powerbox G3 10.24 kWh (200 Ah) 51.2 V IP65", ah: 200, kwh: 10.24, maxChargeA: 100, maxDischargeA: 200, ip: "IP65" };
var DYNESS_POWERBRICK_MAX20 = { ...base, id: "dyness-powerbrick-max20", model: "Dyness PowerBrick Max20 20.07 kWh (392 Ah) 51.2 V IP20", ah: 392, kwh: 20.07, maxChargeA: 210, maxDischargeA: 210, ip: "IP20" };
var DYNESS_BATTERIES = [DYNESS_DL5, DYNESS_STACK_LV, DYNESS_POWERDEPOT_G2, DYNESS_POWERBOX_G3, DYNESS_POWERBRICK_MAX20];

// src/catalog/dyness-powerbrick-2026-12-01.ts
var dyness_powerbrick_2026_12_01_exports = {};
__export(dyness_powerbrick_2026_12_01_exports, {
  DYNESS_POWERBRICKS: () => DYNESS_POWERBRICKS,
  DYNESS_POWERBRICK_MAX: () => DYNESS_POWERBRICK_MAX,
  DYNESS_POWERBRICK_PLUS: () => DYNESS_POWERBRICK_PLUS,
  DYNESS_POWERBRICK_SC: () => DYNESS_POWERBRICK_SC,
  SOURCES: () => SOURCES
});
var base2 = {
  brand: "Dyness",
  nominalV: 51.2,
  ah: 314,
  kwh: 16.08,
  maxChargeA: 200,
  maxDischargeA: 200,
  knownBrand: true,
  cycleLife: 8e3,
  dodPct: 95,
  warrantyYears: 10,
  inverterBrandsListed: ["SMA", "Victron Energy", "Ingeteam", "Solis", "GoodWe", "Growatt", "Solplanet", "Luxpower", "Deye", "Sungrow"]
};
var DYNESS_POWERBRICK_MAX = { ...base2, id: "dyness-powerbrick-max", model: "Dyness PowerBrick Max 16.08 kWh (314 Ah) 51.2 V IP20", ip: "IP20" };
var DYNESS_POWERBRICK_SC = { ...base2, id: "dyness-powerbrick-sc", model: "Dyness PowerBrick SC 16.08 kWh (314 Ah) 51.2 V IP20", ip: "IP20" };
var DYNESS_POWERBRICK_PLUS = { ...base2, id: "dyness-powerbrick-plus", model: "Dyness PowerBrick Plus 16.08 kWh (314 Ah) 51.2 V IP65", ip: "IP65" };
var DYNESS_POWERBRICKS = [DYNESS_POWERBRICK_MAX, DYNESS_POWERBRICK_SC, DYNESS_POWERBRICK_PLUS];
var SOURCES = {
  [DYNESS_POWERBRICK_MAX.id]: "Dyness datasheet PowerBrick Max 20260520-EN (PDF from Billy 2026-12-01)",
  [DYNESS_POWERBRICK_SC.id]: "Dyness datasheet PowerBrick SC 20260520-EN (PDF from Billy 2026-12-01)",
  [DYNESS_POWERBRICK_PLUS.id]: "Dyness datasheet PowerBrick Plus 20260520-EN (PDF from Billy 2026-12-01)"
};

// src/catalog/offers-2026-11-30.ts
var offers_2026_11_30_exports = {};
__export(offers_2026_11_30_exports, {
  OFFERS: () => OFFERS,
  OFFERS_2026_12: () => OFFERS_2026_12,
  ONESOLARMAN: () => ONESOLARMAN,
  ONE_SOLAR_OFFERS: () => ONE_SOLAR_OFFERS,
  PROTECTION_SIZE_OFFERS: () => PROTECTION_SIZE_OFFERS,
  SOLAR_PRICELIST: () => SOLAR_PRICELIST,
  VAT: () => VAT
});

// src/catalog/onesolar-2026-11-03.ts
var ONE_SOLAR = "One Solar (Main Quezon City)";
var OS_DATE = "2026-11-03";
var os = (itemId, description, price) => ({ itemId, description, unitPricePhp: price, supplier: ONE_SOLAR, priceDate: OS_DATE });
var sm = (itemId, description, price) => ({ itemId, description, unitPricePhp: price, supplier: "1SOLARMAN", priceDate: "2026-09-26" });
var ONE_SOLAR_OFFERS = [
  // Deye single-phase LV hybrids (store's price, Billy 2026-12-01: "that's their current price")
  os("deye-sun-6k-sg06lp1", "Deye 1P 6 kW hybrid 18/18 A (SUN-6K-SG06LP1)", 45e3),
  os("deye-sun-8k-sg02lp1", "Deye 1P 8 kW hybrid 26/26 A (SUN-8K-SG02LP1)", 6e4),
  os("deye-sun-10k-sg06lp1", "Deye 1P 10 kW hybrid 36/18/18 A (SUN-10K-SG06LP1)", 75e3),
  os("deye-sun-12k-sg06lp1", "Deye 1P 12 kW hybrid 36/36/18 A (SUN-12K-SG06LP1)", 85e3),
  os("deye-sun-16k-sg01lp1-am3", "Deye 1P 16 kW hybrid 36/36/36 A (SUN-16K-SG01LP1-AM3-P)", 125e3),
  os("deye-sun-18k-sg01lp1-am3", "Deye 1P 18 kW hybrid 36/36/36 A (SUN-18K-SG01LP1-AM3-P)", 135e3),
  // Battery cable: sold as 1 m pieces with a lug pair; the BOM line counts metres, so one piece per metre.
  ...[
    [16, 800],
    [25, 1e3],
    [35, 1200],
    [50, 1500],
    [70, 2300]
  ].map(([mm22, price]) => os(`battery-cable-${mm22}`, `Battery cable ${mm22} mm\xB2, 1 m with lug pair`, price)),
  sm("battery-cable-35", "LEADER battery cable 35 mm\xB2 black/red, per metre (lugs extra)", 580),
  sm("battery-cable-50", "LEADER battery cable 50 mm\xB2 black/red, per metre (lugs extra)", 600),
  // Battery DC MCCBs rated 96 V (enough for a 51.2 V battery)
  os("battery-mccb-125", "Suntree DC-2P-BR-96V-125A MCCB", 1800),
  os("battery-mccb-160", "Suntree DC-2P-MCCB-96V-160A", 2500),
  os("battery-mccb-225", "Suntree DC-2P-MCCB-96V-225A", 3500),
  os("dc-spd-800v", "Suntree DC-2P-SPD-800V", 1e3),
  os("battery-busbar", "Battery combiner box 400 A", 9500),
  // AC
  ...[20, 32, 63].map((a) => os(`ac-mcb-${a}`, `Suntree AC-2P breaker ${a} A`, 400)),
  os("thhn-5.5", "THHN 5.5 mm\xB2, per metre", 80),
  os("thhn-8", "THHN 8.0 mm\xB2, per metre", 100),
  os("thhn-8-green", "THHN 8.0 mm\xB2, per metre (green to confirm)", 100),
  // Earthing
  os("ground-rod", "Grounding rod 16 mm \xD7 3 m", 1200)
];

// src/catalog/offers-2026-12-01.ts
var IAN_SOLAR = "IAN Solar";
var SUNGRID = "Sungrid Energy Corp";
var ian = (itemId, description, price) => ({ itemId, description, unitPricePhp: price, supplier: IAN_SOLAR, priceDate: "2026-10-26" });
var sg = (itemId, description, price) => ({ itemId, description, unitPricePhp: price, supplier: SUNGRID, priceDate: "2026-09-23" });
var OFFERS_2026_12 = [
  // Panels and battery with datasheets in the app
  ian("ja-625", "JA Solar JAM66D45-625/LB 625 W (Manila branches)", 6050),
  ian("ja-630", "JA Solar JAM66D45-630/LB 630 W (Manila branches)", 6050),
  ian("ja-720", "JA Solar JAM66D46-720/LB 720 W (Manila branches)", 6650),
  ian("dyness-dl5.0f", "Dyness DL5.0F 51.2 V 100 Ah IP20", 43e3),
  // PowerBrick datasheets arrived later on 2026-12-01 (dyness-powerbrick-2026-12-01.ts).
  ian("dyness-powerbrick-max", "Dyness PowerBrick SC/Max 51.2 V 314 Ah 16.076 kWh", 111e3),
  ian("dyness-powerbrick-sc", "Dyness PowerBrick SC/Max 51.2 V 314 Ah 16.076 kWh", 111e3),
  ian("dyness-powerbrick-plus", "Dyness PowerBrick Plus 51.2 V 314 Ah 16.076 kWh IP65", 115e3),
  // Protection
  ian("pv-string-fuse-20", "Suntree fuse 1P 1000 V 20 A", 300),
  ian("pv-string-fuse-25", "Suntree fuse 1P 1000 V 25 A", 300),
  ian("dc-isolator", "Suntree isolator 32 A 4P 1000 V", 1300),
  ian("battery-mccb-160", "Suntree DC breaker 2P 160 A 500 V", 2200),
  ian("battery-mccb-200", "Suntree DC breaker 2P 200 A 1000 V", 3e3),
  ian("battery-mccb-250", "Suntree DC breaker 2P 250 A 500 V", 2400),
  ...[32, 63].map((a) => ian(`ac-mcb-${a}`, `Suntree AC breaker 2P ${a} A 400 V`, 250)),
  ...[16, 20, 25, 32, 40].map((a) => sg(`ac-mcb-${a}`, `CHINT AC MCB YCB7-63N 2P ${a} A`, 180)),
  ...[50, 63].map((a) => sg(`ac-mcb-${a}`, `CHINT AC MCB YCB7-63N 2P ${a} A`, 200)),
  // Wire (per metre)
  ian("battery-cable-25", "JOCA battery wire 25 mm\xB2 red/black, per metre", 211),
  ian("battery-cable-50", "JOCA battery wire 50 mm\xB2 red/black, per metre", 547),
  ian("thhn-5.5", "Euro Wires THHN 5.5 mm\xB2, per metre", 72),
  ian("thhn-8", "Euro Wires THHN 8.0 mm\xB2, per metre", 112),
  ian("thhn-14", "Hypertech THHN 14 mm\xB2, per metre", 205),
  ian("thhn-22", "Hypertech THHN 22 mm\xB2, per metre", 320),
  // DC
  ian("mc4-6mm-pair", "MC4 connector, male and female (pair)", 40)
];

// src/catalog/offers-2026-11-30.ts
var VAT = 0.12;
var SOLAR_PRICELIST = "Solar Pricelist (supplier name to confirm)";
var ONESOLARMAN = "1SOLARMAN";
var SP_DATE = "2026-11-30";
var SM_DATE = "2026-09-26";
var withVat = (x) => Math.round(x * (1 + VAT) * 100) / 100;
var sp = (itemId, what, exVat) => ({
  itemId,
  description: `${what} (\u20B1${exVat.toLocaleString("en-PH")} + 12% VAT)`,
  unitPricePhp: withVat(exVat),
  supplier: SOLAR_PRICELIST,
  priceDate: SP_DATE
});
var sm2 = (itemId, description, price, minQty) => ({ itemId, description, unitPricePhp: price, supplier: ONESOLARMAN, priceDate: SM_DATE, ...minQty ? { minQty } : {} });
var BASE_OFFERS = [
  // SOEASY mounting set (one supplier for the whole set: PRICE_GROUPS)
  sp("goomax-rail-2400", "SOEASY aluminium rail 2.4 m", 480),
  sp("goomax-lfoot-tek75", "SOEASY L-feet set", 55),
  sp("goomax-mid-30", "SOEASY mid clamp", 30),
  sp("goomax-end-30", "SOEASY end clamp", 33),
  sp("goomax-splice", "SOEASY rail connector", 43),
  sp("goomax-ground-lug", "SOEASY grounding lug", 38),
  sp("goomax-earth-clip", "SOEASY grounding clip", 8),
  // Panels with datasheet values since 2026-11-30 (datasheets-2026-11-30.ts)
  sp("trina-vertex-n-610-635", "Trina Vertex N TSM-NEG19RC.20 610\u2013635 W (wattage not stated)", 5800),
  sp("ja-625", "JA Solar 625 W", 6e3),
  // SOFAR (datasheets 2026-11-30: sofar-2026-11-30.ts)
  sp("sofar-hyd-6k-ls1-pro", "SOFAR HYD-6K-LS1-PRO hybrid inverter", 4e4),
  sp("sofar-hyd-8k-ls1-pro", "SOFAR HYD-8K-LS1-PRO hybrid inverter", 52e3),
  sp("sofar-hyd-10k-ls1", "SOFAR HYD-10K-LS1 hybrid inverter", 6e4),
  sp("sofar-hyd-12k-ls1", "SOFAR HYD-12K-LS1 hybrid inverter", 72e3),
  sp("sofar-sf-16kwh-l1-plus", "SOFAR 16 kWh 314 Ah 51.2 V LiFePO4 battery", 92e3),
  // 1SOLARMAN
  sm2("jinko-tiger-neo-565", "JinKo Tiger Neo 565 W N-type mono-facial (Cebu branch)", 5400),
  sm2("astronergy-n7-625", "Astronergy N7 625 W N-type bifacial (by the pallet of 36)", 5400, 36),
  sm2("astronergy-n7-630", "Astronergy N7 630 W N-type bifacial (by the pallet of 36)", 5900, 36),
  sm2("dah-640", "DAH 640 W N-type bifacial (by the pallet of 37)", 5900, 37),
  sm2("leader-dc6-red-100m", "DC cable LEADER 6 mm\xB2 red DC1500V, 100 m", 7200),
  sm2("leader-dc6-black-100m", "DC cable LEADER 6 mm\xB2 black DC1500V, 100 m", 7200),
  sm2("leader-dc4-red-100m", "DC cable LEADER 4 mm\xB2 red DC1500V, 100 m", 5500),
  sm2("leader-dc4-black-100m", "DC cable LEADER 4 mm\xB2 black DC1500V, 100 m", 5500),
  sm2("dc4-twin-100m", "DC cable LEADER 4 mm\xB2 twin-core, 100 m", 9500),
  sm2("dc6-twin-100m", "DC cable LEADER 6 mm\xB2 twin-core, 100 m", 13200),
  sm2("dc-isolator", "Suntree DC isolator SISO-40MC-DC1KV2P32A", 2500),
  sm2("dc-spd-600v", "Suntree DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 600V", 1e3),
  sm2("dc-spd-800v", "Suntree DC SPD 2P SUP2H1-PV-DC1KV2P2040KA 800V", 1300),
  sm2("battery-mccb", "Suntree 250A DC MCCB 2P 1000V SM8-250HPV/2-DC1KV2P", 3900),
  sm2("ac-mcb-63", "Suntree 63A AC MCB 2P SCB8-63-AC400V2P", 540)
];
var PROTECTION_SIZE_OFFERS = [
  ...[16, 20, 25].map((a) => sm2(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-63-AC400V2P`, 360)),
  ...[32, 40, 50].map((a) => sm2(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-63-AC400V2P`, 540)),
  ...[80, 100, 125].map((a) => sm2(`ac-mcb-${a}`, `Suntree ${a}A AC MCB 2P SCB8-125-AC400V2P`, 810)),
  ...[
    [125, 3500, "250HPV/2"],
    [160, 3600, "250HPV/2"],
    [180, 3600, "250HPV/2"],
    [200, 3800, "250HPV/2"],
    [225, 3800, "250HPV/2"],
    [250, 3900, "250HPV/2"],
    [300, 4200, "320HPV/2"],
    [350, 9500, "320HPV/2"]
  ].map(([a, price, f2]) => sm2(`battery-mccb-${a}`, `Suntree ${a}A DC MCCB 2P 1000V SM8-${f2}-DC1KV2P`, price))
];
var OFFERS = [...BASE_OFFERS, ...PROTECTION_SIZE_OFFERS, ...ONE_SOLAR_OFFERS, ...OFFERS_2026_12];

// src/catalog/datasheets-2026-11-30.ts
var datasheets_2026_11_30_exports = {};
__export(datasheets_2026_11_30_exports, {
  AE_METEOR_620: () => AE_METEOR_620,
  ASTRONERGY_N7_625: () => ASTRONERGY_N7_625,
  ASTRONERGY_N7_630: () => ASTRONERGY_N7_630,
  DATASHEET_INVERTERS: () => DATASHEET_INVERTERS,
  DATASHEET_PANELS: () => DATASHEET_PANELS,
  GOODWE_ES_UNIQ_10K: () => GOODWE_ES_UNIQ_10K,
  GOODWE_ES_UNIQ_8K: () => GOODWE_ES_UNIQ_8K,
  JA_625: () => JA_625,
  JINKO_TIGER_NEO_565: () => JINKO_TIGER_NEO_565,
  SOURCES: () => SOURCES2,
  TRINA_VERTEX_N_610: () => TRINA_VERTEX_N_610
});
var AE_METEOR_620 = {
  id: "ae-meteor-620",
  brand: "AE Solar",
  model: "AE Meteor CMER-132BDS 620 W N-type TOPCon bifacial",
  watts: 620,
  vocV: 49.6,
  vmpV: 41.4,
  iscA: 16.03,
  impA: 14.98,
  tempCoeffVocPct: -0.24,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 30,
  lengthMm: 2382,
  widthMm: 1133,
  tier1: false
};
var TRINA_VERTEX_N_610 = {
  id: "trina-vertex-n-610-635",
  brand: "Trina Solar",
  model: "Trina Vertex N TSM-NEG19RC.20 610\u2013635 W bifacial (designed as 610 W)",
  watts: 610,
  vocV: 49.1,
  vmpV: 39.79,
  iscA: 16.44,
  impA: 15.33,
  tempCoeffVocPct: -0.24,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: true
};
var JA_625 = {
  id: "ja-625",
  brand: "JA Solar",
  model: "JA Solar JAM66D45-625/LB N-type bifacial",
  watts: 625,
  vocV: 48.7,
  vmpV: 40.45,
  iscA: 16.15,
  impA: 15.45,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: true
};
var astro = { brand: "Astronergy", tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29, maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, tier1: true };
var ASTRONERGY_N7_625 = { ...astro, id: "astronergy-n7-625", model: "Astronergy ASTRO N7 CHSM66RN(DG)/F-BH 625 W bifacial", watts: 625, vocV: 49.19, vmpV: 41.69, iscA: 16.19, impA: 14.99 };
var ASTRONERGY_N7_630 = { ...astro, id: "astronergy-n7-630", model: "Astronergy ASTRO N7 CHSM66RN(DG)/F-BH 630 W bifacial", watts: 630, vocV: 49.34, vmpV: 41.82, iscA: 16.27, impA: 15.07 };
var JINKO_TIGER_NEO_565 = {
  id: "jinko-tiger-neo-565",
  brand: "JinKo",
  model: "JinKo Tiger Neo JKM565N-72HL4-(V) 565 W N-type mono-facial",
  watts: 565,
  vocV: 50.6,
  vmpV: 41.92,
  iscA: 14.23,
  impA: 13.48,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 25,
  lengthMm: 2278,
  widthMm: 1134,
  tier1: true
};
var DATASHEET_PANELS = [AE_METEOR_620, TRINA_VERTEX_N_610, JA_625, ASTRONERGY_N7_625, ASTRONERGY_N7_630, JINKO_TIGER_NEO_565];
var esUniq = {
  brand: "GoodWe",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerInputA: 16,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var GOODWE_ES_UNIQ_8K = {
  ...esUniq,
  id: "goodwe-hybrid-8k",
  model: "GoodWe ES Uniq 8 kW (GW8000-ES-C10, model to confirm)",
  acKw: 8,
  inputsPerMppt: 1,
  // really 2 + 1: entered as the smaller MPPT
  maxInputCurrentPerMpptA: 16,
  maxIscPerMpptA: 24,
  maxPvKwp: 16
};
var GOODWE_ES_UNIQ_10K = {
  ...esUniq,
  id: "goodwe-hybrid-10k",
  model: "GoodWe ES Uniq 10 kW (GW10K-ES-C10, model to confirm)",
  acKw: 10,
  inputsPerMppt: 2,
  maxInputCurrentPerMpptA: 32,
  maxIscPerMpptA: 48,
  maxPvKwp: 20
};
var DATASHEET_INVERTERS = [GOODWE_ES_UNIQ_8K, GOODWE_ES_UNIQ_10K];
var SOURCES2 = {
  "ae-meteor-620": "AE Solar datasheet AE CMER-132BDS Ver. 24.11.1, read 2026-11-30",
  "trina-vertex-n-610-635": "Trina datasheet TSM-NEG19RC.20 TSM_AUS_EN_2025_C, read 2026-11-30",
  "ja-625": "JA Solar datasheet JAM66D45 LB Global-EN-20250707C, read 2026-11-30",
  "astronergy-n7-625": "Astronergy datasheet ASTRO N7 CHSM66RN(DG)/F-BH 202508, read 2026-11-30",
  "astronergy-n7-630": "Astronergy datasheet ASTRO N7 CHSM66RN(DG)/F-BH 202508, read 2026-11-30",
  "jinko-tiger-neo-565": "JinKo datasheet JKM565-585N-72HL4-(V) F4 (reseller copy), read 2026-11-30",
  "goodwe-hybrid-8k": "GoodWe ES Uniq datasheet GW8000-ES-C10, read 2026-11-30 (model to confirm with Prime Tech)",
  "goodwe-hybrid-10k": "GoodWe ES Uniq datasheet GW10K-ES-C10, read 2026-11-30 (model to confirm with Prime Tech)"
};

// src/catalog/sofar-2026-11-30.ts
var sofar_2026_11_30_exports = {};
__export(sofar_2026_11_30_exports, {
  SOFAR_16KWH: () => SOFAR_16KWH,
  SOFAR_BATTERIES: () => SOFAR_BATTERIES,
  SOFAR_HYD_10K_LS1: () => SOFAR_HYD_10K_LS1,
  SOFAR_HYD_12K_LS1: () => SOFAR_HYD_12K_LS1,
  SOFAR_HYD_6K_LS1_PRO: () => SOFAR_HYD_6K_LS1_PRO,
  SOFAR_HYD_8K_LS1_PRO: () => SOFAR_HYD_8K_LS1_PRO,
  SOFAR_INVERTERS: () => SOFAR_INVERTERS,
  SOURCES: () => SOURCES3
});
var ls1 = {
  brand: "SOFAR",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  tier1OrKnownBrand: true
};
var SOFAR_HYD_6K_LS1_PRO = {
  ...ls1,
  compatibleBatteryIds: [],
  id: "sofar-hyd-6k-ls1-pro",
  model: "SOFAR HYD-6K-LS1-PRO 6 kW",
  acKw: 6,
  inputsPerMppt: 1,
  // smaller MPPT; `mppts` has both (2 + 1)
  mpptRangeV: [60, 435],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 20,
  maxIscPerMpptA: 25,
  mppts: [
    { inputs: 2, maxInputCurrentA: 32, maxIscA: 40 },
    { inputs: 1, maxInputCurrentA: 20, maxIscA: 25 }
  ],
  maxPvKwp: 12
};
var SOFAR_HYD_8K_LS1_PRO = { ...SOFAR_HYD_6K_LS1_PRO, compatibleBatteryIds: [], id: "sofar-hyd-8k-ls1-pro", model: "SOFAR HYD-8K-LS1-PRO 8 kW", acKw: 8, maxPvKwp: 16 };
var SOFAR_HYD_10K_LS1 = {
  ...ls1,
  compatibleBatteryIds: [],
  id: "sofar-hyd-10k-ls1",
  model: "SOFAR HYD-10K-LS1 10 kW",
  acKw: 10,
  inputsPerMppt: 2,
  mpptRangeV: [60, 500],
  maxDcV: 550,
  maxInputCurrentPerMpptA: 40,
  maxIscPerMpptA: 50,
  maxPvKwp: 20
};
var SOFAR_HYD_12K_LS1 = { ...SOFAR_HYD_10K_LS1, compatibleBatteryIds: [], id: "sofar-hyd-12k-ls1", model: "SOFAR HYD-12K-LS1 12 kW", acKw: 12, maxPvKwp: 24 };
var SOFAR_INVERTERS = [SOFAR_HYD_6K_LS1_PRO, SOFAR_HYD_8K_LS1_PRO, SOFAR_HYD_10K_LS1, SOFAR_HYD_12K_LS1];
var SOFAR_16KWH = {
  id: "sofar-sf-16kwh-l1-plus",
  brand: "SOFAR",
  model: "SOFAR SF-16KWH-L1-PLUS 16 kWh (314 Ah) 51.2 V IP65",
  nominalV: 51.2,
  ah: 314,
  kwh: 16,
  maxChargeA: 150,
  maxDischargeA: 200,
  ip: "IP65",
  knownBrand: true,
  inverterBrandsListed: ["SOFAR"],
  cycleLife: 8e3,
  dodPct: 90,
  warrantyYears: 10
};
var SOFAR_BATTERIES = [SOFAR_16KWH];
var SOURCES3 = {
  "sofar-hyd-6k-ls1-pro": "SOFAR datasheet HYD-3-8K-LS1-PRO V2.2 2026-07-22 (INT), from Billy 2026-11-30",
  "sofar-hyd-8k-ls1-pro": "SOFAR datasheet HYD-3-8K-LS1-PRO V2.2 2026-07-22 (INT), from Billy 2026-11-30",
  "sofar-hyd-10k-ls1": "SOFAR datasheet HYD-10-12K-LS1 V1.2 2025-12-02 (INT), from Billy 2026-11-30",
  "sofar-hyd-12k-ls1": "SOFAR datasheet HYD-10-12K-LS1 V1.2 2025-12-02 (INT), from Billy 2026-11-30",
  "sofar-sf-16kwh-l1-plus": "SOFAR datasheet SF-16KWH-L1-PLUS V1.1 2026-09-10 (INT), from Billy 2026-11-30"
};

// src/catalog/dah-2026-11-30.ts
var dah_2026_11_30_exports = {};
__export(dah_2026_11_30_exports, {
  DAH_640: () => DAH_640,
  DAH_PANELS: () => DAH_PANELS,
  SOURCES: () => SOURCES4
});
var DAH_640 = {
  id: "dah-640",
  brand: "DAH Solar",
  model: 'DAH Solar DHN-78X16/DG(BW) N-type bifacial, sold as "640 W" (designed as 610 W)',
  watts: 610,
  vocV: 55.6,
  // 620 W bin
  vmpV: 46.4,
  iscA: 14.08,
  // 620 W bin
  impA: 13.15,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.3,
  maxSeriesFuseA: 30,
  lengthMm: 2465,
  widthMm: 1134,
  tier1: false
};
var DAH_PANELS = [DAH_640];
var SOURCES4 = {
  "dah-640": "DAH Solar datasheet DHN-78X16/DG(BW) 600\u2013620 W (photo from Billy 2026-11-30); designed as the 610 W bin"
};

// src/catalog/goodwe-6k-2026-11-30.ts
var goodwe_6k_2026_11_30_exports = {};
__export(goodwe_6k_2026_11_30_exports, {
  GOODWE_6K_INVERTERS: () => GOODWE_6K_INVERTERS,
  GOODWE_ES_UNIQ_6K: () => GOODWE_ES_UNIQ_6K,
  SOURCES: () => SOURCES5
});
var GOODWE_ES_UNIQ_6K = {
  id: "goodwe-hybrid-6k",
  brand: "GoodWe",
  model: "GoodWe ES Uniq 6 kW (GW6000-ES-C10, model to confirm)",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  acKw: 6,
  mpptCount: 2,
  inputsPerMppt: 1,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerMpptA: 20,
  maxIscPerMpptA: 26,
  maxInputCurrentPerInputA: 20,
  maxPvKwp: 12,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var GOODWE_6K_INVERTERS = [GOODWE_ES_UNIQ_6K];
var SOURCES5 = {
  "goodwe-hybrid-6k": "GoodWe ES Uniq datasheet V2.1 GW6000-ES-C10 (PDF from Billy 2026-11-30); model to confirm with Prime Tech"
};

// src/catalog/deye-2026-11-30.ts
var deye_2026_11_30_exports = {};
__export(deye_2026_11_30_exports, {
  DEYE_10K: () => DEYE_10K,
  DEYE_6K: () => DEYE_6K,
  DEYE_8K: () => DEYE_8K,
  DEYE_INVERTERS: () => DEYE_INVERTERS,
  SOURCES: () => SOURCES6
});
var base3 = {
  brand: "Deye",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var DEYE_6K = { ...base3, id: "deye-sun-6k-sg05lp1", model: "Deye SUN-6K-SG05LP1-EU-AM2-P 6 kW", acKw: 6, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 12 };
var DEYE_8K = { ...base3, id: "deye-sun-8k-sg05lp1", model: "Deye SUN-8K-SG05LP1-EU-AM2-P 8 kW", acKw: 8, inputsPerMppt: 2, maxInputCurrentPerMpptA: 32, maxIscPerMpptA: 48, maxPvKwp: 16 };
var DEYE_10K = { ...base3, id: "deye-sun-10k-sg05lp1", model: "Deye SUN-10K-SG05LP1-EU-AM2-P 10 kW", acKw: 10, inputsPerMppt: 2, maxInputCurrentPerMpptA: 32, maxIscPerMpptA: 48, maxPvKwp: 20 };
var DEYE_INVERTERS = [DEYE_6K, DEYE_8K, DEYE_10K];
var SRC = "Deye datasheet SUN-3.6-10K-SG05LP1-EU-AM2-P 2026-09-11 (PDF from Billy 2026-11-30)";
var SOURCES6 = Object.fromEntries(DEYE_INVERTERS.map((x) => [x.id, SRC]));

// src/catalog/deye-sg01lp1-2026-11-30.ts
var deye_sg01lp1_2026_11_30_exports = {};
__export(deye_sg01lp1_2026_11_30_exports, {
  DEYE_12K: () => DEYE_12K,
  DEYE_14K: () => DEYE_14K,
  DEYE_16K: () => DEYE_16K,
  DEYE_SG01LP1_INVERTERS: () => DEYE_SG01LP1_INVERTERS,
  SOURCES: () => SOURCES7
});
var base4 = {
  brand: "Deye",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptCount: 3,
  inputsPerMppt: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 26,
  maxIscPerMpptA: 44,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var DEYE_12K = { ...base4, id: "deye-sun-12k-sg01lp1", model: "Deye SUN-12K-SG01LP1-EU 12 kW", acKw: 12, maxPvKwp: 15.6 };
var DEYE_14K = { ...base4, id: "deye-sun-14k-sg01lp1", model: "Deye SUN-14K-SG01LP1-EU 14 kW", acKw: 14, maxPvKwp: 18.2 };
var DEYE_16K = { ...base4, id: "deye-sun-16k-sg01lp1", model: "Deye SUN-16K-SG01LP1-EU 16 kW", acKw: 16, maxPvKwp: 20.8 };
var DEYE_SG01LP1_INVERTERS = [DEYE_12K, DEYE_14K, DEYE_16K];
var SRC2 = "Deye datasheet SUN-12/14/16K-SG01LP1-EU 2024-04-16 (PDF from Billy 2026-11-30)";
var SOURCES7 = Object.fromEntries(DEYE_SG01LP1_INVERTERS.map((x) => [x.id, SRC2]));

// src/catalog/jinko-590-2026-11-30.ts
var jinko_590_2026_11_30_exports = {};
__export(jinko_590_2026_11_30_exports, {
  JINKO_590_PANELS: () => JINKO_590_PANELS,
  JINKO_TIGER_NEO_590: () => JINKO_TIGER_NEO_590,
  SOURCES: () => SOURCES8
});
var JINKO_TIGER_NEO_590 = {
  id: "jinko-tiger-neo-590",
  brand: "JinKo",
  model: "JinKo Tiger Neo JKM590N-72HL4-(V) 590 W N-type mono-facial",
  watts: 590,
  vocV: 52.63,
  vmpV: 43.71,
  iscA: 14.13,
  impA: 13.5,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 25,
  lengthMm: 2278,
  widthMm: 1134,
  tier1: true
};
var JINKO_590_PANELS = [JINKO_TIGER_NEO_590];
var SOURCES8 = {
  [JINKO_TIGER_NEO_590.id]: "JinKo datasheet JKM570-590N-72HL4-(V)-F5-EN (PDF from Billy 2026-11-30)"
};

// src/catalog/deye-2026-12-01.ts
var deye_2026_12_01_exports = {};
__export(deye_2026_12_01_exports, {
  DEYE_2026_12_INVERTERS: () => DEYE_2026_12_INVERTERS,
  DEYE_AM3_16K: () => DEYE_AM3_16K,
  DEYE_AM3_18K: () => DEYE_AM3_18K,
  DEYE_SG02_8K: () => DEYE_SG02_8K,
  DEYE_SG06_10K: () => DEYE_SG06_10K,
  DEYE_SG06_12K: () => DEYE_SG06_12K,
  DEYE_SG06_6K: () => DEYE_SG06_6K,
  SOURCES: () => SOURCES9
});
var b = {
  brand: "Deye",
  phase: "single",
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptRangeV: [150, 425],
  maxDcV: 500,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var big = { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 };
var small = { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 };
var DEYE_SG06_6K = {
  ...b,
  id: "deye-sun-6k-sg06lp1",
  model: "Deye SUN-6K-SG06LP1-EU 6 kW (specs unverified)",
  acKw: 6,
  specsUnverified: true,
  mpptCount: 2,
  inputsPerMppt: 1,
  maxInputCurrentPerMpptA: 18,
  maxIscPerMpptA: 27,
  maxPvKwp: 12,
  maxAcOutputA: 28.7,
  maxAcInputA: 30,
  acPassThroughA: 40,
  maxBatteryCurrentA: 135
};
var DEYE_SG02_8K = {
  ...b,
  id: "deye-sun-8k-sg02lp1",
  model: "Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)",
  acKw: 8,
  specsUnverified: true,
  mpptCount: 2,
  inputsPerMppt: 2,
  maxInputCurrentPerMpptA: 26,
  maxIscPerMpptA: 44,
  maxPvKwp: 10.4,
  maxAcOutputA: 38.3,
  maxAcInputA: 40,
  maxBatteryCurrentA: 190
};
var DEYE_SG06_10K = {
  ...b,
  id: "deye-sun-10k-sg06lp1",
  model: "Deye SUN-10K-SG06LP1-EU-CM3 10 kW",
  acKw: 10,
  mpptCount: 3,
  inputsPerMppt: 1,
  maxInputCurrentPerMpptA: 18,
  maxIscPerMpptA: 27,
  mppts: [big, small, small],
  maxPvKwp: 20,
  maxAcOutputA: 47.9,
  maxAcInputA: 50,
  acPassThroughA: 65,
  maxBatteryCurrentA: 220
};
var DEYE_SG06_12K = {
  ...b,
  id: "deye-sun-12k-sg06lp1",
  model: "Deye SUN-12K-SG06LP1-EU-CM3 12 kW",
  acKw: 12,
  mpptCount: 3,
  inputsPerMppt: 1,
  maxInputCurrentPerMpptA: 18,
  maxIscPerMpptA: 27,
  mppts: [big, big, small],
  maxPvKwp: 24,
  maxAcOutputA: 57.4,
  maxAcInputA: 60,
  acPassThroughA: 70,
  maxBatteryCurrentA: 250
};
var DEYE_AM3_16K = {
  ...b,
  id: "deye-sun-16k-sg01lp1-am3",
  model: "Deye SUN-16K-SG01LP1-EU-AM3-P 16 kW",
  acKw: 16,
  mpptCount: 3,
  inputsPerMppt: 2,
  maxInputCurrentPerMpptA: 36,
  maxIscPerMpptA: 54,
  maxPvKwp: 32,
  maxAcOutputA: 76.6,
  maxAcInputA: 80,
  acPassThroughA: 100,
  maxBatteryCurrentA: 290
};
var DEYE_AM3_18K = {
  ...b,
  id: "deye-sun-18k-sg01lp1-am3",
  model: "Deye SUN-18K-SG01LP1-EU-AM3-P 18 kW",
  acKw: 18,
  mpptCount: 3,
  inputsPerMppt: 2,
  maxInputCurrentPerMpptA: 36,
  maxIscPerMpptA: 54,
  maxPvKwp: 36,
  maxAcOutputA: 86.1,
  maxAcInputA: 90,
  acPassThroughA: 200,
  maxBatteryCurrentA: 380
};
var DEYE_2026_12_INVERTERS = [DEYE_SG06_6K, DEYE_SG02_8K, DEYE_SG06_10K, DEYE_SG06_12K, DEYE_AM3_16K, DEYE_AM3_18K];
var SG06 = "Deye datasheet SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3 2026-07-06 (PDF from Billy 2026-12-01)";
var AM3 = "Deye datasheet SUN-12/14/16/18K-SG01LP1-EU-AM3-P 2026-09-11 (PDF from Billy 2026-12-01)";
var SOURCES9 = {
  [DEYE_SG06_6K.id]: "UNVERIFIED: no SG06LP1 6 kW datasheet yet; values from the SUN-6K-SG05LP1-EU-AM2-P sheet (same 18+18 A, One Solar list); verify from the box label",
  [DEYE_SG02_8K.id]: "UNVERIFIED: no SG02LP1 datasheet yet; best reading of SUN-7.6-12K-SG02LP1-EU-AM2 online; model matched to One Solar's 26/26 A (Billy 2026-12-01)",
  [DEYE_SG06_10K.id]: SG06,
  [DEYE_SG06_12K.id]: SG06,
  [DEYE_AM3_16K.id]: AM3,
  [DEYE_AM3_18K.id]: AM3
};

// src/catalog/deye-am3-12k-2026-12-07.ts
var deye_am3_12k_2026_12_07_exports = {};
__export(deye_am3_12k_2026_12_07_exports, {
  DEYE_AM3_12K: () => DEYE_AM3_12K,
  SOURCE: () => SOURCE
});
var DEYE_AM3_12K = {
  id: "deye-sun-12k-sg01lp1-am3",
  brand: "Deye",
  model: "Deye SUN-12K-SG01LP1-EU-AM3-P 12 kW",
  phase: "single",
  acKw: 12,
  batteryClass: "LV",
  batteryVoltageRangeV: [40, 60],
  mpptCount: 3,
  inputsPerMppt: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 36,
  maxIscPerMpptA: 54,
  maxPvKwp: 19.2,
  maxAcOutputA: 57.4,
  maxAcInputA: 60,
  acPassThroughA: 100,
  maxBatteryCurrentA: 220,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true
};
var SOURCE = "Deye datasheet SUN-12/14/16/18K-SG01LP1-EU-AM3-P 2026-09-11, online copy read 2026-12-07 (doc 04 Rev C); PDF not on file";

// src/catalog/datasheets-2026-12-01.ts
var datasheets_2026_12_01_exports = {};
__export(datasheets_2026_12_01_exports, {
  DATASHEET_PANELS_2026_12: () => DATASHEET_PANELS_2026_12,
  IAN_660: () => IAN_660,
  JA_630: () => JA_630,
  JA_720: () => JA_720,
  SOURCES: () => SOURCES10
});
var jaD45 = { brand: "JA Solar", tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29, maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, tier1: true };
var JA_630 = { ...jaD45, id: "ja-630", model: "JA Solar JAM66D45-630/LB N-type bifacial", watts: 630, vocV: 48.9, vmpV: 40.7, iscA: 16.18, impA: 15.48 };
var JA_720 = {
  id: "ja-720",
  brand: "JA Solar",
  model: "JA Solar JAM66D46-720/LB N-type bifacial",
  watts: 720,
  vocV: 49,
  vmpV: 41.19,
  iscA: 18.59,
  impA: 17.48,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2384,
  widthMm: 1303,
  tier1: true
};
var IAN_660 = {
  id: "ian-660-144bc",
  brand: "IAN Solar",
  model: "IAN Solar IAN660-144BCDG 660 W N-type BC bifacial",
  watts: 660,
  vocV: 54.2,
  vmpV: 45.5,
  iscA: 15.18,
  impA: 14.51,
  tempCoeffVocPct: -0.22,
  tempCoeffPmaxPct: -0.26,
  maxSeriesFuseA: 30,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: false
};
var DATASHEET_PANELS_2026_12 = [JA_630, JA_720, IAN_660];
var SOURCES10 = {
  [JA_630.id]: "JA Solar datasheet JAM66D45 LB Global-EN-20241105A (PDF from Billy 2026-12-01)",
  [JA_720.id]: "JA Solar datasheet JAM66D46 LB Global-EN-20241112A (PDF from Billy 2026-12-01)",
  [IAN_660.id]: "IAN Solar datasheet IAN-144BC dual-glass 655\u2013685 W, ID202602001 (PDF from Billy 2026-12-01)"
};

// src/catalog/ph-warranty.ts
var PH_WARRANTY = {
  tcl: { status: "unknown" },
  "ae solar": { status: "unknown" },
  "trina solar": { status: "unknown" },
  "ja solar": { status: "unknown" },
  astronergy: { status: "unknown" },
  jinko: { status: "unknown" },
  "dah solar": { status: "unknown" }
};
var phWarrantyOf = (brand) => PH_WARRANTY[brand.toLowerCase()]?.status ?? "unknown";

// src/project.ts
var ENGINE_VERSION = "0.2.0";
function extraBatteryPayback(option, nightNeedKwh, lines) {
  if (option.batteryCount < 2) return void 0;
  const line = lines.find((l) => l.section === "battery" && l.itemId === option.battery.id);
  const unitPricePhp = line?.unitPricePhp ?? null;
  const r = nthBattery({
    surplusKwh: option.surplusKwh,
    unitKwh: option.battery.kwh,
    unitPricePhp: unitPricePhp ?? 0,
    nightNeedKwh,
    count: option.batteryCount,
    assumptions: option.assumptions
  });
  return {
    count: option.batteryCount,
    unitPricePhp,
    extraShiftedKwhPerDay: r.extraShiftedKwhPerDay,
    monthlySavingPhp: r.monthlySavingPhp,
    paybackYears: unitPricePhp == null ? null : r.paybackYears,
    verdict: unitPricePhp == null ? null : r.verdict
  };
}
var IDEAL_ROOF = ["A", "B"].map((x) => ({
  id: `ideal-roof-${x.toLowerCase()}`,
  name: `Ideal roof ${x} (bill only)`,
  type: "roof",
  direction: "S",
  orientationFactor: 1,
  maxPanels: 100,
  panelsPerRow: 8
}));
function billRecommendation(i) {
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  return sizeOptions({
    consumption,
    surfaces: IDEAL_ROOF,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    inverterPrices: inverterPrices(i.prices),
    avoidBrands: i.avoidBrands,
    perOption: i.perOption
  }).map((o) => ({
    label: o.label,
    targetOffset: o.targetOffset,
    panels: o.production.panels,
    kWp: o.production.kWp,
    batteryCount: o.batteryCount,
    cappedByInverter: o.limitedBySite
  }));
}
function withCompatibility(inverters, compat = []) {
  return inverters.map((inv) => {
    const extra = compat.filter((c) => c.inverterId === inv.id).map((c) => c.batteryId);
    if (!extra.length) return inv;
    return { ...inv, compatibleBatteryIds: [.../* @__PURE__ */ new Set([...inv.compatibleBatteryIds, ...extra])] };
  });
}
function chosenInverters(inverters, inverterId) {
  const one = inverterId ? inverters.find((x) => x.id === inverterId) : void 0;
  return one ? [one] : inverters;
}
function suitableInverters(inverters, supplyPhase, battery) {
  const cls = battery.nominalV <= 60 ? "LV" : "HV";
  return inverters.filter((x) => x.phase === supplyPhase && x.batteryClass === cls && batteryVoltageFits(x, battery));
}
function computeProject(input) {
  const preliminary = !!input.planWithoutSurfaces && !input.surfaces.some((s) => s.maxPanels > 0);
  const i = preliminary ? { ...input, surfaces: IDEAL_ROOF } : input;
  const a = i.assumptions;
  const consumption = consumptionFromMonthlyKwh(i.monthlyKwh, a);
  const options = sizeOptions({
    consumption,
    surfaces: i.surfaces,
    panel: i.panel,
    inverters: withCompatibility(chosenInverters(i.inverters, i.inverterId), i.compatibility),
    battery: i.battery,
    supplyPhase: i.supplyPhase,
    assumptions: a,
    inverterPrices: inverterPrices(i.prices),
    avoidBrands: i.avoidBrands,
    perOption: i.perOption,
    labels: i.labels
  });
  const result = options.map((option) => {
    const rows = option.arrays.flatMap((arr) => {
      const s = i.surfaces.find((x) => x.id === arr.surfaceId);
      return rowsFromArrays([arr], s?.panelsPerRow ?? 7);
    });
    const engineBom = buildBom({
      panel: option.panel,
      inverter: option.inverter,
      battery: option.battery,
      batteryCount: option.batteryCount,
      totalPanels: option.production.panels,
      strings: option.strings,
      rows,
      // The price for this option's panel count: a pallet price only from a full pallet.
      prices: pickPrices(i.prices, PRICE_GROUPS, { [option.panel.id]: option.production.panels }),
      assumptions: a
    });
    const lines = engineBom.lines.map((l) => {
      const e = i.bomEdits?.[`${option.label}:${l.itemId}`];
      if (!e) return l;
      return {
        ...l,
        qty: e.qty ?? l.qty,
        unitPricePhp: e.unitPricePhp !== void 0 ? e.unitPricePhp : l.unitPricePhp,
        source: "manual"
      };
    });
    const bom = totalBom([...lines, ...i.bomExtra?.[option.label] ?? []]);
    const sv = savings({
      productionKwhPerDay: option.production.dailyKwh,
      dayLoadKwh: consumption.dayKwh,
      nightLoadKwh: consumption.nightKwh,
      batteryKwh: option.batteryKwh,
      installedCostPhp: bom.totalPhp,
      assumptions: a
    });
    const extraBattery = extraBatteryPayback(option, consumption.nightKwh, bom.lines);
    return { option, bom, savings: sv, ...extraBattery ? { extraBattery } : {} };
  });
  return { consumption, options: result, engineVersion: ENGINE_VERSION, ...preliminary ? { preliminary } : {} };
}
var unitPrice = (prices, id) => prices.find((x) => x.itemId === id)?.unitPricePhp ?? null;
function recommendPanel(panels, prices) {
  const picked = pickPrices(prices);
  const score = (x) => {
    const p2 = unitPrice(picked, x.id);
    return [p2 == null ? 1 : 0, x.tier1 ? 0 : 1, p2 == null ? 0 : p2 / x.watts];
  };
  return [...panels].sort((a, b2) => cmp(score(a), score(b2)))[0];
}
var STANDARD_PANEL_WIDTH_MM = 1140;
var heatLoss = (p2) => Math.abs(p2.tempCoeffPmaxPct ?? -0.4);
function recommendPanelForJob(input, panels, phWarranty = () => "unknown") {
  if (!panels.length) return void 0;
  const avoid = (input.avoidBrands ?? []).map((b2) => b2.toLowerCase());
  const raw = panels.map((panel) => {
    let n2 = 0;
    let kWp = 0;
    try {
      const r = computeProject({ ...input, panel });
      const o = r.options[1] ?? r.options[r.options.length - 1];
      n2 = o?.option.production.panels ?? 0;
      kWp = o?.option.production.kWp ?? 0;
    } catch {
    }
    const pr = pickPrices(input.prices, PRICE_GROUPS, { [panel.id]: n2 }).find((x) => x.itemId === panel.id);
    const w = phWarranty(panel.brand);
    const eligibility = avoid.includes(panel.brand.toLowerCase()) || !panel.tier1 || w === "no" ? 2 : w === "yes" ? 0 : 1;
    return {
      panel,
      phWarranty: w,
      eligibility,
      panels: n2,
      kWp,
      unitPricePhp: pr?.unitPricePhp ?? null,
      supplier: pr?.supplier ?? null,
      ...pr?.minQty && n2 < pr.minQty ? { shortOfMinQty: pr.minQty } : {},
      phpPerW: pr ? pr.unitPricePhp / panel.watts : null
    };
  });
  const large = (p2) => p2.widthMm > STANDARD_PANEL_WIDTH_MM;
  const standard = raw.filter((x) => !large(x.panel));
  const maxKwp = Math.max(...(standard.length ? standard : raw).map((x) => x.kWp));
  const ranked = raw.map((x) => ({ ...x, largeFormat: large(x.panel), fitsRoof: x.kWp > 0 && x.kWp >= maxKwp * 0.95 })).sort(
    (a, b2) => cmp(
      [a.largeFormat ? 1 : 0, a.panel.specsUnverified ? 1 : 0, a.eligibility, a.fitsRoof ? 0 : 1, a.phpPerW == null ? 1 : 0, a.shortOfMinQty ? 1 : 0, -Math.round(a.kWp * 10), heatLoss(a.panel), a.phpPerW ?? 0],
      [b2.largeFormat ? 1 : 0, b2.panel.specsUnverified ? 1 : 0, b2.eligibility, b2.fitsRoof ? 0 : 1, b2.phpPerW == null ? 1 : 0, b2.shortOfMinQty ? 1 : 0, -Math.round(b2.kWp * 10), heatLoss(b2.panel), b2.phpPerW ?? 0]
    )
  );
  const best = ranked[0];
  const peso4 = (x) => `\u20B1${x.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
  const parts = [];
  parts.push(
    best.eligibility === 0 ? "Tier 1 with PH warranty support" : best.eligibility === 1 ? "Tier 1 (PH warranty support not confirmed yet)" : "No Tier 1 panel with PH warranty support is available: verify the brand"
  );
  parts.push(`the most power on this roof (${best.kWp.toFixed(2)} kWp)`);
  if (best.panel.tempCoeffPmaxPct != null) parts.push(`${Math.abs(best.panel.tempCoeffPmaxPct)}%/\xB0C power loss in the heat`);
  if (best.phpPerW != null) parts.push(`${peso4(best.unitPricePhp)} each for ${best.panels} panels (${peso4(best.phpPerW)}/W, ${best.supplier})`);
  else parts.push("no supplier price yet");
  const cheaperNoFit = ranked.filter((x) => !x.largeFormat && x.eligibility === best.eligibility && !x.fitsRoof && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  let reason = parts.join(", ") + ".";
  const cheaperFit = ranked.filter(
    (x) => x !== best && !x.largeFormat && x.eligibility === best.eligibility && x.fitsRoof && !x.shortOfMinQty && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW
  );
  if (cheaperFit.length)
    reason += ` Cheaper but not as good here: ${cheaperFit.map((x) => `${panelLabel(x.panel)} (${x.kWp.toFixed(2)} kWp${x.panel.tempCoeffPmaxPct != null ? `, ${Math.abs(x.panel.tempCoeffPmaxPct)}%/\xB0C` : ""}, ${peso4(x.phpPerW)}/W)`).join(", ")}.`;
  if (cheaperNoFit.length)
    reason += ` Cheaper per watt but less power on this roof: ${cheaperNoFit.map((x) => `${panelLabel(x.panel)} (${x.kWp.toFixed(1)} kWp vs ${best.kWp.toFixed(1)})`).join(", ")}.`;
  const pallet = ranked.filter((x) => x.eligibility === best.eligibility && x.fitsRoof && x.shortOfMinQty && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  if (pallet.length && !best.shortOfMinQty)
    reason += ` Cheaper only by the pallet, more than this job needs: ${pallet.map((x) => `${panelLabel(x.panel)} (${x.shortOfMinQty}+ pcs)`).join(", ")}.`;
  const bigger = ranked.filter((x) => x.largeFormat && !best.largeFormat && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  if (bigger.length)
    reason += ` Cheaper per watt but larger format, so not picked automatically (choose it and re-count the surface): ${bigger.map((x) => `${panelLabel(x.panel)} (${x.panel.lengthMm} \xD7 ${x.panel.widthMm} mm)`).join(", ")}.`;
  if (best.shortOfMinQty) reason += ` Only a price from ${best.shortOfMinQty} pcs exists: ask for the per-piece price.`;
  return { panel: best.panel, reason, ranked };
}
function batteryFit(battery, inverters, supplyPhase) {
  const fits = suitableInverters(inverters, supplyPhase, battery);
  if (fits.some((x) => x.compatibleBatteryIds.includes(battery.id))) return "pass";
  const brands = (battery.inverterBrandsListed ?? []).map((b2) => b2.toLowerCase());
  if (fits.some((x) => brands.includes(x.brand.toLowerCase()))) return "warn";
  return "fail";
}
var FIT_RANK = { pass: 0, warn: 1, fail: 2 };
function batteryLifetimeCycles(x) {
  return x.cycleLife != null && x.dodPct != null ? Math.round(x.cycleLife * x.dodPct / 100) : null;
}
function batteryOutdoorRated(x) {
  const n2 = Number(/IP(\d\d)/i.exec(x.ip ?? "")?.[1] ?? 0);
  return n2 >= 65;
}
function batteryScore(x, inverters, supplyPhase, prices) {
  const p2 = unitPrice(prices, x.id);
  const life = batteryLifetimeCycles(x);
  return [
    FIT_RANK[batteryFit(x, inverters, supplyPhase)],
    // Specs nobody has checked against the datasheet yet are never the first pick (2026-12-04).
    x.specsUnverified ? 1 : 0,
    p2 == null ? 1 : 0,
    x.knownBrand ? 0 : 1,
    life == null ? 1 : 0,
    -(life ?? 0),
    -(x.warrantyYears ?? 0),
    batteryOutdoorRated(x) ? 0 : 1,
    p2 == null ? 0 : p2 / x.kwh
  ];
}
function recommendBattery(batteries, inverters, supplyPhase, prices) {
  return rankBatteries(batteries, inverters, supplyPhase, prices)[0];
}
function rankBatteries(batteries, inverters, supplyPhase, prices) {
  return [...batteries].sort((a, b2) => cmp(batteryScore(a, inverters, supplyPhase, prices), batteryScore(b2, inverters, supplyPhase, prices)));
}
function batteryAlternatives(current, batteries, inverters, supplyPhase, prices) {
  const mine = FIT_RANK[batteryFit(current, inverters, supplyPhase)];
  return batteries.map((battery) => ({ battery, fit: batteryFit(battery, inverters, supplyPhase), unitPricePhp: unitPrice(prices, battery.id) })).filter((x) => x.fit !== "fail" && FIT_RANK[x.fit] < mine).sort((a, b2) => cmp(batteryScore(a.battery, inverters, supplyPhase, prices), batteryScore(b2.battery, inverters, supplyPhase, prices)));
}
function cmp(a, b2) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b2[i]) return a[i] - b2[i];
  return 0;
}
function inverterPrices(offers = []) {
  return Object.fromEntries(pickPrices(offers).map((p2) => [p2.itemId, p2.unitPricePhp]));
}
var TIER_OF = { Good: "cheapest", Better: "second", Best: "top", "Near-zero": "top" };
var HEADLINE = { cheapest: "Cheapest compatible", second: "2nd pick", top: "Top pick" };
function tierEquipment(input, catalog, choices = {}, phWarranty = () => "unknown") {
  const inv = withCompatibility(input.inverters, input.compatibility);
  const priced = pickPrices(input.prices);
  const price = (id) => unitPrice(priced, id);
  const ranked = rankBatteries(catalog.batteries, inv, input.supplyPhase, priced);
  const okBatteries = ranked.filter((b2) => batteryFit(b2, inv, input.supplyPhase) !== "fail" && price(b2.id) != null);
  const topBattery = choices.battery ?? ranked[0] ?? catalog.batteries[0];
  const secondBattery2 = runnerUps(okBatteries, topBattery, (b2) => b2.brand, 1)[0];
  const cheapBatteries = [...okBatteries].sort((x, y) => price(x.id) - price(y.id));
  const rec = choices.panelRecommendation ?? recommendPanelForJob({ ...input, battery: topBattery }, catalog.panels, phWarranty);
  const topPanel = choices.panel ?? rec?.panel ?? catalog.panels[0];
  const okPanels = (rec?.ranked ?? []).filter((x) => !x.largeFormat && x.eligibility < 2 && x.unitPricePhp != null && x.panels > 0);
  const secondPanel = runnerUps(okPanels, okPanels.find((x) => x.panel === topPanel), (x) => x.panel.brand, 1)[0]?.panel;
  const cheapPanels = okPanels.filter((x) => !x.shortOfMinQty).sort((x, y) => x.phpPerW - y.phpPerW).map((x) => x.panel);
  const uniq = (xs) => [...new Set(xs.filter((x) => x != null))];
  const passes = (label2, eq) => {
    try {
      const r = computeProject({ ...input, panel: eq.panel, battery: eq.battery, perOption: { [label2]: eq }, labels: [label2] });
      return !r.options[0].option.checks.some((c) => c.status === "fail");
    } catch {
      return false;
    }
  };
  const pick = (label2) => {
    const kind = TIER_OF[label2];
    const own = choices.perOption?.[label2] ?? {};
    const fixedPanel = own.panel ?? choices.panel;
    const fixedBattery = own.battery ?? choices.battery;
    const panels = fixedPanel ? [fixedPanel] : uniq(kind === "top" ? [topPanel] : kind === "second" ? [secondPanel, topPanel] : [...cheapPanels.slice(0, 3), topPanel]);
    const batteries = fixedBattery ? [fixedBattery] : uniq(kind === "top" ? [topBattery] : kind === "second" ? [secondBattery2, topBattery] : [...cheapBatteries.slice(0, 3), topBattery]);
    const rules = own.inverterId || input.inverterId ? ["top"] : kind === "top" ? ["top"] : [kind, "top"];
    const combos = panels.flatMap((p2, pi) => batteries.flatMap((b2, bi) => rules.map((r, ri) => ({ p: p2, b: b2, r, steps: pi + bi + ri })))).sort((x, y) => x.steps - y.steps).slice(0, 24);
    const eqOf = (c) => ({ panel: c.p, battery: c.b, inverterRule: c.r, ...own.inverterId ? { inverterId: own.inverterId } : {} });
    const chosen = combos.find((c) => passes(label2, eqOf(c))) ?? combos[0];
    const notes2 = [];
    const what = kind === "second" ? "2nd pick" : "cheapest";
    if (kind !== "top") {
      if (fixedPanel) notes2.push("panel is your pick");
      else if (chosen.p !== panels[0]) notes2.push(`panel is ${chosen.p === topPanel ? "the top pick" : "the next cheapest"}: the ${what} failed a safety check here`);
      else if (kind === "second" && !secondPanel) notes2.push("panel is the top pick: no other priced Tier 1 panel");
      if (fixedBattery) notes2.push("battery is your pick");
      else if (chosen.b !== batteries[0]) notes2.push(`battery is ${chosen.b === topBattery ? "the top pick" : "the next cheapest"}: the ${what} failed a safety check here`);
      else if (kind === "second" && !secondBattery2) notes2.push("battery is the top pick: no other compatible priced battery");
      if (own.inverterId || input.inverterId) notes2.push("inverter is your pick");
      else if (chosen.r !== rules[0]) notes2.push(`inverter is the top pick: the ${what} failed a safety check here`);
    } else {
      if (fixedPanel) notes2.push("panel is your pick");
      if (fixedBattery) notes2.push("battery is your pick");
      if (own.inverterId || input.inverterId) notes2.push("inverter is your pick");
    }
    return {
      label: label2,
      kind,
      panel: chosen.p,
      battery: chosen.b,
      inverterRule: chosen.r,
      ...own.inverterId ? { inverterId: own.inverterId } : {},
      headline: HEADLINE[kind],
      notes: notes2
    };
  };
  return Object.fromEntries(OPTION_LABELS.map((l) => [l, pick(l)]));
}
function perOptionOf(t) {
  const one = (x) => ({ panel: x.panel, battery: x.battery, inverterRule: x.inverterRule, ...x.inverterId ? { inverterId: x.inverterId } : {} });
  return Object.fromEntries(OPTION_LABELS.filter((l) => t[l]).map((l) => [l, one(t[l])]));
}

// src/persist.ts
var str = (x) => x === void 0 || x === null ? null : String(x);
var r13 = (x) => Math.round(x * 10) / 10;
var r25 = (x) => Math.round(x * 100) / 100;
function toDesignBundle(r, ctx) {
  return {
    client_id: ctx.clientId,
    site_id: ctx.siteId,
    engine_version: r.engineVersion,
    designs: r.options.map(({ option: o, bom, savings: savings2 }) => ({
      option_label: o.label,
      assumptions: o.assumptions,
      inverter_key: o.inverter.id,
      battery_key: o.batteryCount > 0 ? o.battery?.id ?? ctx.batteryId : null,
      battery_count: o.batteryCount,
      results: {
        consumption: r.consumption,
        production: o.production,
        offset: o.offset,
        surplusKwh: o.surplusKwh,
        batteryKwh: o.batteryKwh,
        batteryFillsOnAverageDay: o.batteryFillsOnAverageDay,
        night: o.night,
        socAt6pm: o.socAt6pm,
        brownout: o.brownout ?? null,
        nearZero: o.nearZero ?? null,
        limitedBySite: o.limitedBySite,
        unstrung: o.unstrung,
        savings: savings2,
        bomTotalPhp: bom.totalPhp,
        bomSectionTotals: bom.sectionTotals
      },
      arrays: o.arrays.filter((a) => a.panels > 0).map((a) => ({ surface_id: a.surfaceId, panel_key: (o.panel ?? ctx.panel).id, count: a.panels })),
      strings: o.strings.map((s) => ({
        surface_id: s.surfaceId,
        mppt: s.mppt,
        input: s.input,
        series_count: s.series,
        parallel_count: 1,
        voc: r13(stringVocCold(s.series, o.panel ?? ctx.panel, o.assumptions)),
        isc: r25((o.panel ?? ctx.panel).iscA)
      })),
      checks: o.checks.map((c) => ({ check_code: c.code, status: c.status, value: str(c.value), limit: str(c.limit), message: c.message })),
      bom_lines: bom.lines.map((l, i) => ({
        // The item whose price the line uses (e.g. 'battery-mccb-225' for the 'battery-mccb' line), so price
        // alerts and the cheaper-supplier check look up the supplier's own row for it.
        item_key: l.pricedItemId && ctx.knownItemIds(l.pricedItemId) ? l.pricedItemId : ctx.knownItemIds(l.itemId) ? l.itemId : null,
        description: l.description,
        section: l.section,
        qty: l.qty,
        unit_price: l.unitPricePhp,
        supplier_name: l.supplier,
        price_date: l.priceDate ?? null,
        source: l.source,
        sort_order: i
      }))
    }))
  };
}

// src/drawings/schematic.ts
function values(i) {
  const o = i.option;
  const inv = o.inverter;
  const strings = namedStrings(i);
  const mppts = [...new Set(strings.map((s) => s.mppt))];
  const hasBattery = !!i.battery && o.batteryCount > 0 && !!inv.batteryClass;
  const three = i.supplyPhase === "three" || inv.phase === "three";
  const ac = acProtection(inv);
  const bat = hasBattery ? i.battery : null;
  const bp = bat ? batteryProtection(inv, bat, o.batteryCount) : null;
  const perBatteryA = bp ? Math.min(bat.maxDischargeA ?? bp.currentA / o.batteryCount, bp.currentA) : 0;
  const maxVoc = Math.max(0, ...strings.map((s) => s.vocColdV));
  const egcAc = Math.max(8, egcMm2(ac.breakerA));
  const cur = inverterCurrents(inv);
  return {
    o,
    inv,
    strings,
    mppts,
    three,
    ac,
    bat,
    bp,
    perBatteryA,
    branchMm2: batteryCableFor(1.25 * perBatteryA).mm2,
    fuse: stringFuseA(i.panel),
    maxVoc,
    dcSpdV: dcSpdClassV(maxVoc),
    egcAc,
    egcBat: bp ? egcMm2(bp.mccbA) : 0,
    poles: three ? "4P" : "2P",
    volts: three ? "400/230 V" : "230 V",
    cond: three ? "3L + N" : "L + N",
    ...transferSwitch(ac, o.assumptions),
    rccbA: rccbRatingA(ac),
    backupKw: backupLoadKwOf(o.assumptions),
    du: utilityShort(o.assumptions),
    /** DC breaker voltage: 80 V for a 48 V battery, 125 % of nominal above that. */
    mccbV: bat ? bat.nominalV <= 60 ? 80 : Math.ceil(1.25 * bat.nominalV / 10) * 10 : 0,
    acKnown: cur.maxAcOutputA != null || cur.maxAcInputA != null,
    batKnown: cur.maxBatteryCurrentA != null
  };
}
function boxes(i, v) {
  const { ac, bp, bat, poles } = v;
  const n2 = v.strings.length;
  const isc = i.panel.iscA;
  const acWire = `THHN ${mm2(ac.mm2)} (${v.cond}) + ${mm2(v.egcAc)} green`;
  const acWhy = `${n1(ac.currentA)} A max inverter AC current \xD7 1.25 = ${n1(ac.needA)} A${v.acKnown ? "" : " (estimated from the kW, datasheet current missing)"}`;
  const spdAc = `Type 2, ${poles}, 275 V, 40 kA`;
  const out = [];
  out.push({
    id: "pv",
    title: "PV disconnect box (DC)",
    devices: [
      {
        item: "String fuse, gPV with holder",
        rating: v.fuse ? `${v.fuse} A, 1000 V DC` : "No standard size fits, check the panel datasheet",
        qty: `${2 * n2} (+ and \u2212 of ${n2} string${n2 === 1 ? "" : "s"})`,
        wire: `PV1-F ${mm2(PV_CABLE_MM2)}`,
        why: `1.56 \xD7 ${isc} A Isc = ${n1(1.56 * isc)} A${i.panel.maxSeriesFuseA ? `, panel allows up to ${i.panel.maxSeriesFuseA} A` : ""}`
      },
      { item: "DC isolator, lockable", rating: "\u2265 32 A, \u2265 1000 V DC, 2-pole", qty: `${n2} (1 per string)`, why: "Isolates each string before work on the inverter" },
      {
        item: "DC surge protector (SPD)",
        rating: `Type 2, ${v.dcSpdV} V DC, 40 kA`,
        qty: `${v.mppts.length} (1 per MPPT)`,
        wire: "Earth lead under 0.5 m",
        why: `1.2 \xD7 ${n0(v.maxVoc)} V cold string voltage = ${n0(1.2 * v.maxVoc)} V`
      }
    ]
  });
  if (bp && bat) {
    const nb = v.o.batteryCount;
    const need2 = `${n0(bp.currentA)} A \xD7 1.25 = ${n0(bp.needA)} A${v.batKnown ? "" : " (estimated from the kW, datasheet current missing)"}`;
    out.push({
      id: "battery",
      title: "Battery protection (DC)",
      devices: [
        { item: "Battery breaker, DC MCCB", rating: `2P ${bp.mccbA} A, \u2265 ${v.mccbV} V DC, lockable`, qty: "1", wire: `${mm2(bp.mm2)} flexible copper, under 2 m`, why: need2 },
        ...nb > 1 ? [{ item: "Busbar pair, covered", rating: `\u2265 ${Math.max(400, bp.mccbA)} A`, qty: "1 set", why: `${nb} batteries in parallel` }] : [],
        {
          item: "Battery fuse, Class T with holder",
          rating: `${bp.fuseA} A`,
          qty: `${nb} (1 per battery, on +)`,
          wire: `${mm2(v.branchMm2)} per battery${nb > 1 ? ", equal lengths" : ""}`,
          why: `${n0(v.perBatteryA)} A per battery \xD7 1.25 = ${n0(1.25 * v.perBatteryA)} A`
        }
      ]
    });
  }
  out.push(
    {
      id: "solarAc",
      title: "Solar AC panel (new)",
      devices: [
        { item: "Load-out breaker, MCB", rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: "1", wire: acWire, why: acWhy },
        {
          item: v.ats ? "Automatic transfer switch (ATS)" : "Changeover switch I-0-II",
          rating: v.ats ? `${poles} ${v.ratingA} A, ${v.three ? 400 : 230} V 60 Hz, break-before-make, manual handle` : `${poles} ${v.ratingA} A, break-before-make`,
          qty: "1",
          wire: acWire,
          why: `${v.ats ? "Normal = inverter, reserve = grid." : "I = inverter, II = grid direct."} At least the ${ac.breakerA} A breaker${(ac.passThroughA ?? 0) > ac.breakerA ? ` and the ${ac.passThroughA} A pass-through` : ""}`
        },
        { item: "AC surge protector (SPD)", rating: spdAc, qty: "1", wire: "Earth lead under 0.5 m", why: "On the inverter grid line" }
      ]
    },
    {
      id: "main",
      title: "Main panel (existing)",
      devices: [
        { item: "Main breaker", rating: `Existing, must be \u2265 ${ac.breakerA} A`, qty: "confirm on site", why: "It carries the house load plus the solar feed" },
        { item: "Solar feed breaker, MCB", rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: "1", wire: acWire, why: acWhy },
        { item: "Bypass feed breaker, MCB", rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: "1", wire: acWire, why: `Feeds ${v.ats ? "the ATS reserve side" : "changeover position II"}, same circuit size` }
      ]
    },
    {
      id: "backup",
      title: "Essential-loads panel",
      devices: [
        { item: "RCCB", rating: `${poles} ${v.rccbA} A, 30 mA, type A`, qty: "1", wire: acWire, why: `At least the ${ac.breakerA} A breaker feeding it` },
        { item: "AC surge protector (SPD)", rating: spdAc, qty: "1", wire: "Earth lead under 0.5 m", why: "Protects the backed-up circuits" },
        {
          item: "Branch breakers, MCB",
          rating: "20 A or 30 A per circuit",
          qty: "1 per circuit",
          wire: `THHN ${mm2(3.5)} for 20 A, ${mm2(5.5)} for 30 A`,
          why: `Essential loads up to ${v.backupKw} kW together`
        }
      ]
    },
    {
      id: "earth",
      title: "Earthing",
      devices: [
        { item: "Ground rods, copper-bonded", rating: "16 mm \xD7 2.4 m", qty: "3, at least 2.4 m apart", wire: `Bare copper ${mm2(22)}`, why: "Target under 5 \u03A9, tied to the existing service earth" },
        { item: "Green wire, PV and AC", rating: mm2(v.egcAc), qty: "panels, boxes, inverter", why: `For a ${ac.breakerA} A breaker (PEC Table 2.50.6.13)` },
        ...bp ? [{ item: "Green wire, battery", rating: mm2(v.egcBat), qty: "battery cases and DC breaker", why: `For a ${bp.mccbA} A breaker (PEC Table 2.50.6.13)` }] : []
      ]
    }
  );
  return out;
}
function holdPoints(i, v) {
  const { ac, bp, bat, inv } = v;
  return [
    `Measure the ${v.du} service first: ${v.three ? "confirm phase-to-phase and phase-to-neutral voltage" : "it may be line + neutral, or two hot lines (L1 and L2) with no grounded neutral"}. Tell the PEE before wiring neutral or earth.`,
    `Existing main breaker at least ${ac.breakerA} A, and the busbar able to take the solar feed-back current.`,
    "Check in the inverter manual that it bonds neutral to earth during a brownout. If not, add the external N\u2013PE relay so the RCCB can trip.",
    ...bp ? [bat.shortCircuitA == null ? `Battery short-circuit current is not on file: ask the supplier, the ${bp.mccbA} A DC breaker must be able to interrupt it.` : `DC breaker and fuses must interrupt at least ${n0(bat.shortCircuitA)} A (battery short-circuit current).`] : [],
    ...!v.acKnown || bp && !v.batKnown ? ["Some inverter currents are estimated from its kW. Enter the datasheet currents before buying breakers."] : [],
    ...ac.breakerA < ac.needA - 1e-9 ? [`The circuit needs ${n1(ac.needA)} A, above the largest ${ac.breakerA} A MCB on file. Use an MCCB sized by the PEE.`] : [],
    ...inv.specsUnverified ? [`${inv.model}: specs not yet verified against the datasheet.`] : [],
    "Wire sizes are before derating for heat and conduit fill. The PEE confirms them for the actual run."
  ];
}
var W = 138;
var NAVY = "#12355b";
var DC = COLORS.pos;
var AC = COLORS.ac;
var T = 3;
var LEAD = 1.28;
function panelBox(s, heads, x, y, w, h, title, color = NAVY) {
  s.rect(x, y, w, h, { fill: "#f8fafc", stroke: color, width: 0.45 }, 1.5);
  heads.rect(x, y, w, 6, { fill: color, stroke: color, width: 0.45 }, 1.5);
  heads.text(x + w / 2, y + 4.3, title, { size: 3.2, anchor: "middle", weight: "bold", fill: "#fff" });
}
var wire = (color) => ({ stroke: color, width: 0.7 });
function label(s, x, y, w, head, rest) {
  const hl = wrap(head, w, T * 1.08);
  s.lines(x, y, hl, { size: T, weight: "bold" }, LEAD);
  const rl = rest.flatMap((r) => wrap(r, w, T));
  return s.lines(x, y + hl.length * T * LEAD, rl, { size: T, fill: "#333" }, LEAD);
}
function breaker(s, x, y) {
  s.rect(x - 2.4, y, 4.8, 8, { fill: "#fff", stroke: "#111", width: 0.4 }, 0.6);
  s.line(x, y, x, y + 2, { width: 0.45 });
  s.line(x, y + 6, x, y + 8, { width: 0.45 });
  s.line(x, y + 6, x - 1.6, y + 2.4, { width: 0.5 });
  s.circle(x, y + 2, 0.45, { fill: "#111" });
  s.circle(x, y + 6, 0.45, { fill: "#111" });
}
function fuseSym(s, x, y) {
  s.rect(x - 1.5, y, 3, 8, { fill: "#fff", stroke: "#111", width: 0.4 });
  s.line(x, y, x, y + 8, { width: 0.45 });
}
function spdSym(s, x, y, color) {
  s.line(x, y + 1, x + 5, y + 1, wire(color));
  s.circle(x, y + 1, 0.7, { fill: color, stroke: color });
  s.line(x + 5, y + 1, x + 5, y + 2, wire(color));
  s.rect(x + 3.4, y + 2, 3.2, 4.6, { fill: "#fff", stroke: "#111", width: 0.4 });
  s.line(x + 4, y + 5.8, x + 6, y + 2.8, { width: 0.4 });
  s.earth(x + 5, y + 6.6, COLORS.earth);
}
function arrow(s, x, y, color, up = false) {
  const d = up ? 1 : -1;
  s.path([[x - 1.1, y + d * 1.8], [x, y], [x + 1.1, y + d * 1.8]], wire(color));
}
function diagram(i, v, title, subtitle, blocking) {
  const s = new Svg();
  const heads = new Svg();
  const { ac, bp, bat, inv, poles } = v;
  let y = 6;
  s.text(W / 2, y, title, { size: 5.4, anchor: "middle", weight: "bold", fill: NAVY });
  y = s.lines(W / 2, y + 5, wrap(subtitle, W - 6, T), { size: T, anchor: "middle", fill: "#333" }, LEAD);
  if (blocking.length) {
    s.rect(3, y - 1.5, W - 6, 6, { fill: "#fdecea", stroke: COLORS.disclaimer, width: 0.4 }, 1);
    s.text(W / 2, y + 2.6, `DO NOT INSTALL: ${blocking.length} red safety check${blocking.length > 1 ? "s" : ""} open`, { size: 3.2, anchor: "middle", weight: "bold", fill: COLORS.disclaimer });
    y += 7;
  }
  const cols = v.mppts.length <= 3 ? v.mppts.map((m) => ({ title: `Solar panels \xB7 MPPT ${m}`, strings: v.strings.filter((x) => x.mppt === m), mppt: m })) : [{ title: `Solar panels \xB7 ${v.mppts.length} MPPTs`, strings: v.strings, mppt: 1 }];
  const gap = 4;
  const cw = (W - 6 - gap * (cols.length - 1)) / Math.max(1, cols.length);
  const cx = (k) => 3 + k * (cw + gap);
  const stringText = (st) => cw < 50 ? [
    `${st.name} \xB7 ${st.series} in series`,
    ...wrap(st.surfaceName, cw - 4, T),
    `${n0(st.vmpStcV)} V, max ${n0(st.vocColdV)} V`,
    `${i.panel.impA} A`
  ] : [
    ...wrap(`${st.name} \xB7 ${st.series} in series \xB7 ${st.surfaceName}`, cw - 4, T),
    ...wrap(`${n0(st.vmpStcV)} V, max ${n0(st.vocColdV)} V \xB7 ${i.panel.impA} A`, cw - 4, T)
  ];
  const heights = cols.map((c) => 8 + c.strings.reduce((h, st) => h + stringText(st).length * T * LEAD + 6.6, 0));
  const pvH = Math.max(14, ...heights);
  cols.forEach((c, k) => {
    const x = cx(k);
    const col = mpptColor(c.mppt);
    panelBox(s, heads, x, y, cw, pvH, c.title, col.stroke);
    let ty = y + 10;
    for (const st of c.strings) {
      const ls = stringText(st);
      ls.forEach((l, j) => s.text(x + 2, ty + j * T * LEAD, l, { size: T, weight: j === 0 ? "bold" : "normal" }));
      ty += ls.length * T * LEAD - 1.6;
      const pw = Math.min(4, (cw - 4) / st.series);
      for (let p2 = 0; p2 < st.series; p2++) s.rect(x + 2 + p2 * pw, ty, pw * 0.86, 4.2, { fill: mpptColor(st.mppt).fill, stroke: mpptColor(st.mppt).stroke, width: 0.25 });
      ty += 8.2;
    }
  });
  const pvBottom = y + pvH;
  y = pvBottom + 9;
  const boxTop = y;
  const lx = (k) => cx(k) + 6;
  const lw = cw - 13;
  const pcs = (n2) => `${n2} pc${n2 === 1 ? "" : "s"}`;
  const mpptsOf = (c) => new Set(c.strings.map((x) => x.mppt)).size;
  const rows = [
    { h: 0, draw: fuseSym, head: v.fuse ? `Fuse ${v.fuse} A gPV` : "Fuse: check panel", rest: (c) => [`${pcs(2 * c.strings.length)}: + and \u2212 of each string`, "1000 V DC"] },
    { h: 0, draw: breaker, head: "Isolator \u2265 32 A", rest: (c) => [`${pcs(c.strings.length)}: 1 per string`, "1000 V DC"] }
  ];
  const lines = (head, rest, w) => wrap(head, w, T * 1.08).length + rest.flatMap((r) => wrap(r, w, T)).length;
  rows.forEach((r) => r.h = Math.max(11, ...cols.map((c) => lines(r.head, r.rest(c), lw) * T * LEAD + 3)));
  const spdHead = `SPD Type 2, ${v.dcSpdV} V DC`;
  const spdRest = (c) => [`${pcs(mpptsOf(c))}: 1 per MPPT`, "40 kA"];
  const spdH = Math.max(13, ...cols.map((c) => lines(spdHead, spdRest(c), lw - 5) * T * LEAD + 3));
  const boxH = 9 + rows.reduce((h, r) => h + r.h, 0) + spdH;
  panelBox(s, heads, 1, boxTop, W - 2, boxH, "PV DISCONNECT BOX (DC)");
  const invTop = boxTop + boxH + 10;
  cols.forEach((c, k) => {
    const x = lx(k);
    const pairs = `${c.strings.length} pair${c.strings.length === 1 ? "" : "s"} PV1-F ${mm2(PV_CABLE_MM2)}`;
    s.line(x, pvBottom, x, invTop, wire(DC));
    arrow(s, x, boxTop, DC);
    arrow(s, x, invTop, DC);
    s.text(x + 2.5, pvBottom + 5.6, pairs, { size: T, fill: DC, weight: "bold" });
    s.text(x + 2.5, boxTop + boxH + 6, pairs, { size: T, fill: DC, weight: "bold" });
    let ry = boxTop + 9;
    for (const r of rows) {
      r.draw(s, x, ry);
      label(s, x + 4.5, ry + 2.8, lw, r.head, r.rest(c));
      ry += r.h;
    }
    spdSym(s, x, ry, DC);
    label(s, x + 9.5, ry + 2.8, lw - 5, spdHead, spdRest(c));
  });
  y = invTop;
  const invName = wrap(`${inv.model}`, W - 12, 4);
  const invH = 16.5 + invName.length * 4 * LEAD;
  s.rect(1, y, W - 2, invH, { fill: "#fff8e1", stroke: "#8d6e00", width: 0.6 }, 1.5);
  const inputs = (ss) => new Set(ss.map((x) => `${x.mppt}.${x.input}`)).size;
  cols.forEach((c, k) => s.text(lx(k) + 2, y + 3.8, `${v.mppts.length <= 3 ? `PV ${c.mppt}` : "PV"} \xB7 ${inputs(c.strings)} input${inputs(c.strings) === 1 ? "" : "s"}`, { size: T, weight: "bold", fill: DC }));
  s.lines(W / 2, y + 9.4, invName, { size: 4, anchor: "middle", weight: "bold" }, LEAD);
  s.text(W / 2, y + 9 + invName.length * 4 * LEAD, `${inv.acKw} kW hybrid inverter \xB7 ${v.three ? "three-phase" : "single-phase"} ${v.volts}`, { size: T, anchor: "middle" });
  const invBottom = y + invH;
  const gx = 13;
  const bx = 56;
  const dx = 103;
  s.text(gx + 2, invBottom - 1.6, "GRID", { size: T, weight: "bold", fill: AC });
  s.text(bx + 2, invBottom - 1.6, "BACK-UP (LOAD)", { size: T, weight: "bold", fill: AC });
  if (bp) s.text(dx + 2, invBottom - 1.6, "BATTERY", { size: T, weight: "bold", fill: DC });
  s.earth(133, invBottom, COLORS.earth);
  const top = invBottom + 11;
  const acText = `${mm2(ac.mm2)} ${v.cond}`;
  const sH = 47;
  panelBox(s, heads, 6, top, 85, sH, "SOLAR AC PANEL (new)", AC);
  const mainTop = top + sH + 11;
  const mcbY = mainTop + 9;
  s.line(gx, invBottom, gx, mcbY, wire(AC));
  s.text(gx + 2, invBottom + 6.4, acText, { size: T, fill: AC, weight: "bold" });
  spdSym(s, gx, top + 10, AC);
  label(s, gx + 9.5, top + 12.8, 26, "SPD Type 2", [`${poles} 275 V`, "40 kA"]);
  s.line(bx, invBottom, bx, top + 28, wire(AC));
  s.text(bx + 2, invBottom + 6.4, acText, { size: T, fill: AC, weight: "bold" });
  breaker(s, bx, top + 9);
  label(s, bx + 4.5, top + 11.8, 30, "Load-out MCB", [`${poles} ${ac.breakerA} A, 10 kA`]);
  s.text(bx + 2, top + 25.6, v.ats ? "NORMAL" : "I", { size: v.ats ? T : 3.4, weight: "bold" });
  s.box(47, top + 28, 42, 14, v.ats ? ["ATS (AUTOMATIC)", `${poles} ${v.ratingA} A`, "inverter first, else grid"] : ["CHANGEOVER I-0-II", `${poles} ${v.ratingA} A`, "I inverter \xB7 II grid"], { stroke: "#111", width: 0.45 }, T);
  const px = 35;
  const mH = 45;
  panelBox(s, heads, 6, mainTop, 47, mH, "MAIN PANEL (existing)", "#455a64");
  s.path([[px, mcbY], [px, top + 35], [47, top + 35]], wire(AC));
  s.text(v.ats ? 45.5 : px + 5, top + 34, v.ats ? "RESERVE" : "II", { size: v.ats ? T : 3.4, weight: "bold", ...v.ats ? { anchor: "end" } : {} });
  s.text(gx + 2, mainTop - 3.6, "to inverter", { size: T, fill: AC });
  s.text(px - 1.5, top + (v.ats ? 40 : 33), "bypass", { size: T, fill: AC, anchor: "end" });
  breaker(s, gx, mcbY);
  label(s, gx + 4, mcbY + 2.8, 17, "Solar", [`${poles} ${ac.breakerA} A`]);
  breaker(s, px, mcbY);
  label(s, px + 3.4, mcbY + 2.8, 13, "Bypass", [`${poles} ${ac.breakerA} A`]);
  const bus = mcbY + 12;
  s.line(gx, mcbY + 8, gx, bus, wire(AC));
  s.line(px, mcbY + 8, px, bus, wire(AC));
  s.line(9, bus, 50, bus, { stroke: "#111", width: 1.1 });
  s.text(49.5, bus + 4, "to other house loads", { size: T, anchor: "end", fill: "#333" });
  breaker(s, gx, bus + 4);
  s.line(gx, bus, gx, bus + 4, wire("#111"));
  label(s, gx + 4, bus + 9, 34, "Main breaker", [`existing, \u2265 ${ac.breakerA} A`, "N\u2013E bond here"]);
  const mainBottom = mainTop + mH;
  const ox = 62;
  panelBox(s, heads, 56, mainTop, 35, mH, "ESSENTIAL LOADS", AC);
  s.line(ox, top + 42, ox, mainTop + 35, wire(AC));
  s.text(ox + 2, mainTop - 3.6, acText, { size: T, fill: AC, weight: "bold" });
  breaker(s, ox, mainTop + 9);
  label(s, ox + 4, mainTop + 11.8, 24, `RCCB ${poles} ${v.rccbA} A`, ["30 mA, type A"]);
  spdSym(s, ox, mainTop + 20, AC);
  label(s, ox + 9.5, mainTop + 22.8, 19, "SPD Type 2", [`${poles} 275 V`]);
  s.line(58, mainTop + 35, 89, mainTop + 35, { stroke: "#111", width: 1.1 });
  s.lines(73.5, mainTop + 39, ["Branch MCB 20/30 A", `total \u2264 ${v.backupKw} kW`], { size: T, anchor: "middle" }, LEAD);
  const meterTop = mainBottom + 11;
  s.line(gx, bus + 12, gx, meterTop, wire("#111"));
  s.circle(gx, mainBottom + 5, 2, { stroke: COLORS.comms, width: 0.5 });
  s.text(gx + 3.5, mainBottom + 6.2, "CT clamp of the inverter meter", { size: T, fill: COLORS.comms });
  s.path([[gx - 2, mainBottom + 5], [3.4, mainBottom + 5], [3.4, invBottom]], { stroke: COLORS.comms, dash: "1.4 0.9", width: 0.45 });
  s.rect(6, meterTop, 85, 11, { fill: "#eceff1", stroke: "#455a64", width: 0.45 }, 1.5);
  s.text(48.5, meterTop + 4.6, `kWh METER \u2192 ${v.du} GRID`, { size: 3.2, anchor: "middle", weight: "bold" });
  s.text(48.5, meterTop + 8.8, `net meter (two-way) \xB7 ${v.volts} 60 Hz`, { size: T, anchor: "middle" });
  let bottom = meterTop + 11;
  const Bx = 95;
  const Bw = W - 1 - Bx;
  let by = top;
  if (bp && bat) {
    const nb = v.o.batteryCount;
    const bLines = wrap(`${nb} \xD7 ${bat.model}`, Bw - 4, T * 1.08);
    const h = nb > 1 ? 54 : 40;
    panelBox(s, heads, Bx, top, Bw, h, "BATTERY (DC)", DC);
    s.line(dx, invBottom, dx, top + h + 9, wire(DC));
    s.text(dx + 2, invBottom + 6.4, `${mm2(bp.mm2)} + / \u2212`, { size: T, fill: DC, weight: "bold" });
    breaker(s, dx, top + 9);
    let ly2 = label(s, dx + 4, top + 11.8, 28, "DC breaker", [`2P ${bp.mccbA} A`, `\u2265 ${v.mccbV} V DC`]);
    if (nb > 1) {
      s.line(Bx + 3, ly2 + 1, Bx + Bw - 3, ly2 + 1, { stroke: DC, width: 1.3 });
      s.text(dx + 4, ly2 + 5.4, `Busbar \u2265 ${Math.max(400, bp.mccbA)} A`, { size: T });
      ly2 += 9;
    }
    fuseSym(s, dx, ly2);
    label(s, dx + 4, ly2 + 2.8, 28, `Class T ${bp.fuseA} A`, [`${pcs(nb)}: 1 per battery`, `${mm2(v.branchMm2)} cable`]);
    by = top + h + 9;
    const bh = 14 + bLines.length * T * LEAD;
    s.rect(Bx, by, Bw, bh, { fill: "#eef3fb", stroke: NAVY, width: 0.45 }, 1.5);
    s.lines(Bx + Bw / 2, by + 4.8, bLines, { size: T, anchor: "middle", weight: "bold" }, LEAD);
    s.lines(Bx + Bw / 2, by + 4.8 + bLines.length * T * LEAD, [`${n1(nb * bat.kwh)} kWh \xB7 ${bat.nominalV} V`, "BMS cable to inverter"], { size: T, anchor: "middle" }, LEAD);
    by += bh + 6;
  } else {
    s.rect(Bx, top, Bw, 14, { fill: "#fff", stroke: "#999", dash: "1.5 1", width: 0.4 }, 1.5);
    s.lines(Bx + Bw / 2, top + 6, ["No battery in", "this option"], { size: T, anchor: "middle", fill: "#555" }, LEAD);
    by = top + 20;
  }
  const eLines = [
    "Green wire:",
    `PV and AC ${mm2(v.egcAc)}`,
    ...bp ? [`battery ${mm2(v.egcBat)}`] : [],
    "Main earth bar to 3",
    "rods 16 mm \xD7 2.4 m,",
    `bare copper ${mm2(22)},`,
    "under 5 \u03A9"
  ];
  const eh = 9 + eLines.length * T * LEAD;
  panelBox(s, heads, Bx, by, Bw, eh, "EARTHING", COLORS.earth);
  s.lines(Bx + 2.5, by + 10, eLines, { size: T }, LEAD);
  bottom = Math.max(bottom, by + eh);
  const ly = bottom + 6;
  [
    [DC, "DC"],
    [AC, "AC"],
    [COLORS.earth, "Earth"],
    [COLORS.comms, "Metering"]
  ].forEach(([c, t], k) => {
    s.line(18 + k * 28, ly - 1, 25 + k * 28, ly - 1, { stroke: c, width: 0.9, ...t === "Metering" ? { dash: "1.4 0.9" } : {} });
    s.text(27 + k * 28, ly, t, { size: T });
  });
  const end = s.lines(W / 2, ly + 5.5, wrap(PEE_DISCLAIMER, W - 8, T), { size: T, anchor: "middle", weight: "bold", fill: COLORS.disclaimer }, LEAD);
  const H = Math.ceil(end);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${s.toString()}${heads.toString()}</svg>`;
}
function atsDiagram(v) {
  const s = new Svg();
  const heads = new Svg();
  const { ac, poles } = v;
  const wires = v.three ? [{ t: "L1", c: "#c62828" }, { t: "L2", c: "#b28704" }, { t: "L3", c: "#1565c0" }, { t: "N", c: "#616161" }] : [{ t: "L", c: "#c62828" }, { t: "N", c: "#616161" }];
  const step = v.three ? 7 : 12;
  const x1 = 35;
  const x2 = 103;
  const xl = W / 2;
  const at = (c, k) => c + (k - (wires.length - 1) / 2) * step;
  const src = (cx, t, sub, color) => {
    panelBox(s, heads, cx - 32, 11, 64, 13, t, color);
    s.text(cx, 21.2, sub, { size: T, anchor: "middle" });
  };
  s.text(W / 2, 6, `ATS wiring detail \xB7 ${poles} ${v.ratingA} A`, { size: 5, anchor: "middle", weight: "bold", fill: NAVY });
  src(x1, "INVERTER BACK-UP (LOAD) PORT", "on normal days and in brownouts", AC);
  src(x2, "MAIN PANEL (GRID)", `${v.du}, used when the inverter is off`, "#455a64");
  const mcbY = 34;
  const atsY = 62;
  for (const [cx, name2] of [[x1, "Load-out MCB"], [x2, "Bypass MCB"]]) {
    wires.forEach((w, k) => s.line(at(cx, k), 24, at(cx, k), atsY, wire(w.c)));
    s.rect(at(cx, 0) - 3, mcbY, (wires.length - 1) * step + 6, 11, { fill: "#fff", stroke: "#111", width: 0.45 }, 0.8);
    s.lines(cx, mcbY + 4.8, v.three ? [name2, `${poles} ${ac.breakerA} A`] : [`${ac.breakerA} A`, poles], { size: v.three ? 2.7 : T, anchor: "middle", weight: "bold" }, LEAD);
    if (!v.three) s.text(at(cx, 1) + 5, mcbY + 6.6, name2, { size: T });
    s.text(at(cx, wires.length - 1) + 2, 53, `${mm2(ac.mm2)} THHN`, { size: T, fill: AC, weight: "bold" });
  }
  const atsH = 44;
  s.rect(3, atsY, W - 6, atsH, { fill: "#f8fafc", stroke: NAVY, width: 0.7 }, 1.5);
  const term = (x, y2, t, c, below) => {
    s.circle(x, y2, 1.5, { fill: "#fff", stroke: c, width: 0.7 });
    s.text(x, below ? y2 + 5.4 : y2 - 2.8, t, { size: T, anchor: "middle", weight: "bold", fill: c });
  };
  const inY = atsY + 4;
  const outY = atsY + atsH - 4;
  wires.forEach((w, k) => {
    for (const cx of [x1, x2]) {
      s.line(at(cx, k), atsY, at(cx, k), inY, wire(w.c));
      term(at(cx, k), inY, w.t, w.c, true);
    }
    s.line(at(xl, k), outY, at(xl, k), outY + 12, wire(w.c));
    term(at(xl, k), outY, w.t, w.c, false);
  });
  s.text(x1, inY + 11, "NORMAL (source 1)", { size: 3.2, anchor: "middle", weight: "bold", fill: AC });
  s.text(x2, inY + 11, "RESERVE (source 2)", { size: 3.2, anchor: "middle", weight: "bold", fill: "#455a64" });
  const cy = inY + 15;
  s.circle(xl - 12, cy, 0.9, { fill: "#111" });
  s.circle(xl + 12, cy, 0.9, { stroke: "#111", width: 0.5 });
  s.circle(xl, cy + 8, 0.9, { fill: "#111" });
  s.line(xl, cy + 8, xl - 12, cy, { width: 0.9 });
  s.line(xl, cy + 8, xl + 12, cy, { width: 0.5, dash: "1.3 1" });
  s.text(5.5, cy + 10, "all poles move together,", { size: T, fill: "#333" });
  s.text(5.5, cy + 14, "never both sources at once", { size: T, fill: "#333" });
  s.text(W - 5.5, cy + 10, "AUTO / MANUAL selector", { size: T, fill: "#333", anchor: "end" });
  s.text(W - 5.5, cy + 14, "handle for hand operation", { size: T, fill: "#333", anchor: "end" });
  s.text(at(xl, wires.length - 1) + 5, outY + 1, "LOAD", { size: 3.2, weight: "bold", fill: NAVY });
  const ly = atsY + atsH + 8;
  s.text(at(xl, wires.length - 1) + 3, ly - 2.4, `${mm2(ac.mm2)} THHN`, { size: T, fill: AC, weight: "bold" });
  panelBox(s, heads, xl - 34, ly, 68, 15, "ESSENTIAL-LOADS PANEL", AC);
  s.text(xl, ly + 11, `RCCB ${poles} ${v.rccbA} A, 30 mA, type A`, { size: T, anchor: "middle", weight: "bold" });
  s.path([[x1 - 32, 20], [1.2, 20], [1.2, ly + 11], [xl - 34, ly + 11]], { stroke: COLORS.earth, width: 0.8 });
  s.earth(x2 + 26, 24, COLORS.earth);
  s.text(3, ly + 9, `green ${mm2(v.egcAc)}`, { size: T, fill: COLORS.earth, weight: "bold" });
  const y = s.lines(W / 2, ly + 21, [
    "Green (earth) wire is never switched. It bypasses the ATS.",
    ...v.three ? [] : ["If the service is two hot lines, read N as L2 and ask the PEE about earthing."],
    "Terminal names and positions differ by brand: follow the ATS manual."
  ], { size: T, anchor: "middle" }, LEAD);
  const end = s.lines(W / 2, y + 1.5, wrap(PEE_DISCLAIMER, W - 8, T), { size: T, anchor: "middle", weight: "bold", fill: COLORS.disclaimer }, LEAD);
  const H = Math.ceil(end);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="ATS wiring detail" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${s.toString()}${heads.toString()}</svg>`;
}
var atsNotes = (v) => [
  "Normal day and brownout: the loads stay on the inverter. The inverter does the brownout backup itself, so the ATS does not move.",
  `Inverter off or faulty: the ATS moves the loads to ${v.du} when the grid is there, then goes back when the inverter output returns.`,
  "Expect a short blink when it transfers. Check the transfer time on the ATS datasheet for computers and CCTV.",
  "Buy one marked for 60 Hz and for this current, with electrical and mechanical interlock.",
  "It has no overload protection of its own: keep the load-out and bypass breakers on both inputs.",
  "For service, set it to MANUAL and lock both breakers off. The ATS is not a safety isolator."
];
function schematic(i) {
  const v = values(i);
  const blocking = v.o.checks.filter((c) => c.status === "fail" && !i.overrides?.[c.code]).map((c) => c.code);
  const title = `Schematic diagram \xB7 ${v.inv.acKw} kW ${v.three ? "three-phase" : "single-phase"}`;
  const subtitle = `${i.option.label} option \xB7 ${v.o.production.panels} \xD7 ${panelLabel(i.panel)} = ${n1(v.o.production.kWp)} kWp` + (v.bat ? ` \xB7 ${n1(v.o.batteryCount * v.bat.kwh)} kWh battery` : " \xB7 no battery");
  return { title, subtitle, svg: diagram(i, v, title, subtitle, blocking), ...v.ats ? { atsSvg: atsDiagram(v) } : {}, atsNotes: v.ats ? atsNotes(v) : [], boxes: boxes(i, v), holdPoints: holdPoints(i, v), blocking };
}
function schematicHtml(i) {
  const d = schematic(i);
  const p2 = i.project;
  const client = p2.clientName || "Untitled project";
  const logo = p2.logoUrl && /^(https:|data:image\/(png|jpeg);)/.test(p2.logoUrl) ? `<img src="${esc(p2.logoUrl)}" alt="">` : "";
  const pages = d.atsSvg ? 4 : 3;
  const page = (n2, title, body) => `<section class="page"><header><div><h1>${esc(title)}</h1><p>${esc(client)}${p2.siteAddress?.trim() ? ` \xB7 ${esc(p2.siteAddress)}` : ""} \xB7 ${esc(i.option.label)} option \xB7 Rev ${esc(p2.revision)} \xB7 ${esc(p2.date)}</p></div>${logo}</header>
<main>${d.blocking.length && n2 > 1 ? `<p class="stop">DO NOT INSTALL: red safety checks open (${esc(d.blocking.join(", "))})</p>` : ""}${body}</main>
<footer><b>${esc(PEE_DISCLAIMER)}</b><span>${p2.companyName ? `${esc(p2.companyName)} \xB7 ` : ""}ARMINO4 Solar Edition \xB7 Page ${n2} of ${pages}</span></footer></section>`;
  const table2 = (b2) => `<h2>${esc(b2.title)}</h2><table><thead><tr><th>Device</th><th>Size to install</th><th>Qty</th><th>Wire</th><th>Why this size</th></tr></thead><tbody>${b2.devices.map((x) => `<tr><td>${esc(x.item)}</td><td><b>${esc(x.rating)}</b></td><td>${esc(x.qty)}</td><td>${esc(x.wire ?? "")}</td><td>${esc(x.why)}</td></tr>`).join("")}</tbody></table>`;
  const list = (xs) => `<ol>${xs.map((h) => `<li>${esc(h)}</li>`).join("")}</ol>`;
  const of = (...ids) => d.boxes.filter((b2) => ids.includes(b2.id)).map(table2).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`Schematic diagram \xB7 ${client} \xB7 ${i.option.label} \xB7 Rev ${p2.revision}`)}</title><style>
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; height: 296mm; padding: 9mm 11mm 8mm; display: flex; flex-direction: column; break-after: page; overflow: hidden; }
.page:last-child { break-after: auto; }
header { display: flex; justify-content: space-between; gap: 6mm; border-bottom: .5mm solid ${NAVY}; padding-bottom: 2mm; }
header img { height: 12mm; max-width: 42mm; object-fit: contain; }
h1 { font-size: 14pt; margin: 0; color: ${NAVY}; } header p { margin: 1mm 0 0; font-size: 9pt; }
main { flex: 1; min-height: 0; padding: 2mm 0; }
main svg { display: block; width: 100%; height: 100%; }
.ats { height: 178mm; margin-top: 3mm; }
h2 { font-size: 11pt; margin: 4mm 0 1.5mm; color: ${NAVY}; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; table-layout: fixed; }
th, td { border: .2mm solid #999; padding: 1.2mm 1.5mm; text-align: left; vertical-align: top; } th { background: #e8eef5; }
th:nth-child(1) { width: 20%; } th:nth-child(2) { width: 22%; } th:nth-child(3) { width: 15%; } th:nth-child(4) { width: 19%; }
ol { margin: 0; padding-left: 5mm; font-size: 9pt; line-height: 1.4; }
.stop { margin: 1mm 0 0; padding: 1.5mm; border: .4mm solid #b00020; color: #b00020; font-weight: bold; font-size: 9pt; }
footer { border-top: .3mm solid #999; padding-top: 1.5mm; font-size: 8pt; display: flex; justify-content: space-between; gap: 4mm; } footer b { color: #b00020; } footer span { text-align: right; white-space: nowrap; }
</style></head><body>${page(1, "Schematic diagram", d.svg)}${d.atsSvg ? page(2, "Automatic transfer switch (ATS)", `<div class="ats">${d.atsSvg}</div><h2>How it works and what to check</h2>${list(d.atsNotes)}`) : ""}${page(pages - 1, "Breakers and protection: DC side and earthing", of("pv", "battery", "earth"))}${page(
    pages,
    "Breakers and protection: AC side",
    `${of("solarAc", "main", "backup")}<h2>Confirm on site first</h2>${list(d.holdPoints)}`
  )}</body></html>`;
}

// src/commissioning.ts
var COMMISSIONING_RULES_CHECKED = "2026-12-01";
var DEFAULT_TC_VOC_PCT = -0.28;
var EARTH_TARGET_OHM = 5;
var MATCH_TOLERANCE_V = 5;
function expectedStrings(strings, panel, surfaces, a) {
  const sorted = [...strings].sort((x, y) => x.mppt - y.mppt || x.input - y.input);
  const seen = /* @__PURE__ */ new Map();
  return sorted.map((s) => {
    const base5 = `M${s.mppt}-${s.input}`;
    const n2 = seen.get(base5) ?? 0;
    seen.set(base5, n2 + 1);
    const letter = String.fromCharCode(97 + n2);
    return {
      key: `${base5}${letter}`,
      label: `MPPT ${s.mppt} \xB7 input ${s.input} \xB7 string ${letter}`,
      mppt: s.mppt,
      input: s.input,
      series: s.series,
      surfaceId: s.surfaceId,
      surfaceName: surfaces.find((x) => x.id === s.surfaceId)?.name ?? s.surfaceId,
      vocStcV: s.series * panel.vocV,
      vocColdV: stringVocCold(s.series, panel, a),
      iscStcA: panel.iscA
    };
  });
}
function expectedVocAt(series, panel, moduleTempC) {
  const tc = panel.tempCoeffVocPct ?? DEFAULT_TC_VOC_PCT;
  return series * panel.vocV * (1 + tc / 100 * (moduleTempC - 25));
}
function expectedIscAt(panel, irradianceWm2) {
  return panel.iscA * irradianceWm2 / 1e3;
}
function insulationTest(maxVocV) {
  if (maxVocV < 120) return { testV: 250, minMOhm: 0.5 };
  if (maxVocV <= 500) return { testV: 500, minMOhm: 1 };
  return { testV: 1e3, minMOhm: 1 };
}
var pct2 = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
var f1 = (x) => x.toFixed(1);
var has = (x) => typeof x === "number" && Number.isFinite(x);
var RANK = { pass: 0, todo: 1, warn: 2, fail: 3 };
var worst = (xs) => xs.reduce((w, x) => RANK[x] > RANK[w] ? x : w, "pass");
function assessString(e, r, panel, inv, maxArrayVocV) {
  const checks = [];
  const tempKnown = has(r?.moduleTempC);
  const expectedVocV = expectedVocAt(e.series, panel, tempKnown ? r.moduleTempC : 25);
  const expectedIscA = has(r?.irradianceWm2) && r.irradianceWm2 > 0 ? expectedIscAt(panel, r.irradianceWm2) : null;
  let panelsImplied = null;
  if (!r || !has(r.vocV)) {
    checks.push({ code: "VOC", status: "todo", message: `Measure Voc. Expected about ${f1(expectedVocV)} V at ${tempKnown ? r.moduleTempC : 25} \xB0C module temperature.` });
  } else {
    const perPanel = expectedVocAt(1, panel, tempKnown ? r.moduleTempC : 25);
    panelsImplied = r.vocV / perPanel;
    const dev = r.vocV / expectedVocV - 1;
    const limit = designDcLimitV(inv);
    if (r.vocV >= limit) {
      checks.push({ code: "VOC_LIMIT", status: "fail", message: `${f1(r.vocV)} V is at or over the inverter's ${limit} V limit. Keep the isolator off and recheck the panel count.` });
    }
    if (Math.abs(panelsImplied - e.series) >= 0.6) {
      checks.push({
        code: "VOC",
        status: "fail",
        message: `${f1(r.vocV)} V reads like ${Math.round(panelsImplied)} panels, the design has ${e.series}. Look for a missing, shorted or extra panel, or a wrong connector.`
      });
    } else if (Math.abs(dev) <= 0.05) {
      checks.push({ code: "VOC", status: tempKnown ? "pass" : "warn", message: `${f1(r.vocV)} V vs ${f1(expectedVocV)} V expected (${pct2(dev)}).${tempKnown ? "" : " Enter the module temperature for an exact comparison."}` });
    } else {
      checks.push({ code: "VOC", status: "warn", message: `${f1(r.vocV)} V vs ${f1(expectedVocV)} V expected (${pct2(dev)}). More than 5 % off: check the module temperature and the meter, then look for a weak panel.` });
    }
  }
  if (!r || !has(r.iscA)) {
    checks.push({ code: "ISC", status: "todo", message: "Measure Isc (short-circuit current) with a DC clamp meter or PV tester." });
  } else if (r.iscA > panel.iscA * 1.25) {
    checks.push({ code: "ISC", status: "fail", message: `${f1(r.iscA)} A is more than 1.25 \xD7 the panel's ${panel.iscA} A Isc: two strings may be paralleled by mistake.` });
  } else if (expectedIscA == null) {
    checks.push({ code: "ISC", status: "warn", message: `${f1(r.iscA)} A. Enter the irradiance (W/m\xB2) to compare with the expected current.` });
  } else {
    const dev = r.iscA / expectedIscA - 1;
    const st = Math.abs(dev) <= 0.1 ? "pass" : Math.abs(dev) <= 0.2 ? "warn" : "fail";
    checks.push({
      code: "ISC",
      status: st,
      message: `${f1(r.iscA)} A vs ${f1(expectedIscA)} A expected at ${r.irradianceWm2} W/m\xB2 (${pct2(dev)}).${st === "pass" ? "" : " Check for shading, soiling, a bad connector or a low irradiance reading."}`
    });
  }
  const iso = insulationTest(maxArrayVocV);
  if (!r || !has(r.risoPosMOhm) || !has(r.risoNegMOhm)) {
    checks.push({ code: "RISO", status: "todo", message: `Test insulation + and \u2212 to earth at ${iso.testV} V DC; at least ${iso.minMOhm} M\u03A9 each.` });
  } else {
    const low = Math.min(r.risoPosMOhm, r.risoNegMOhm);
    checks.push({
      code: "RISO",
      status: low >= iso.minMOhm ? "pass" : "fail",
      message: low >= iso.minMOhm ? `+ ${r.risoPosMOhm} M\u03A9, \u2212 ${r.risoNegMOhm} M\u03A9 at ${iso.testV} V (min ${iso.minMOhm} M\u03A9).` : `${low} M\u03A9 is under ${iso.minMOhm} M\u03A9: find the earth fault (damaged cable, wet connector) before energising.`
    });
  }
  if (!r || r.polarityOk == null) checks.push({ code: "POLARITY", status: "todo", message: "Check polarity at the isolator before connecting." });
  else checks.push({ code: "POLARITY", status: r.polarityOk ? "pass" : "fail", message: r.polarityOk ? "Polarity correct." : "Polarity reversed: swap before connecting the inverter." });
  return { expected: e, reading: r, expectedVocV, expectedIscA, panelsImplied, checks, status: worst(checks.map((c) => c.status)) };
}
function matchChecks(list) {
  const out = /* @__PURE__ */ new Map();
  const groups = /* @__PURE__ */ new Map();
  for (const s of list) {
    if (!s.reading || !has(s.reading.vocV)) continue;
    const g = `${s.expected.mppt}:${s.expected.series}`;
    groups.set(g, [...groups.get(g) ?? [], s]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const vs = g.map((s) => s.reading.vocV);
    const spread = Math.max(...vs) - Math.min(...vs);
    for (const s of g)
      out.set(s.expected.key, {
        code: "MATCH",
        status: spread <= MATCH_TOLERANCE_V ? "pass" : "warn",
        message: `Strings on MPPT ${s.expected.mppt} differ by ${f1(spread)} V (aim \u2264 ${MATCH_TOLERANCE_V} V).`
      });
  }
  return out;
}
function assessStrings(expected, readings, panel, inv) {
  const maxVoc = Math.max(0, ...expected.map((e) => e.vocColdV));
  const list = expected.map((e) => assessString(e, readings.find((r) => r.key === e.key) ?? null, panel, inv, maxVoc));
  const match = matchChecks(list);
  return list.map((s) => {
    const m = match.get(s.expected.key);
    if (!m) return s;
    const checks = [...s.checks, m];
    return { ...s, checks, status: worst(checks.map((c) => c.status)) };
  });
}
function assessEarthing(ohm) {
  if (!has(ohm)) return { status: "todo", message: `Measure the earth electrode with a 3-pole tester; target under ${EARTH_TARGET_OHM} \u03A9.` };
  return ohm < EARTH_TARGET_OHM ? { status: "pass", message: `${ohm} \u03A9, under the ${EARTH_TARGET_OHM} \u03A9 target.` } : { status: "fail", message: `${ohm} \u03A9 is not under ${EARTH_TARGET_OHM} \u03A9: add a rod or enhancement compound and measure again (E-6).` };
}

// src/roof-fit.ts
var FIT_GAP_MM = 20;
var FIT_CLEARANCE_MM = 300;
var FIT_TYPHOON_CLEARANCE_MM = 500;
var count = (space, size, gap) => space < size ? 0 : Math.floor((space + gap) / (size + gap) + 1e-9);
function fitRectangle(x) {
  const gap = x.gapMm ?? FIT_GAP_MM;
  const clr = x.clearanceMm ?? FIT_CLEARANCE_MM;
  const L = Math.max(0, x.lengthMm - 2 * clr);
  const W2 = Math.max(0, x.widthMm - 2 * clr);
  const pl = x.panelLengthMm;
  const pw = x.panelWidthMm;
  const none = { panels: 0, portraitRows: 0, perPortraitRow: 0, landscapeRows: 0, perLandscapeRow: 0, panelsPerRow: 0, usableLengthMm: L, usableWidthMm: W2 };
  if (!(L > 0 && W2 > 0 && pl > 0 && pw > 0)) return none;
  const perP = count(L, pw, gap);
  const perL = count(L, pl, gap);
  const maxP = perP > 0 ? count(W2, pl, gap) : 0;
  let best = none;
  for (let k = 0; k <= maxP; k++) {
    const used = k > 0 ? k * pl + (k - 1) * gap : 0;
    const rest = k > 0 ? W2 - used - gap : W2;
    const m = perL > 0 ? count(rest, pw, gap) : 0;
    const panels = k * perP + m * perL;
    if (panels > best.panels || panels === best.panels && panels > 0 && k + m < best.portraitRows + best.landscapeRows) {
      best = {
        panels,
        portraitRows: k,
        perPortraitRow: k > 0 ? perP : 0,
        landscapeRows: m,
        perLandscapeRow: m > 0 ? perL : 0,
        panelsPerRow: Math.max(k > 0 ? perP : 0, m > 0 ? perL : 0),
        usableLengthMm: L,
        usableWidthMm: W2
      };
    }
  }
  return best;
}
function slopeLength(planMm, tiltDeg) {
  const t = Math.min(Math.max(tiltDeg, 0), 80);
  return planMm / Math.cos(t * Math.PI / 180);
}

// src/proposal-money.ts
var DEFAULT_MONEY_ASSUMPTIONS = {
  escalation: 0.05,
  netMeteringWaitMonths: 6,
  // Meralco's per-customer charges that do not depend on kWh: Nov 2026 metering ₱6.00 + supply ₱17.00 a month,
  // plus VAT = ₱25.76, the same figure as the design assumptions and the Near-zero option (near-zero.ts,
  // MERALCO_FIXED_CHARGES_PHP; was ₱24 here until 6 Dec 2026). Check the client's bill and edit.
  fixedChargesPhp: 25.76,
  degradation: 4e-3,
  years: 25,
  netMetering: true
};
var DEFAULT_PROPOSAL_FINANCING = { downPct: 0.2, months: 36, annualRate: 0 };
var r0 = (x) => Math.round(x);
var r26 = (x) => Math.round(x * 100) / 100;
function billProjection(monthlyBillPhp, escalation, years, startYear) {
  const out = [];
  let cum = 0;
  for (let y = 1; y <= years; y++) {
    const b2 = monthlyBillPhp * 12 * Math.pow(1 + escalation, y - 1);
    out.push({ year: startYear + y - 1, billPhp: r0(b2), paidBeforePhp: r0(cum), cumulativePhp: r0(cum + b2) });
    cum += b2;
  }
  return out;
}
function twoStageSavings(billTodayPhp, months, a, target) {
  const fixed = Math.max(0, Math.min(a.fixedChargesPhp, billTodayPhp));
  let carry = 0;
  const rows = [];
  for (let pass = 0; pass < 2; pass++) {
    rows.length = 0;
    for (const m of months) {
      const imports = m.gridKwh * a.ratePhpPerKwh;
      const before = fixed + imports;
      const earned = a.netMetering ? m.exportKwh * Math.max(0, a.exportCreditPhpPerKwh) : 0;
      const avail = earned + carry;
      const used = Math.min(avail, imports);
      carry = avail - used;
      rows.push({ month: m.month, newBillBeforePhp: r26(before), newBillAfterPhp: r26(Math.max(fixed, before - used)), creditUsedPhp: r26(used), creditCarriedPhp: r26(carry) });
    }
    if (pass === 0) carry = rows[rows.length - 1].creditCarriedPhp;
  }
  const avg = (f2) => rows.reduce((s, r) => s + f2(r), 0) / Math.max(1, rows.length);
  const cap = (bill) => Math.max(fixed, Math.min(billTodayPhp, bill));
  let nbBefore = cap(avg((r) => r.newBillBeforePhp));
  let nbAfter = a.netMetering ? cap(avg((r) => r.newBillAfterPhp)) : nbBefore;
  const maxSave = billTodayPhp - fixed;
  const modelSteady = billTodayPhp - (a.netMetering ? nbAfter : nbBefore);
  let matched;
  if (target && Number.isFinite(target.beforePhp) && target.beforePhp > 0 && maxSave > 0) {
    const tB = Math.min(maxSave, target.beforePhp);
    const tA = a.netMetering ? Math.min(maxSave, target.afterPhp != null && target.afterPhp > 0 ? target.afterPhp : tB) : tB;
    const mB = billTodayPhp - nbBefore;
    const mA = billTodayPhp - nbAfter;
    const kB = mB > 0 ? tB / mB : 0;
    const kA = mA > 0 ? tA / mA : kB;
    for (const r of rows) {
      r.newBillBeforePhp = r26(cap(mB > 0 ? billTodayPhp - kB * (billTodayPhp - r.newBillBeforePhp) : billTodayPhp - tB));
      r.newBillAfterPhp = r26(cap(mA > 0 ? billTodayPhp - kA * (billTodayPhp - r.newBillAfterPhp) : billTodayPhp - tA));
    }
    nbBefore = billTodayPhp - tB;
    nbAfter = a.netMetering ? billTodayPhp - tA : nbBefore;
    matched = { modelSavingPhp: r26(modelSteady) };
  }
  const steady = rows.map((r) => billTodayPhp - (a.netMetering ? r.newBillAfterPhp : r.newBillBeforePhp));
  return {
    billTodayPhp: r26(billTodayPhp),
    fixedChargesPhp: r26(fixed),
    maxSavingPhp: r26(maxSave),
    newBillBeforePhp: r26(nbBefore),
    newBillAfterPhp: r26(nbAfter),
    savingBeforePhp: r26(billTodayPhp - nbBefore),
    savingAfterPhp: r26(billTodayPhp - nbAfter),
    creditCarriedYearEndPhp: a.netMetering ? r26(rows[rows.length - 1]?.creditCarriedPhp ?? 0) : 0,
    months: rows,
    reachesFixedCharges: rows.some((r) => (a.netMetering ? r.newBillAfterPhp : r.newBillBeforePhp) <= fixed + 0.5),
    rangePhp: { lowPhp: r0(steady.length ? Math.min(...steady) : 0), highPhp: r0(steady.length ? Math.max(...steady) : 0) },
    ...matched ? { matchedToQuote: matched } : {}
  };
}
function proposalFinancing(pricePhp, f2, monthlySavingPhp) {
  const down = pricePhp * Math.min(1, Math.max(0, f2.downPct));
  const P = pricePhp - down;
  const n2 = Math.max(0, Math.round(f2.months));
  const pay = n2 > 0 ? monthlyPayment(P, { rate: Math.max(0, f2.annualRate), rateBasis: "annual", termMonths: n2 }) : 0;
  const total = down + pay * n2 + (n2 > 0 ? 0 : P);
  return {
    downPaymentPhp: r0(down),
    financedPhp: r0(P),
    monthlyPaymentPhp: r0(pay),
    months: n2,
    totalPaidPhp: r0(total),
    interestPhp: r0(Math.max(0, total - pricePhp)),
    netMonthlyPhp: r0(pay - monthlySavingPhp)
  };
}
function paybackOf(yearly, amount, startDate) {
  let prev = 0;
  for (let i = 0; i < yearly.length; i++) {
    const y = yearly[i];
    if (y.cumulativePhp >= amount - 1e-6) {
      const frac = y.savingPhp > 0 ? (amount - prev) / y.savingPhp : 0;
      const years = Math.round((i + Math.min(1, Math.max(0, frac))) * 10) / 10;
      const d = /* @__PURE__ */ new Date(startDate + "T00:00:00Z");
      const start = d.getUTCFullYear() + d.getUTCMonth() / 12;
      return { years, calendarYear: Math.floor(start + years) };
    }
    prev = y.cumulativePhp;
  }
  return { years: null, calendarYear: null };
}
function moneyStory(p2) {
  const a = p2.assumptions;
  const startYear = Number(p2.startDate.slice(0, 4));
  const bills = billProjection(p2.billTodayPhp, a.escalation, a.years, startYear);
  const s = twoStageSavings(p2.billTodayPhp, p2.months, a, p2.savingsTarget);
  const wait = a.netMetering ? Math.min(12, Math.max(0, a.netMeteringWaitMonths)) : 12;
  const year1 = wait * s.savingBeforePhp + (12 - wait) * s.savingAfterPhp;
  const yearlyBase = 12 * s.savingAfterPhp;
  const yearly = [];
  let cum = 0;
  for (let y = 1; y <= a.years; y++) {
    const save = y === 1 ? year1 : yearlyBase * Math.pow(1 + a.escalation, y - 1) * Math.pow(1 - a.degradation, y - 1);
    cum += save;
    yearly.push({ year: startYear + y - 1, savingPhp: r0(save), cumulativePhp: r0(cum) });
  }
  const fin = p2.financing && p2.financing.months > 0 ? proposalFinancing(p2.systemPricePhp, p2.financing, s.savingAfterPhp) : null;
  const repl = p2.batteryReplacement && p2.batteryReplacement.costPhp > 0 && p2.batteryReplacement.year <= a.years ? p2.batteryReplacement : null;
  const om = Math.max(0, p2.omPhpPerYear ?? 0);
  const omTotal = om * Math.max(0, a.years - 1);
  const y1Self = p2.months.reduce((t, m) => t + m.selfKwh, 0);
  const y1Exp = a.netMetering ? p2.months.reduce((t, m) => t + m.exportKwh, 0) : 0;
  let lifeKwh = 0;
  for (let y = 1; y <= a.years; y++) lifeKwh += (y1Self + y1Exp) * Math.pow(1 - a.degradation, y - 1);
  const lifeCost = p2.systemPricePhp + (repl?.costPhp ?? 0) + omTotal;
  const lcoe = lifeKwh > 0 ? lifeCost / lifeKwh : null;
  return {
    assumptions: a,
    startYear,
    bills,
    meralco10yrPhp: bills[Math.min(9, bills.length - 1)]?.cumulativePhp ?? 0,
    meralco25yrPhp: bills[Math.min(24, bills.length - 1)]?.cumulativePhp ?? 0,
    savings: s,
    year1SavingPhp: r0(year1),
    yearly,
    lifetimeSavingPhp: r0(cum),
    payback: paybackOf(yearly, p2.systemPricePhp, p2.startDate),
    financing: fin,
    paybackFinanced: fin ? paybackOf(yearly, fin.totalPaidPhp, p2.startDate) : null,
    lcoePhpPerKwh: lcoe === null ? null : r26(lcoe),
    timesCheaper: lcoe ? Math.round(a.ratePhpPerKwh / lcoe * 10) / 10 : null,
    lifetimeSolarKwh: r0(lifeKwh),
    netSavingsPhp: r0(cum - p2.systemPricePhp - (fin?.interestPhp ?? 0) - (repl?.costPhp ?? 0) - omTotal),
    batteryReplacement: repl,
    omPhpPerYear: om
  };
}
var pct3 = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
var peso3 = (x) => "\u20B1" + x.toLocaleString("en-PH", { maximumFractionDigits: 2 });
function moneyAssumptionLines(m, extra = {}) {
  const a = m.assumptions;
  const du = extra.utility ?? "Meralco";
  const lines = [
    `${du} rate today ${peso3(a.ratePhpPerKwh)}/kWh${extra.rateDate ? ` (${extra.rateDate})` : ""}, rising ${pct3(a.escalation)} a year (an assumption, not a forecast)`,
    `Fixed charges that stay on the bill: ${peso3(a.fixedChargesPhp)}/month`,
    a.netMetering ? `Net metering: exported solar is credited at ${peso3(a.exportCreditPhpPerKwh)}/kWh${extra.exportCreditDate ? ` (${extra.exportCreditDate})` : ""}, ${du}'s generation charge, not the full rate. Credits only lower the bill; unused credits carry over and are not paid in cash` : "No net metering: solar the house and battery cannot use earns nothing",
    a.netMetering ? `Net metering approval assumed ${a.netMeteringWaitMonths} months after switch-on; no credits before then. Approval is up to ${du}` : "",
    `Panels lose ${pct3(a.degradation, 1)} of their output each year`,
    `Analysis period ${a.years} years`,
    m.batteryReplacement ? `Battery replaced once, in year ${m.batteryReplacement.year}, at about ${peso3(m.batteryReplacement.costPhp)}` : "No battery replacement counted in the cost per kWh",
    m.omPhpPerYear > 0 ? `Maintenance plan ${peso3(m.omPhpPerYear)}/year from year 2` : "No paid maintenance plan counted"
  ];
  return lines.filter(Boolean);
}

// src/proposal-story.ts
var DEFAULT_PROPOSAL_SETTINGS = {
  escalation: DEFAULT_MONEY_ASSUMPTIONS.escalation,
  netMeteringWaitMonths: DEFAULT_MONEY_ASSUMPTIONS.netMeteringWaitMonths,
  fixedChargesPhp: DEFAULT_MONEY_ASSUMPTIONS.fixedChargesPhp,
  degradation: DEFAULT_MONEY_ASSUMPTIONS.degradation,
  netMetering: true,
  loadProfile: "residential",
  financing: DEFAULT_PROPOSAL_FINANCING,
  batteryReplacementYear: 15,
  omPhpPerYear: 0
};
var num2 = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
function parseProposalSettings(x, base5 = DEFAULT_PROPOSAL_SETTINGS) {
  if (x == null) return base5;
  if (typeof x !== "object" || Array.isArray(x)) return "settings must be an object";
  const o = x;
  const out = { ...base5 };
  const field = (k, min, max, label2) => {
    if (o[k] === void 0) return null;
    const v = num2(o[k], min, max);
    if (v === null) return `${label2} must be from ${min} to ${max}`;
    out[k] = v;
    return null;
  };
  const errs = [
    field("escalation", 0, 0.2, "Rate escalation"),
    field("netMeteringWaitMonths", 0, 12, "Net metering wait (months)"),
    field("fixedChargesPhp", 0, 5e3, "Fixed charges (\u20B1/month)"),
    field("degradation", 0, 0.02, "Panel degradation"),
    field("batteryReplacementYear", 0, 25, "Battery replacement year"),
    field("omPhpPerYear", 0, 1e6, "Maintenance fee (\u20B1/year)")
  ].filter(Boolean);
  if (errs.length) return errs[0];
  if (o.exportCreditPhpPerKwh !== void 0 && o.exportCreditPhpPerKwh !== null) {
    const v = num2(o.exportCreditPhpPerKwh, 0, 30);
    if (v === null) return "Export credit must be from \u20B10 to \u20B130 per kWh";
    out.exportCreditPhpPerKwh = v;
  }
  if (o.netMetering !== void 0) out.netMetering = o.netMetering === true;
  if (o.loadProfile !== void 0) {
    if (typeof o.loadProfile !== "string" || !(o.loadProfile in LOAD_PROFILE_NAMES)) return "Unknown load profile";
    out.loadProfile = o.loadProfile;
  }
  if (out.loadProfile === "custom") {
    const c = o.customLoad ?? base5.customLoad;
    if (!Array.isArray(c) || c.length !== 24 || c.some((v) => num2(v, 0, 1e3) === null) || !c.some((v) => v > 0))
      return "A logger profile needs 24 hourly values";
    out.customLoad = c;
  }
  if (o.financing !== void 0) {
    if (o.financing === null) out.financing = null;
    else if (typeof o.financing === "object") {
      const f2 = o.financing;
      const downPct = num2(f2.downPct, 0, 1);
      const months = num2(f2.months, 1, 360);
      const annualRate = num2(f2.annualRate, 0, 1);
      if (downPct === null || months === null || annualRate === null) return "Financing needs down % (0\u20131), months (1\u2013360) and interest a year (0\u20131)";
      out.financing = { downPct, months: Math.round(months), annualRate };
    } else return "financing must be an object or null";
  }
  return out;
}
var r27 = (x) => Math.round(x * 100) / 100;
function quoteTarget(q) {
  const save = Number(q?.monthlySavingPhp);
  if (!q || !Number.isFinite(save) || save <= 0) return null;
  const credit = Math.max(0, Number(q.exportCreditMonthlyPhp) || 0);
  return credit > 0 ? { beforePhp: Math.max(0, save - credit), afterPhp: save } : { beforePhp: save };
}
function proposalStory(p2) {
  const a = p2.assumptions;
  const s = p2.settings;
  const hourlyA = {
    peakSunHours: a.peakSunHours,
    derating: a.derating,
    nightShare: a.nightShare,
    batteryDoD: a.batteryDoD ?? 0.9,
    chargeEfficiency: a.chargeEfficiency ?? 0.95
  };
  const days = a.daysPerMonth ?? 30;
  const ideal = p2.kWp * a.peakSunHours * a.derating;
  const arrays = p2.arrays && p2.arrays.length ? p2.arrays : [{ kWp: p2.kWp, orientationFactor: ideal > 0 ? Math.min(1, p2.dailyKwh / ideal) : 1 }];
  const h = hourlyModel(
    { arrays, dailyLoadKwh: p2.monthlyUseKwh / days, batteryKwh: p2.batteryKwh, loadProfile: s.loadProfile, customLoad: s.customLoad, assumptions: hourlyA },
    days
  );
  const exportCredit = s.exportCreditPhpPerKwh ?? a.exportCreditPhpPerKwh ?? 0;
  const money = {
    ratePhpPerKwh: a.ratePhpPerKwh,
    escalation: s.escalation,
    exportCreditPhpPerKwh: exportCredit,
    netMeteringWaitMonths: s.netMeteringWaitMonths,
    fixedChargesPhp: s.fixedChargesPhp,
    degradation: s.degradation,
    years: 25,
    netMetering: s.netMetering
  };
  const target = quoteTarget(p2.quoteSavings);
  const billToday = p2.monthlyBillPhp + (target ? Math.max(0, s.fixedChargesPhp) : 0);
  const replYear = Math.round(s.batteryReplacementYear);
  const m = moneyStory({
    billTodayPhp: billToday,
    months: h.months,
    systemPricePhp: p2.pricePhp,
    financing: s.financing,
    assumptions: money,
    startDate: p2.startDate,
    batteryReplacement: p2.batteryKwh > 0 && replYear > 0 && (p2.batteryPricePhp ?? 0) > 0 ? { year: replYear, costPhp: Math.round(p2.batteryPricePhp) } : null,
    omPhpPerYear: s.omPhpPerYear,
    savingsTarget: target
  });
  const storyDays = Object.fromEntries(
    SEASONS.map((season) => {
      const d = h.days[season];
      return [
        season,
        {
          hours: d.hours.map((r) => ({
            hour: r.hour,
            load: r27(r.load),
            direct: r27(r.direct),
            battIn: r27(r.battIn),
            battOut: r27(r.battOut),
            export: r27(r.export),
            grid: r27(r.grid),
            soc: Math.round(r.soc * 100)
          })),
          caption: dayCaption(d, p2.batteryKwh),
          batteryEmptyAt: d.batteryEmptyAt,
          lastsNight: d.lastsNight,
          totals: { solar: r27(d.totals.solar), load: r27(d.totals.load), selfUse: r27(d.totals.selfUse), export: r27(d.totals.export), grid: r27(d.totals.grid) }
        }
      ];
    })
  );
  const assumptions = [
    `Your use: ${Math.round(p2.monthlyUseKwh).toLocaleString("en-PH")} kWh a month (bill \u20B1${Math.round(billToday).toLocaleString("en-PH")}${target ? `: energy \u20B1${Math.round(p2.monthlyBillPhp).toLocaleString("en-PH")} + fixed charges` : ""}), ${Math.round(a.nightShare * 100)}% of it from 6 pm to 6 am, shaped like: ${LOAD_PROFILE_NAMES[s.loadProfile].toLowerCase()}`,
    `Sun: ${a.peakSunHours} peak sun hours a day on average (\xD71.05 in the dry season November\u2013April, \xD70.8 in the rainy season May\u2013October), system losses ${Math.round((1 - a.derating) * 100)}%`,
    p2.batteryKwh > 0 ? `Battery: ${Math.round(hourlyA.batteryDoD * 100)}% of its capacity is usable, ${Math.round(hourlyA.chargeEfficiency * 100)}% charging efficiency` : "",
    ...moneyAssumptionLines(m, { rateDate: a.rateDate, exportCreditDate: a.exportCreditDate, utility: utilityShort(a) }),
    s.financing ? `Financing example: ${Math.round(s.financing.downPct * 100)}% down, ${s.financing.months} months at ${r27(s.financing.annualRate * 100)}% a year. Subject to the lender's approval` : ""
  ].filter(Boolean);
  return {
    version: 1,
    settings: s,
    utility: utilityShort(a),
    ratePhpPerKwh: r27(a.ratePhpPerKwh),
    exportCreditPhpPerKwh: r27(exportCredit),
    billTodayPhp: Math.round(billToday),
    energyBillPhp: Math.round(p2.monthlyBillPhp),
    monthlyUseKwh: Math.round(p2.monthlyUseKwh),
    pricePhp: Math.round(p2.pricePhp),
    startYear: m.startYear,
    bills: m.bills.slice(0, 10).map((b2) => ({ year: b2.year, billPhp: b2.billPhp, paidBeforePhp: b2.paidBeforePhp })),
    meralco10yrPhp: m.meralco10yrPhp,
    meralco25yrPhp: m.meralco25yrPhp,
    savings: {
      fixedChargesPhp: m.savings.fixedChargesPhp,
      maxSavingPhp: m.savings.maxSavingPhp,
      newBillBeforePhp: Math.round(m.savings.newBillBeforePhp),
      newBillAfterPhp: Math.round(m.savings.newBillAfterPhp),
      savingBeforePhp: Math.round(m.savings.savingBeforePhp),
      savingAfterPhp: Math.round(m.savings.savingAfterPhp),
      creditCarriedYearEndPhp: Math.round(m.savings.creditCarriedYearEndPhp),
      reachesFixedCharges: m.savings.reachesFixedCharges,
      lowMonthPhp: m.savings.rangePhp.lowPhp,
      highMonthPhp: m.savings.rangePhp.highPhp,
      matchesQuote: !!m.savings.matchedToQuote
    },
    year1SavingPhp: m.year1SavingPhp,
    lifetimeSavingPhp: m.lifetimeSavingPhp,
    payback: m.payback,
    financing: m.financing,
    paybackFinanced: m.paybackFinanced,
    lcoePhpPerKwh: m.lcoePhpPerKwh,
    timesCheaper: m.timesCheaper,
    netSavingsPhp: m.netSavingsPhp,
    days: storyDays,
    assumptions
  };
}

// src/proposal-badges.ts
var TIER1_LIST = {
  name: "BloombergNEF Tier 1 PV module makers",
  edition: "Q4 2026",
  listDate: "2026-11-18",
  checkedOn: "2026-12-04",
  /** Lower-case brand names and the names the list uses for them. */
  brands: {
    jinko: "Jinko Solar",
    jinkosolar: "Jinko Solar",
    "jinko solar": "Jinko Solar",
    longi: "LONGi",
    "trina solar": "Trina Solar",
    trina: "Trina Solar",
    trinasolar: "Trina Solar",
    "ja solar": "JA Solar",
    astronergy: "Chint / Astronergy",
    chint: "Chint / Astronergy",
    "canadian solar": "Canadian Solar",
    aiko: "AIKO Solar",
    "aiko solar": "AIKO Solar",
    "ae solar": "AESolar",
    aesolar: "AESolar",
    suntech: "Suntech"
  }
};
function tier1ListName(brand) {
  return TIER1_LIST.brands[brand.trim().toLowerCase().replace(/\s+/g, " ")] ?? null;
}
var MANUF = "Per manufacturer's warranty";
var yrs = (n2) => `${n2} year${n2 === 1 ? "" : "s"}`;
var longDate2 = (iso) => (/* @__PURE__ */ new Date(iso + "T00:00:00Z")).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
function warrantyText(datasheet, installer) {
  if (datasheet) return datasheet;
  const t = installer?.trim();
  return t && t !== MANUF ? t : MANUF;
}
function phBadge(brand, phWarranty) {
  return phWarranty(brand) === "yes" ? [{ key: "ph-warranty", label: "PH warranty confirmed", detail: `${brand} warranty claims are handled in the Philippines (local office or distributor), confirmed by our team.` }] : [];
}
function equipmentCards(f2, phWarranty = phWarrantyOf) {
  const installer = (label2) => f2.warranties?.find((r) => r.label === label2)?.value;
  const cards = [];
  if (f2.panel && f2.panels > 0) {
    const p2 = f2.panel;
    const badges = [];
    const listed = tier1ListName(p2.brand);
    if (listed)
      badges.push({
        key: "tier1",
        label: "Tier 1",
        detail: `${listed} is on the ${TIER1_LIST.name} list, ${TIER1_LIST.edition} (dated ${longDate2(TIER1_LIST.listDate)}; checked ${longDate2(TIER1_LIST.checkedOn)}).`
      });
    badges.push(...phBadge(p2.brand, phWarranty));
    const ds = [p2.productWarrantyYears && `${yrs(p2.productWarrantyYears)} product`, p2.performanceWarrantyYears && `${yrs(p2.performanceWarrantyYears)} performance`].filter(Boolean).join(" / ");
    cards.push({
      item: "panels",
      title: "Solar panels",
      name: clientText(p2.model),
      qty: f2.panels,
      size: `${p2.watts} W each, ${f2.kWp.toFixed(2)} kWp in total`,
      warranty: warrantyText(ds || null, installer("Solar panels")),
      badges
    });
  }
  const compat = f2.checks.find((c) => c.code === "BATTERY_COMPAT");
  const verified = !!compat && compat.status === "pass" && !compat.override;
  if (f2.inverter) {
    const v = f2.inverter;
    cards.push({
      item: "inverter",
      title: "Inverter",
      name: clientText(v.model),
      qty: 1,
      size: v.acKw ? `${v.acKw} kW` : "",
      warranty: warrantyText(v.warrantyYears ? `${yrs(v.warrantyYears)} product` : null, installer("Inverter")),
      badges: phBadge(v.brand, phWarranty)
    });
  }
  if (f2.battery && f2.batteryCount > 0) {
    const b2 = f2.battery;
    const badges = [];
    if (verified && f2.inverter)
      badges.push({
        key: "compatible",
        label: "Verified compatible",
        detail: `Confirmed in writing to work with the ${clientText(f2.inverter.model)}.`
      });
    badges.push(...phBadge(b2.brand, phWarranty));
    cards.push({
      item: "battery",
      title: "Battery",
      name: clientText(b2.model),
      qty: f2.batteryCount,
      size: `${f2.batteryKwh.toFixed(1)} kWh in total`,
      warranty: warrantyText(b2.warrantyYears ? `${yrs(b2.warrantyYears)} product` : null, installer("Battery")),
      badges
    });
  }
  return cards;
}

// src/datasheet-spec.ts
var num3 = (x) => typeof x === "number" && Number.isFinite(x) ? x : null;
var r28 = (x) => Math.round(x * 100) / 100;
var LABELS = {
  watts: "Rated power (W)",
  vocV: "Voc (V)",
  vmpV: "Vmp (V)",
  iscA: "Isc (A)",
  impA: "Imp (A)",
  tempCoeffVocPct: "Temp. coefficient of Voc (%/\xB0C)",
  tempCoeffPmaxPct: "Temp. coefficient of Pmax (%/\xB0C)",
  maxSeriesFuseA: "Max series fuse (A)",
  lengthMm: "Length (mm)",
  widthMm: "Width (mm)",
  phase: "Phase",
  acKw: "Rated AC power (kW)",
  batteryType: "Battery type (LV / HV / none)",
  batteryVoltageMinV: "Battery voltage min (V)",
  batteryVoltageMaxV: "Battery voltage max (V)",
  mpptCount: "Number of MPPTs",
  inputsPerMppt: "Strings per MPPT",
  mpptMinV: "MPPT range min (V)",
  mpptMaxV: "MPPT range max (V)",
  maxDcV: "Max DC input voltage (V)",
  maxInputCurrentPerMpptA: "Max input current per MPPT (A)",
  maxIscPerMpptA: "Max short-circuit current per MPPT (A)",
  maxPvKw: "Max PV input power (kW)",
  nominalV: "Nominal voltage (V)",
  ah: "Capacity (Ah)",
  kwh: "Energy (kWh)",
  dodPct: "Depth of discharge (%)",
  cycleLife: "Cycle life"
};
var readingFieldLabel = (field) => LABELS[field] ?? field;
function need(problems, reading, fields) {
  for (const f2 of fields) {
    const v = reading[f2];
    if (v == null || typeof v === "number" && !Number.isFinite(v) || v === "")
      problems.push({ field: f2, level: "missing", message: `${readingFieldLabel(f2)} was not found. Find it in the datasheet and type it in.` });
  }
}
function panelFromReading(r, who) {
  const problems = [];
  need(problems, r, ["watts", "vocV", "vmpV", "iscA", "impA", "lengthMm", "widthMm"]);
  if (r.tempCoeffVocPct == null)
    problems.push({ field: "tempCoeffVocPct", level: "check", message: "No Voc temperature coefficient found: the cold-morning Voc check uses the safety default (-0.30 %/\xB0C)." });
  if (problems.some((p2) => p2.level === "missing")) return { spec: null, problems };
  const spec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    watts: r.watts,
    vocV: r.vocV,
    vmpV: r.vmpV,
    iscA: r.iscA,
    impA: r.impA,
    ...num3(r.tempCoeffVocPct) != null ? { tempCoeffVocPct: -Math.abs(r.tempCoeffVocPct) } : {},
    ...num3(r.tempCoeffPmaxPct) != null ? { tempCoeffPmaxPct: -Math.abs(r.tempCoeffPmaxPct) } : {},
    ...num3(r.maxSeriesFuseA) != null ? { maxSeriesFuseA: r.maxSeriesFuseA } : {},
    lengthMm: r.lengthMm,
    widthMm: r.widthMm,
    tier1: !!who.tier1,
    specsUnverified: true
  };
  problems.push(...panelProblems(spec));
  return { spec, problems };
}
function panelProblems(p2) {
  const out = [];
  if (p2.vmpV >= p2.vocV) out.push({ field: "vmpV", level: "error", message: `Vmp ${p2.vmpV} V must be below Voc ${p2.vocV} V. A column may be swapped.` });
  if (p2.impA >= p2.iscA) out.push({ field: "impA", level: "error", message: `Imp ${p2.impA} A must be below Isc ${p2.iscA} A. A column may be swapped.` });
  if (p2.vocV < 20 || p2.vocV > 120) out.push({ field: "vocV", level: "error", message: `Voc ${p2.vocV} V is outside 20\u2013120 V for one module.` });
  if (p2.watts < 100 || p2.watts > 1e3) out.push({ field: "watts", level: "error", message: `${p2.watts} W is outside 100\u20131,000 W for one module.` });
  const pmp = p2.vmpV * p2.impA;
  if (Math.abs(pmp - p2.watts) / p2.watts > 0.03)
    out.push({ field: "watts", level: "check", hold: true, message: `Vmp \xD7 Imp = ${Math.round(pmp)} W, not ${p2.watts} W. Check that all values come from the ${p2.watts} W column (STC, not NOCT).` });
  if (p2.tempCoeffVocPct != null && (p2.tempCoeffVocPct < -0.5 || p2.tempCoeffVocPct > -0.1))
    out.push({ field: "tempCoeffVocPct", level: "check", hold: true, message: `Voc temperature coefficient ${p2.tempCoeffVocPct} %/\xB0C is unusual (normally -0.20 to -0.35). It may be the Isc coefficient.` });
  if (p2.tempCoeffPmaxPct != null && (p2.tempCoeffPmaxPct < -0.6 || p2.tempCoeffPmaxPct > -0.2))
    out.push({ field: "tempCoeffPmaxPct", level: "check", hold: true, message: `Pmax temperature coefficient ${p2.tempCoeffPmaxPct} %/\xB0C is unusual (normally -0.25 to -0.40).` });
  if (p2.lengthMm < 1e3 || p2.lengthMm > 2600 || p2.widthMm < 600 || p2.widthMm > 1400 || p2.widthMm > p2.lengthMm)
    out.push({ field: "lengthMm", level: "error", message: `${p2.lengthMm} \xD7 ${p2.widthMm} mm doesn't look like a module size (length first, in mm).` });
  return out;
}
function inverterFromReading(r, who) {
  const problems = [];
  const perTracker = Array.isArray(r.mppts) && r.mppts.length > 0 && r.mppts.every((m) => num3(m.inputs) != null && num3(m.maxInputCurrentA) != null && num3(m.maxIscA) != null);
  need(problems, r, ["phase", "acKw", "batteryType", "mpptMinV", "mpptMaxV", "maxDcV"]);
  if (!perTracker) need(problems, r, ["mpptCount", "inputsPerMppt", "maxInputCurrentPerMpptA", "maxIscPerMpptA"]);
  if (r.batteryType && r.batteryType !== "none" && (r.batteryVoltageMinV == null || r.batteryVoltageMaxV == null))
    problems.push({ field: "batteryVoltageMinV", level: "missing", message: "Battery voltage range was not found. Find it in the datasheet and type it in." });
  if (problems.some((p2) => p2.level === "missing")) return { spec: null, problems };
  const trackers = perTracker ? r.mppts.map((m) => ({ inputs: m.inputs, maxInputCurrentA: m.maxInputCurrentA, maxIscA: m.maxIscA })) : null;
  const allSame = trackers ? trackers.every((t) => t.inputs === trackers[0].inputs && t.maxInputCurrentA === trackers[0].maxInputCurrentA && t.maxIscA === trackers[0].maxIscA) : true;
  const mpptCount = trackers ? trackers.length : r.mpptCount;
  let maxPvKwp = num3(r.maxPvKw);
  if (maxPvKwp == null) {
    maxPvKwp = r28(1.3 * r.acKw);
    problems.push({ field: "maxPvKw", level: "check", message: `No max PV input power found: using 1.3 \xD7 the AC rating (${maxPvKwp} kWp). Type the datasheet value if it is printed.` });
  }
  const hybrid = r.batteryType === "LV" || r.batteryType === "HV";
  const spec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    phase: r.phase,
    ...hybrid ? { batteryClass: r.batteryType, batteryVoltageRangeV: [r.batteryVoltageMinV, r.batteryVoltageMaxV] } : {},
    acKw: r.acKw,
    mpptCount,
    inputsPerMppt: trackers ? Math.min(...trackers.map((t) => t.inputs)) : r.inputsPerMppt,
    mpptRangeV: [r.mpptMinV, r.mpptMaxV],
    maxDcV: r.maxDcV,
    maxInputCurrentPerMpptA: trackers ? Math.min(...trackers.map((t) => t.maxInputCurrentA)) : r.maxInputCurrentPerMpptA,
    maxIscPerMpptA: trackers ? Math.min(...trackers.map((t) => t.maxIscA)) : r.maxIscPerMpptA,
    ...trackers && !allSame ? { mppts: trackers } : {},
    maxPvKwp,
    ...num3(r.maxAcOutputA) != null ? { maxAcOutputA: r.maxAcOutputA } : {},
    ...num3(r.maxAcInputA) != null ? { maxAcInputA: r.maxAcInputA } : {},
    ...num3(r.acPassThroughA) != null ? { acPassThroughA: r.acPassThroughA } : {},
    ...hybrid && num3(r.maxBatteryCurrentA) != null ? { maxBatteryCurrentA: r.maxBatteryCurrentA } : {},
    compatibleBatteryIds: [],
    specsUnverified: true,
    tier1OrKnownBrand: !!who.knownBrand
  };
  problems.push(...inverterProblems(spec));
  return { spec, problems };
}
function inverterProblems(s) {
  const out = [];
  const [lo, hi] = s.mpptRangeV;
  if (lo >= hi) out.push({ field: "mpptMinV", level: "error", message: `MPPT range ${lo}\u2013${hi} V: the minimum must be below the maximum.` });
  if (hi > s.maxDcV) out.push({ field: "mpptMaxV", level: "error", message: `MPPT maximum ${hi} V is above the max DC input ${s.maxDcV} V.` });
  if (s.maxDcV < 100 || s.maxDcV > 1500) out.push({ field: "maxDcV", level: "error", message: `Max DC input ${s.maxDcV} V is outside 100\u20131,500 V.` });
  if (lo < 50 && s.maxDcV > 200)
    out.push({ field: "mpptMinV", level: "check", hold: true, message: `MPPT minimum ${lo} V looks like the start-up voltage. Use the "MPPT voltage range" (full-load range if both are printed).` });
  if (s.acKw < 0.5 || s.acKw > 150) out.push({ field: "acKw", level: "error", message: `${s.acKw} kW is outside 0.5\u2013150 kW. Type kW, not W.` });
  if (!Number.isInteger(s.mpptCount) || s.mpptCount < 1 || s.mpptCount > 12) out.push({ field: "mpptCount", level: "error", message: `${s.mpptCount} MPPTs is not a whole number from 1 to 12.` });
  if (s.maxIscPerMpptA < s.maxInputCurrentPerMpptA) out.push({ field: "maxIscPerMpptA", level: "error", message: `Max short-circuit current ${s.maxIscPerMpptA} A is below the max input current ${s.maxInputCurrentPerMpptA} A. They may be swapped.` });
  if (s.batteryVoltageRangeV) {
    const [bLo, bHi] = s.batteryVoltageRangeV;
    if (bLo >= bHi) out.push({ field: "batteryVoltageMinV", level: "error", message: `Battery voltage range ${bLo}\u2013${bHi} V: the minimum must be below the maximum.` });
    const lv = bHi <= 70;
    if (s.batteryClass === "LV" && !lv) out.push({ field: "batteryType", level: "error", message: `Battery range up to ${bHi} V is high-voltage, but the type says LV (48 V).` });
    if (s.batteryClass === "LV" && bHi <= 32)
      out.push({ field: "batteryVoltageMaxV", level: "check", message: `Battery range ${bLo}\u2013${bHi} V: this inverter takes a 24 V battery, not 48 V. Designs pair it only with 24 V batteries.` });
    if (s.batteryClass === "HV" && lv) out.push({ field: "batteryType", level: "error", message: `Battery range ${bLo}\u2013${bHi} V is a 48 V (LV) range, but the type says HV.` });
  }
  if (s.maxAcOutputA != null) {
    const expected = s.acKw * 1e3 / (s.phase === "three" ? 400 * Math.sqrt(3) : 230);
    const ratio = s.maxAcOutputA / expected;
    if (ratio < 0.85 || ratio > 1.6)
      out.push({
        field: "maxAcOutputA",
        level: "check",
        hold: true,
        message: `Max AC output ${s.maxAcOutputA} A doesn't match ${s.acKw} kW (about ${Math.round(expected * 10) / 10} A at ${s.phase === "three" ? "400 V three-phase" : "230 V"}). Check the column.`
      });
  }
  if (s.maxPvKwp < s.acKw) out.push({ field: "maxPvKw", level: "check", hold: true, message: `Max PV input ${s.maxPvKwp} kW is below the AC rating ${s.acKw} kW. Check that it is the PV (DC) input power.` });
  return out;
}
function batteryFromReading(r, who) {
  const problems = [];
  need(problems, r, ["nominalV", "ah", "kwh"]);
  if (r.maxChargeA == null || r.maxDischargeA == null)
    problems.push({ field: "maxDischargeA", level: "check", message: "Max charge/discharge current not found: battery fuse and backup checks will estimate it." });
  if (problems.some((p2) => p2.level === "missing")) return { spec: null, problems };
  const brands = (r.inverterBrandsListed ?? []).map((b2) => b2.trim()).filter(Boolean);
  const spec = {
    id: who.id,
    brand: who.brand,
    model: who.model,
    nominalV: r.nominalV,
    ah: r.ah,
    kwh: r.kwh,
    ...num3(r.maxChargeA) != null ? { maxChargeA: r.maxChargeA } : {},
    ...num3(r.maxDischargeA) != null ? { maxDischargeA: r.maxDischargeA } : {},
    ...r.ip ? { ip: r.ip.trim().toUpperCase() } : {},
    knownBrand: !!who.knownBrand,
    ...brands.length ? { inverterBrandsListed: brands } : {},
    ...num3(r.cycleLife) != null ? { cycleLife: r.cycleLife } : {},
    ...num3(r.dodPct) != null ? { dodPct: r.dodPct } : {},
    ...num3(r.warrantyYears) != null ? { warrantyYears: r.warrantyYears } : {},
    specsUnverified: true
  };
  problems.push(...batteryProblems(spec));
  return { spec, problems };
}
function batteryProblems(b2) {
  const out = [];
  const calc = b2.nominalV * b2.ah / 1e3;
  if (Math.abs(calc - b2.kwh) / b2.kwh > 0.1)
    out.push({ field: "kwh", level: "check", hold: true, message: `${b2.nominalV} V \xD7 ${b2.ah} Ah = ${r28(calc)} kWh, not ${b2.kwh} kWh. Check whether one of them is the usable or the per-module value.` });
  if (b2.nominalV < 20 || b2.nominalV > 30 && b2.nominalV < 40 || b2.nominalV > 60 && b2.nominalV < 80 || b2.nominalV > 1e3)
    out.push({ field: "nominalV", level: "error", message: `${b2.nominalV} V is not a 24 V or 48 V (LV) or a high-voltage battery.` });
  if (b2.kwh < 1 || b2.kwh > 100) out.push({ field: "kwh", level: "error", message: `${b2.kwh} kWh is outside 1\u2013100 kWh. Type kWh, not Wh.` });
  if (b2.dodPct != null && (b2.dodPct < 50 || b2.dodPct > 100)) out.push({ field: "dodPct", level: "error", message: `Depth of discharge ${b2.dodPct}% is outside 50\u2013100%.` });
  if (b2.maxChargeA != null && b2.maxDischargeA != null && b2.maxDischargeA < b2.maxChargeA * 0.5)
    out.push({ field: "maxDischargeA", level: "check", hold: true, message: "Max discharge current is much lower than max charge current. Check the columns." });
  return out;
}
function specFromReading(type, r, who) {
  if (type === "panel") return panelFromReading(r, who);
  if (type === "inverter") return inverterFromReading(r, who);
  return batteryFromReading(r, who);
}
var readingCanBeVerified = (x) => x.spec != null && !x.problems.some((p2) => p2.level !== "check");
var readingPassesAutoCheck = (x, extra = []) => x.spec != null && ![...x.problems, ...extra].some((p2) => p2.level !== "check" || p2.hold);
var autoCheckBlockers = (x, extra = []) => [...extra, ...x.problems].filter((p2) => p2.level !== "check" || p2.hold);
function emptyReading(type) {
  if (type === "panel")
    return { watts: null, vocV: null, vmpV: null, iscA: null, impA: null, tempCoeffVocPct: null, tempCoeffPmaxPct: null, maxSeriesFuseA: null, lengthMm: null, widthMm: null };
  if (type === "inverter")
    return {
      phase: null,
      acKw: null,
      batteryType: null,
      batteryVoltageMinV: null,
      batteryVoltageMaxV: null,
      maxBatteryCurrentA: null,
      mpptCount: null,
      inputsPerMppt: null,
      mpptMinV: null,
      mpptMaxV: null,
      maxDcV: null,
      maxInputCurrentPerMpptA: null,
      maxIscPerMpptA: null,
      mppts: null,
      maxPvKw: null,
      maxAcOutputA: null,
      maxAcInputA: null,
      acPassThroughA: null
    };
  return { nominalV: null, ah: null, kwh: null, maxChargeA: null, maxDischargeA: null, ip: null, cycleLife: null, dodPct: null, warrantyYears: null, inverterBrandsListed: null };
}

// src/own-equipment.ts
var r14 = (x) => Math.round(x * 10) / 10;
var pct4 = (x) => `${Math.round(x * 100)}%`;
var name = (x) => x.model.toLowerCase().startsWith(x.brand.toLowerCase()) ? x.model : `${x.brand} ${x.model}`;
function ownWiringText(strings) {
  const by = /* @__PURE__ */ new Map();
  for (const s of strings) by.set(s.mppt, [...by.get(s.mppt) ?? [], s.series]);
  return [...by.entries()].sort((a, b2) => a[0] - b2[0]).map(([m, xs]) => `MPPT ${m}: ${xs.join(" + ")}`).join(" \xB7 ");
}
var INVERTER_CODES = /^(PHASE|PV_MAX_INPUT|STRINGS_COMPLETE|MPPT_EXISTS|VOC_COLD|VMP_HOT|VMP_HIGH|ISC_MPPT|IMP_MPPT|INPUT_EXISTS|INPUT_CURRENT|STRING_TOO_LONG|BACKUP_INVERTER)/;
var BATTERY_CODES = /^(BATTERY_CLASS|BATTERY_VOLTAGE|BACKUP_BATTERY)$/;
function runOption(job, label2, eq) {
  const perOption = eq ? { ...job.perOption, [label2]: eq } : job.perOption;
  const r = computeProject({ ...job, labels: [label2], ...perOption ? { perOption } : {} });
  const o = r.options[0]?.option;
  if (!o) throw new Error(`No ${label2} option`);
  return o;
}
var fails = (o) => o.checks.filter((c) => c.status === "fail");
function checkOwnEquipment(input) {
  const { label: label2, own } = input;
  const inverters = own.inverter && !input.job.inverters.some((x) => x.id === own.inverter.id) ? [...input.job.inverters, own.inverter] : input.job.inverters;
  const job = { ...input.job, inverters };
  const base5 = job.perOption?.[label2] ?? {};
  const appOption = runOption(job, label2);
  const panel = own.panel ?? appOption.panel;
  const battery = own.battery ?? appOption.battery;
  const ownEq = {
    ...base5,
    panel,
    battery,
    // No inverter typed: the app picks the one that suits this panel and battery, as in any design.
    inverterId: own.inverter?.id ?? base5.inverterId
  };
  const option = runOption(job, label2, ownEq);
  const inv = option.inverter;
  const a = job.assumptions;
  const findings = [];
  const failed = fails(option);
  const statusOf = (code) => option.checks.find((c) => c.code === code)?.status;
  let invFix;
  const kwpDown = option.production.kWp < appOption.production.kWp * 0.95;
  const offsetDown = option.offset < appOption.offset - 0.03;
  const invProblem = failed.some((c) => INVERTER_CODES.test(c.code)) || kwpDown || offsetDown;
  if (invProblem && own.inverter) {
    const works = (o) => !fails(o).some((c) => c.code !== "BATTERY_COMPAT") && o.production.kWp >= appOption.production.kWp * 0.95;
    const sameBrand = inverters.filter((x) => x.id !== inv.id && x.brand.toLowerCase() === inv.brand.toLowerCase() && x.phase === job.supplyPhase && x.batteryClass === inv.batteryClass).sort((x, y) => x.acKw - y.acKw || (x.specsUnverified ? 1 : 0) - (y.specsUnverified ? 1 : 0));
    for (const x of sameBrand) {
      try {
        if (works(runOption(job, label2, { ...base5, panel, battery, inverterId: x.id }))) {
          invFix = { kind: "inverter", id: x.id, name: name(x) };
          break;
        }
      } catch {
      }
    }
    if (!invFix) {
      try {
        const auto = runOption(job, label2, { ...base5, panel, battery, inverterId: void 0, inverterRule: "top" });
        if (auto.inverter.id !== inv.id && works(auto)) invFix = { kind: "inverter", id: auto.inverter.id, name: name(auto.inverter) };
      } catch {
      }
    }
  }
  const listedBattery = (() => {
    const invC = withCompatibility([inv], job.compatibility)[0];
    const fitsV = (b2) => (b2.nominalV <= 60 ? "LV" : "HV") === invC.batteryClass && batteryVoltageFits(invC, b2);
    const all = input.batteries ?? [];
    const onList = all.find((b2) => b2.id !== battery.id && invC.compatibleBatteryIds.includes(b2.id) && fitsV(b2));
    return onList ? { kind: "battery", id: onList.id, name: name(onList) } : void 0;
  })();
  const seen = /* @__PURE__ */ new Set();
  for (const c of failed) {
    if (c.code === "BATTERY_COMPAT") continue;
    const group = c.code.replace(/_MPPT\d+.*$/, "");
    if (seen.has(group) && /MPPT\d/.test(c.code)) continue;
    seen.add(group);
    findings.push(failFinding(c, { inv, battery, panel, invFix, listedBattery, panels: option.production.panels, a }));
  }
  const compat = option.checks.find((c) => c.code === "BATTERY_COMPAT");
  const classOk = statusOf("BATTERY_CLASS") !== "fail" && statusOf("BATTERY_VOLTAGE") !== "fail";
  if (compat && classOk) {
    if (compat.status === "pass") findings.push({ level: "ok", text: `${name(battery)} is on ${inv.brand}'s compatibility list for the ${name(inv)}.` });
    else
      findings.push({
        level: "warn",
        text: compat.status === "warn" ? `${compat.message}` : `${name(battery)} is the right voltage for the ${name(inv)} (${batteryInputLabel(inv)}), but it is not on ${inv.brand}'s compatibility list in the app.`,
        fix: `Ask ${inv.brand} or the supplier to confirm in writing that this battery talks to this inverter (BMS over CAN or RS485).${compat.status === "fail" ? " Until then the design shows a red battery check that an engineer can override with the reason." : ""}`,
        ...listedBattery ? { use: listedBattery } : {}
      });
  }
  for (const code of ["SPECS_UNVERIFIED", "BRAND_PANEL", "BRAND_INVERTER", "BRAND_BATTERY"]) {
    const c = option.checks.find((x) => x.code === code && x.status === "warn");
    if (c)
      findings.push({
        level: "warn",
        text: c.message,
        fix: code === "SPECS_UNVERIFIED" ? "Add its datasheet so the values can be checked." : "Check that the brand has a Philippine distributor and warranty support."
      });
  }
  const appWarn = new Set(appOption.checks.filter((c) => c.status === "warn").map((c) => c.code));
  for (const c of option.checks)
    if (c.status === "warn" && !appWarn.has(c.code) && !/^(SPECS_UNVERIFIED|BRAND_|BATTERY_COMPAT)/.test(c.code)) findings.push({ level: "warn", text: c.message });
  const changes = [];
  if (!failed.length && (kwpDown || offsetDown)) {
    const inputs = totalInputs(inv);
    const short = option.skippedSurfaces.filter((x) => x.reasons.includes("too-short"));
    const surfaceName2 = (id) => job.surfaces.find((x) => x.id === id)?.name ?? id;
    const why = short.length ? ` ${short.map((x) => surfaceName2(x.surfaceId)).join(", ")} ${short.length === 1 ? "has" : "have"} too few panels for a string on this inverter: it needs at least ${short[0].minSeries} in series to stay above its ${short[0].mpptMinV} V MPPT minimum on a hot day.` : own.inverter && option.strings.length >= inputs ? ` The ${name(inv)} has ${inputs} string input${inputs === 1 ? "" : "s"}, all used.` : option.skippedSurfaces.length ? " The inverter has no free MPPT input left for some surfaces." : "";
    changes.push({
      level: "warn",
      text: `Smaller system: ${option.production.panels} panels, ${r14(option.production.kWp)} kWp, about ${pct4(option.offset)} of the bill (the app's design: ${appOption.production.panels} panels, ${r14(appOption.production.kWp)} kWp, ${pct4(appOption.offset)}).${why}`,
      ...invFix ? { fix: `For the full design use the ${invFix.name}, or accept the smaller system.`, use: invFix } : {}
    });
  }
  if (!own.inverter && option.inverter.id !== appOption.inverter.id)
    changes.push({ level: "ok", text: `Inverter: ${name(option.inverter)} suits this equipment (the app's design: ${name(appOption.inverter)}).` });
  if (option.batteryCount !== appOption.batteryCount || option.battery.id !== appOption.battery.id)
    changes.push({
      level: "ok",
      text: `Battery: ${option.batteryCount} \xD7 ${name(option.battery)} = ${r14(option.batteryKwh)} kWh (the app's design: ${appOption.batteryCount} \xD7 ${r14(appOption.battery.kwh)} kWh = ${r14(appOption.batteryKwh)} kWh).`
    });
  if (option.production.panels !== appOption.production.panels && !kwpDown && !offsetDown && !failed.length)
    changes.push({ level: "ok", text: `${option.production.panels} panels of ${panel.watts} W = ${r14(option.production.kWp)} kWp, about ${pct4(option.offset)} of the bill.` });
  findings.push(...changes);
  const range = { min: minSeries(panel, inv, a), max: maxSeries(panel, inv, a), dcLimitV: designDcLimitV(inv), mpptMinV: inv.mpptRangeV[0] };
  const wiring = ownWiringText(option.strings);
  if (!failed.length)
    findings.push({
      level: "ok",
      text: `Strings: ${wiring}. On this inverter a string of ${panel.watts} W panels can be ${range.min} to ${range.max} panels long (cold Voc under ${range.dcLimitV} V, hot Vmp above ${range.mpptMinV} V).`
    });
  const hasFail = findings.some((f2) => f2.level === "fail");
  const hasWarn = findings.some((f2) => f2.level === "warn" && !changes.includes(f2));
  const verdict = hasFail ? "no" : hasWarn ? "confirm" : changes.some((f2) => f2.level === "warn") || option.production.panels !== appOption.production.panels ? "changes" : "works";
  const combo = [own.panel && "panel", own.inverter && "inverter", own.battery && "battery"].filter(Boolean).join(", ");
  const headline = verdict === "no" ? `Does not work for this design: ${findings.filter((f2) => f2.level === "fail").length} problem${findings.filter((f2) => f2.level === "fail").length === 1 ? "" : "s"} to fix.` : verdict === "confirm" ? `Works on the numbers, but confirm the points in yellow before you buy.` : verdict === "changes" ? `Works, with changes to the design (see below).` : `Works: every safety check passes with this ${combo || "equipment"}.`;
  return { verdict, headline, findings, option, appOption, stringRange: range, wiring };
}
function failFinding(c, x) {
  const { inv, panel, invFix } = x;
  const useInv = invFix ? { use: invFix } : {};
  const otherInv = invFix ? `Use the ${invFix.name} instead.` : "Pick another inverter.";
  if (c.code === "PV_MAX_INPUT") {
    const most = Math.floor(inv.maxPvKwp * 1e3 / panel.watts + 1e-9);
    return {
      level: "fail",
      text: `Too many panels for the ${name(inv)}: the design needs ${x.panels} \xD7 ${panel.watts} W = ${r14(x.panels * panel.watts / 1e3)} kWp, the inverter takes at most ${inv.maxPvKwp} kWp (${most} panels).`,
      fix: `${otherInv} Or cut the design to ${most} panels (Max panels on the roof), which covers less of the bill.`,
      ...useInv
    };
  }
  if (c.code === "PHASE") return { level: "fail", text: c.message, fix: otherInv, ...useInv };
  if (BATTERY_CODES.test(c.code) && c.code !== "BACKUP_BATTERY")
    return {
      level: "fail",
      text: c.message,
      fix: x.listedBattery ? `Use a battery this inverter takes, e.g. the ${x.listedBattery.name}, or another inverter.` : `Use a ${batteryInputLabel(inv)} battery, or another inverter.`,
      ...x.listedBattery ? { use: x.listedBattery } : useInv
    };
  if (c.code === "BACKUP_BATTERY") return { level: "fail", text: c.message, fix: "Add a battery, or move loads off the backup panel." };
  if (c.code === "BACKUP_INVERTER") return { level: "fail", text: c.message, fix: `Move loads off the backup panel, or ${otherInv.charAt(0).toLowerCase()}${otherInv.slice(1)}`, ...useInv };
  if (c.code === "BRAND_PANEL") return { level: "fail", text: c.message, fix: "Use another panel brand." };
  if (/^(VOC_COLD|STRING_TOO_LONG|VMP_HIGH)/.test(c.code))
    return { level: "fail", text: `${c.message} The panels' voltage in series is too high for this inverter.`, fix: otherInv, ...useInv };
  if (/^(STRINGS_COMPLETE|VMP_HOT|MPPT_EXISTS|INPUT_EXISTS)/.test(c.code))
    return { level: "fail", text: `${c.message} This inverter can't string all the panels the design needs.`, fix: otherInv, ...useInv };
  if (/^(ISC_MPPT|INPUT_CURRENT)/.test(c.code)) return { level: "fail", text: `${c.message} The panels' current is too high for one input.`, fix: otherInv, ...useInv };
  return { level: "fail", text: c.message, ...INVERTER_CODES.test(c.code) ? { fix: otherInv, ...useInv } : {} };
}
export {
  AC_BREAKERS_A,
  APPLIANCE_PRESETS,
  APPLICANT_LABEL,
  ATS_A,
  BACKUP_LOAD_PRESETS,
  BATTERY_CABLE_A,
  BOM_ITEMS,
  CLASS_T_FUSES_A,
  COMMISSIONING_RULES_CHECKED,
  DC_MCCB_A,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_BACKUP_EFFICIENCY,
  DEFAULT_FINANCING_PLANS,
  DEFAULT_LOAD_ALLOWANCE,
  DEFAULT_MONEY_ASSUMPTIONS,
  DEFAULT_MOUNTING,
  DEFAULT_PRICING,
  DEFAULT_PROPOSAL_FINANCING,
  DEFAULT_PROPOSAL_SETTINGS,
  DEFAULT_RUNS,
  DEFAULT_TC_VOC_PCT,
  DEFAULT_TERMS,
  EARTH_TARGET_OHM,
  ELECTRIC_UTILITIES,
  ENGINE_VERSION,
  EXPORT_CREDIT_NOTE,
  FINANCING_AS_OF,
  FIT_CLEARANCE_MM,
  FIT_GAP_MM,
  FIT_TYPHOON_CLEARANCE_MM,
  GENERATION_SHARE_ESTIMATE,
  IDEAL_ROOF,
  INSTALLATION_LABEL,
  INSTALL_TOOLS,
  ISLAND_GROUPS,
  LOAD_PROFILES,
  LOAD_PROFILE_NAMES,
  MATCH_TOLERANCE_V,
  MERALCO_FIXED_CHARGES_DATE,
  MERALCO_FIXED_CHARGES_PHP,
  MERALCO_HOSTING_1PH,
  MERALCO_NM_CHECKED,
  MERALCO_NM_FORMS,
  MERALCO_NM_SOURCE,
  MOBILIZATION_TIERS,
  MONTH_SEASON,
  NET_METERING_CAP_KW,
  OLD_PRICE_DAYS,
  OPTION_LABELS,
  OTHER_UTILITY_ID,
  PACK_SHEETS,
  PAGE_H,
  PAGE_W,
  PEE_DISCLAIMER,
  PH_REGIONS,
  PH_WARRANTY,
  PRICE_GROUPS,
  PV_CABLE_MM2,
  RECOMMENDED_LABOR,
  RECOMMENDED_PERMITS,
  RHO_CU_75,
  SEASONS,
  SEASON_PSH_FACTOR,
  SHEET_TITLES,
  STANDARD_PANEL_WIDTH_MM,
  StringAllocator,
  THHN_A,
  TIER1_LIST,
  acProtection,
  applianceFromPreset,
  applianceKwh,
  applyLoadList,
  areaLabel,
  assessEarthing,
  assessString,
  assessStrings,
  atLeastHoursText,
  autoCheckBlockers,
  backupChecks,
  backupDailyKwh,
  backupLoadKwOf,
  backupLoadsFromAppliances,
  backupRunningKw,
  batteryAlternatives,
  batteryCableFor,
  batteryCableMm2,
  batteryCapBySurplus,
  batteryFill,
  batteryFit,
  batteryFromReading,
  batteryInputLabel,
  batteryKwhForTarget,
  batteryLifetimeCycles,
  batteryOutdoorRated,
  batteryProblems,
  batteryProtection,
  batteryVoltageFits,
  billProjection,
  billRecommendation,
  blockingFailures,
  brownoutBackup,
  buildBom,
  buildQuoteDocument,
  bypassSwitchA,
  capFirst,
  primetech_2026_11_28_exports as catalog,
  checkOwnEquipment,
  chosenInverters,
  cleanBackupLoads,
  cleanLoadList,
  clientPricing,
  clientText,
  computeProject,
  consumptionFromBillPhp,
  consumptionFromBills,
  consumptionFromMonthlyKwh,
  dah_2026_11_30_exports as dah,
  datasheets_2026_11_30_exports as datasheets,
  datasheets_2026_12_01_exports as datasheets202612,
  dayCaption,
  dcSpdClassV,
  defaultNetMeteringForm,
  defaultOrientationFactor,
  designDcLimitV,
  deye_2026_11_30_exports as deye,
  deye_sg01lp1_2026_11_30_exports as deye12,
  deye_2026_12_01_exports as deye202612,
  deye_am3_12k_2026_12_07_exports as deyeAm3,
  drawingSet,
  drawingSetHtml,
  dyness_2026_11_29_exports as dyness,
  dyness_powerbrick_2026_12_01_exports as dynessPowerbrick,
  egcMm2,
  emptyReading,
  equalSplits,
  equipmentCards,
  equipmentCostPhp,
  expectedIscAt,
  expectedStrings,
  expectedVocAt,
  exportCreditDefault,
  extraBatteryPayback,
  fillSurfaces,
  financingLine,
  financingRows,
  fitRectangle,
  fixedChargesOf,
  goodwe_6k_2026_11_30_exports as goodwe6k,
  hotVmpFactor,
  hourlyModel,
  hoursText,
  includedLines,
  insulationTest,
  inverterBatteryFit,
  inverterCurrents,
  inverterFromReading,
  inverterPrices,
  inverterProblems,
  isMeralco,
  isNetMetering,
  islandName,
  jinko_590_2026_11_30_exports as jinko590,
  loadDay,
  loadListSummary,
  matchChecks,
  maxSeries,
  minQtyNote,
  minSeries,
  minimumKwp,
  moneyAssumptionLines,
  moneyStory,
  monthlyPayment,
  mountingQuantities,
  mpptLimits,
  namedStrings,
  nearZeroBill,
  nearZeroClientLine,
  netMeteringPackHtml,
  netMeteringSystem,
  netMeteringWarnings,
  nightCoverage,
  nthBattery,
  offers_2026_11_30_exports as offers,
  offset,
  optionLaborPhp,
  optionPermitsPhp,
  optionTotals,
  ownWiringText,
  panelCode,
  panelFromReading,
  panelLabel,
  panelProblems,
  panelsForKwp,
  parseFinancingPlans,
  parsePricingTerms,
  parseProposalSettings,
  paybackOf,
  paybackYears,
  perOptionOf,
  phWarrantyOf,
  pickPrices,
  planTermsText,
  possessive,
  priceDateLine,
  priceLine,
  production,
  proposalFinancing,
  proposalStory,
  proposeStrings,
  protectionChecks,
  quoteBrownoutFrom,
  quoteNearZeroFrom,
  quoteOptionFromProject,
  quoteTarget,
  quoteTotals,
  rankBatteries,
  rccbRatingA,
  readingCanBeVerified,
  readingFieldLabel,
  readingPassesAutoCheck,
  recommendBattery,
  recommendPanel,
  recommendPanelForJob,
  regionOf,
  regionalOffers,
  repeatedOptions,
  rowLengthMm,
  rowsFromArrays,
  runSafetyChecks,
  runnerUps,
  sameOrientation,
  savings,
  schematic,
  schematicHtml,
  scopeOfWork,
  secondBattery,
  servesRegion,
  simulateDay,
  sizeOptions,
  skewOf,
  slopeLength,
  sofar_2026_11_30_exports as sofar,
  solarDay,
  solarShape,
  specFromReading,
  specificYield,
  standardLaborPhp,
  standardPermitsPhp,
  starterLoadList,
  stringFuseA,
  stringVmpHot,
  stringVocCold,
  suitableInverters,
  summariseMppts,
  surplus,
  taxOf,
  tier1ListName,
  tierEquipment,
  toDesignBundle,
  totalBom,
  totalInputs,
  totalTaxLine,
  transferSwitch,
  turnkeyPricing,
  twoStageSavings,
  unresolvedReds,
  utilitiesForRegion,
  utilityAssumptions,
  utilityById,
  utilityFromBill,
  utilityMatches,
  utilityOf,
  utilityOutsideRegion,
  utilityShort,
  voltageDropPct,
  withAssumptions,
  withCompatibility,
  worst
};
