// GENERATED from packages/solar-engine by `npm run bundle:edge -w @armino4/solar-engine`. Do not edit.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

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
  backupLoadKw: 3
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
  const need = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
  return Math.max(1, Math.ceil(need / (panel.vmpV * hotVmpFactor(panel, a))));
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
  let n = 0;
  for (let m = 1; m <= inv.mpptCount; m++) n += mpptLimits(inv, m).inputs;
  return n;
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
        const n = ss.filter((s) => s.input === i).length;
        return { input: i, strings: n, iscA: n * panel.iscA, impA: n * panel.impA };
      }),
      surfaceIds: [...new Set(ss.map((s) => s.surfaceId))]
    };
  });
}
function sameOrientation(x, y) {
  if (x.orientationFactor !== y.orientationFactor) return false;
  return x.direction === y.direction || x.direction === "unknown" || y.direction === "unknown";
}
function equalSplits(n, nMin, nMax) {
  const out = [];
  for (let k = 1; k <= n; k++) if (n % k === 0 && n / k >= nMin && n / k <= nMax) out.push({ k, len: n / k });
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
  fit(surface, n) {
    const cap = (s) => mpptLimits(this.inv, s.mppt).inputs;
    const maxA = (s) => mpptLimits(this.inv, s.mppt).maxInputCurrentA;
    const compatible = (s, len) => s.used === 0 || s.len === len && s.used < cap(s) && s.surfaces.every((x) => sameOrientation(x, surface));
    const splits = equalSplits(n, this.nMin, this.nMax);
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
          const n2 = Math.min(left, room(s) - (take.get(s.mppt) ?? 0));
          if (n2 > 0) {
            take.set(s.mppt, (take.get(s.mppt) ?? 0) + n2);
            left -= n2;
          }
        }
      }
      const parts = [...take].map(([mppt, n2]) => ({ mppt, k: n2 }));
      const clippedParts = parts.filter((x) => clipped(this.slots[x.mppt - 1], x.k)).length;
      if (left === 0 && parts.length > 1 && (!fallback || clippedParts === 0)) return { len, parts };
    }
    return fallback;
  }
  /** An MPPT is free, or one already holds only panels facing the same way and has an input left. */
  hasRoomFor(surface) {
    return this.slots.some((s) => s.used === 0 || s.used < mpptLimits(this.inv, s.mppt).inputs && s.surfaces.every((x) => sameOrientation(x, surface)));
  }
  place(surface, n) {
    const f = this.fit(surface, n);
    if (!f) return false;
    for (const part of f.parts) {
      const slot = this.slots[part.mppt - 1];
      for (let i = 0; i < part.k; i++) {
        slot.used += 1;
        this.strings.push({ surfaceId: surface.id, series: f.len, mppt: part.mppt, input: slot.used });
      }
      slot.len = f.len;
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

// src/checks.ts
var r1 = (x) => Math.round(x * 10) / 10;
var DEFAULT_BACKUP_LOAD_KW = 3;
function backupChecks(inv, a, battery, batteryCount = 0) {
  const load = a.backupLoadKw ?? DEFAULT_BACKUP_LOAD_KW;
  const out = [];
  if (!inv.batteryClass) return out;
  if (load > inv.acKw) {
    out.push({ code: "BACKUP_INVERTER", status: "fail", value: load, limit: inv.acKw, message: `Backup load ${r1(load)} kW is more than ${inv.model} can supply (${inv.acKw} kW). Move loads off the backup panel or use a bigger inverter.` });
  } else if (load > 0.8 * inv.acKw) {
    out.push({ code: "BACKUP_INVERTER", status: "warn", value: load, limit: r1(0.8 * inv.acKw), message: `Backup load ${r1(load)} kW is over 80% of ${inv.acKw} kW. Motor starts (aircon, pump, ref) may trip the backup output.` });
  } else {
    out.push({ code: "BACKUP_INVERTER", status: "pass", value: load, limit: inv.acKw, message: `${inv.model} can carry the ${r1(load)} kW backup load.` });
  }
  if (battery && batteryCount > 0 && battery.maxDischargeA) {
    const kw = r1(battery.nominalV * battery.maxDischargeA * batteryCount / 1e3);
    out.push(
      load > kw ? { code: "BACKUP_BATTERY", status: "fail", value: load, limit: kw, message: `${batteryCount} \xD7 ${battery.model} can discharge ${kw} kW, less than the ${r1(load)} kW backup load.` } : { code: "BACKUP_BATTERY", status: "pass", value: load, limit: kw, message: `Batteries can discharge ${kw} kW for the ${r1(load)} kW backup load.` }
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
        message: ok ? `Battery ${b2.nominalV} V is inside the inverter's battery range.` : `Battery ${b2.nominalV} V is outside ${lo}\u2013${hi} V.`
      });
    }
    const listed = inv.compatibleBatteryIds.includes(b2.id);
    const claimed = !listed && (b2.inverterBrandsListed ?? []).some((x) => x.toLowerCase() === inv.brand.toLowerCase());
    push({
      code: "BATTERY_COMPAT",
      status: listed ? "pass" : claimed ? "warn" : "fail",
      value: b2.model,
      limit: "inverter compatibility list",
      message: listed ? `${b2.model} is on the ${inv.model} compatibility list.` : claimed ? `${b2.brand}'s datasheet lists ${inv.brand} as compatible, but ${b2.model} is not yet confirmed on ${inv.brand}'s own list for the ${inv.model} \u2014 confirm in writing before installing.` : `${b2.model} is not confirmed on the ${inv.model} compatibility list \u2014 get written confirmation${(c.batteryCount ?? 1) > 1 ? ` for ${c.batteryCount} in parallel` : ""}.`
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
  const kwp = c.totalPanels * panel.watts / 1e3;
  push({
    code: "PV_MAX_INPUT",
    status: kwp <= inv.maxPvKwp ? "pass" : "fail",
    value: r1(kwp),
    limit: inv.maxPvKwp,
    message: `PV ${r1(kwp)} kWp vs inverter max ${inv.maxPvKwp} kWp (ratio ${(kwp / inv.acKw).toFixed(2)}\xD7).`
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
      value: r1(m.vocColdV),
      limit: limitV,
      message: `MPPT ${m.mppt}: cold Voc ${r1(m.vocColdV)} V vs limit ${limitV} V${inv.standbyDcV ? " (standby threshold)" : ""}.`
    });
    const vmpMinNeeded = inv.mpptRangeV[0] * (1 + a.mpptMinMargin);
    push({
      code: `VMP_HOT_MPPT${m.mppt}`,
      status: m.vmpHotV >= vmpMinNeeded ? "pass" : m.vmpHotV >= inv.mpptRangeV[0] ? "warn" : "fail",
      value: r1(m.vmpHotV),
      limit: `${inv.mpptRangeV[0]}\u2013${inv.mpptRangeV[1]} V`,
      message: `MPPT ${m.mppt}: hot Vmp ${r1(m.vmpHotV)} V vs MPPT window ${inv.mpptRangeV[0]}\u2013${inv.mpptRangeV[1]} V.`
    });
    const maxVmpStc = Math.max(...m.strings.map((s) => s.series * panel.vmpV));
    if (maxVmpStc > inv.mpptRangeV[1])
      push({ code: `VMP_HIGH_MPPT${m.mppt}`, status: "fail", value: r1(maxVmpStc), limit: inv.mpptRangeV[1], message: `MPPT ${m.mppt}: Vmp ${r1(maxVmpStc)} V above MPPT max.` });
    const lim = mpptLimits(inv, m.mppt);
    push({
      code: `ISC_MPPT${m.mppt}`,
      status: m.iscTotalA <= lim.maxIscA ? "pass" : "fail",
      value: r1(m.iscTotalA),
      limit: lim.maxIscA,
      message: `MPPT ${m.mppt}: ${m.strings.length} string(s), Isc ${r1(m.iscTotalA)} A vs max ${lim.maxIscA} A.`
    });
    push({
      code: `IMP_MPPT${m.mppt}`,
      status: m.impTotalA <= lim.maxInputCurrentA ? "pass" : "warn",
      value: r1(m.impTotalA),
      limit: lim.maxInputCurrentA,
      message: `MPPT ${m.mppt}: operating current ${r1(m.impTotalA)} A vs max input ${lim.maxInputCurrentA} A${m.impTotalA > lim.maxInputCurrentA ? " (clipped)" : ""}.`
    });
    for (const p2 of m.perInput) {
      if (p2.input > lim.inputs)
        push({ code: `INPUT_EXISTS_MPPT${m.mppt}`, status: "fail", value: p2.input, limit: lim.inputs, message: `MPPT ${m.mppt} has only ${lim.inputs} input(s).` });
      if (inv.maxInputCurrentPerInputA != null && p2.impA > inv.maxInputCurrentPerInputA)
        push({
          code: `INPUT_CURRENT_MPPT${m.mppt}_IN${p2.input}`,
          status: "fail",
          value: r1(p2.impA),
          limit: inv.maxInputCurrentPerInputA,
          message: `MPPT ${m.mppt} input ${p2.input}: ${p2.strings} strings paralleled = ${r1(p2.impA)} A on a ${inv.maxInputCurrentPerInputA} A input \u2014 put each string on its own input.`
        });
    }
    const lengths = new Set(m.strings.map((s) => s.series));
    if (m.strings.length > 1 && lengths.size > 1)
      push({ code: `PARALLEL_LENGTH_MPPT${m.mppt}`, status: "fail", value: [...lengths].join("/"), message: `MPPT ${m.mppt}: parallel strings have different lengths.` });
    const surf = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)).filter((x) => !!x);
    const names = m.surfaceIds.map((id) => c.surfaces.find((s) => s.id === id)?.name ?? id);
    const known = new Set(surf.filter((s) => s.direction !== "unknown").map((s) => s.direction));
    const factors = new Set(surf.map((s) => s.orientationFactor));
    if (known.size > 1 || factors.size > 1)
      push({
        code: `ORIENTATION_MPPT${m.mppt}`,
        status: "fail",
        value: names.join(" + "),
        message: `MPPT ${m.mppt} mixes surfaces with different orientation (${names.join(", ")}). Doc 02: different directions \u2192 different MPPTs.`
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
  const a = p2.assumptions;
  const into = p2.surplusKwh * a.chargeEfficiency;
  const one = p2.unitKwh * a.batteryDoD;
  const cap = p2.capAtNightNeed ? p2.nightNeedKwh : Infinity;
  const extra = Math.max(0, Math.min(into, 2 * one, cap) - Math.min(into, one, cap));
  const monthlySavingPhp = extra * a.ratePhpPerKwh * a.daysPerMonth;
  const paybackYears2 = monthlySavingPhp > 0 ? p2.unitPricePhp / (monthlySavingPhp * 12) : Infinity;
  const verdict = paybackYears2 <= 2.5 ? "worth it" : paybackYears2 <= 4 ? "borderline" : "not worth it";
  return {
    extraShiftedKwhPerDay: extra,
    monthlySavingPhp,
    paybackYears: paybackYears2,
    verdict,
    firstFills: into > one,
    firstRunsOut: p2.nightNeedKwh > one
  };
}
function batteryFill(p2) {
  const a = p2.assumptions;
  const needKwh = p2.batteryKwh * a.batteryDoD / a.chargeEfficiency;
  const chargeKw = Math.min(p2.kWp * a.derating * p2.weather - p2.dayKwh / 12, p2.inverterKw);
  if (chargeKw <= 0 || needKwh <= 0) return { hours: null, fills: false, reached: 0, chargeKw: Math.max(0, chargeKw) };
  const hours = needKwh / chargeKw;
  return { hours, fills: hours <= a.peakSunHours + 1e-9, reached: Math.min(1, chargeKw * a.peakSunHours / needKwh), chargeKw };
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
  const sp2 = (n) => n + Math.round(n * opt.sparesPct);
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
      const n = Math.ceil(left / (nRows - r));
      rows.push({ surfaceId: a.surfaceId, panels: n, orientation: "portrait" });
      left -= n;
    }
  }
  return rows;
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
  return p2.minQty && qty < p2.minQty ? { note: `${p2.supplier} gives this price from ${p2.minQty} pcs; this job needs ${qty}. Ask for the per-piece price.` } : {};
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

// src/savings.ts
function savings(p2) {
  const a = p2.assumptions;
  const direct = Math.min(p2.productionKwhPerDay, p2.dayLoadKwh);
  const surplus2 = Math.max(0, p2.productionKwhPerDay - p2.dayLoadKwh);
  const shifted = Math.min(surplus2 * a.chargeEfficiency, p2.batteryKwh * a.batteryDoD, p2.nightLoadKwh);
  const self = direct + shifted;
  const monthlySavingPhp = self * a.ratePhpPerKwh * a.daysPerMonth;
  const usage = p2.dayLoadKwh + p2.nightLoadKwh;
  return {
    directKwhPerDay: direct,
    shiftedKwhPerDay: shifted,
    selfConsumedKwhPerDay: self,
    wastedKwhPerDay: Math.max(0, surplus2 - shifted / a.chargeEfficiency),
    monthlySavingPhp,
    billCoverage: usage > 0 ? self / usage : 0,
    paybackYears: monthlySavingPhp > 0 ? p2.installedCostPhp / (monthlySavingPhp * 12) : Infinity
  };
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

// src/quote-doc.ts
var RECOMMENDED_LABOR = { perKwpPhp: 0, fixedPhp: 0, pctOfEquipment: 0.1 };
var RECOMMENDED_PERMITS = { fixedPhp: 0, pctOfEquipment: 0.04 };
var up100 = (x) => x > 0 ? Math.ceil(x / 100 - 1e-9) * 100 : 0;
var standardLaborPhp = (r, kWp, equipmentPhp = 0) => up100(r.perKwpPhp * kWp + r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);
var standardPermitsPhp = (r, equipmentPhp) => up100(r.fixedPhp + (r.pctOfEquipment ?? 0) * equipmentPhp);
var DEFAULT_TERMS = {
  markupPct: 0.2,
  laborPhp: 0,
  permitsPhp: 0,
  contingencyPct: 0.05,
  validityDays: 15,
  warranties: {}
};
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
var peso = (x) => "\u20B1" + x.toLocaleString("en-PH", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
var pct = (x) => `${Math.round(x * 100)}%`;
var r2 = (x) => Math.round(x * 100) / 100;
var to12h = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
var equipmentCostPhp = (o) => r2(o.lines.reduce((s, l) => s + (l.unitPricePhp ?? 0) * l.qty, 0));
var optionLaborPhp = (o, t) => t.laborRates ? standardLaborPhp(t.laborRates, o.kWp, o.equipmentPhp ?? 0) : t.laborPhp;
var optionPermitsPhp = (o, t) => t.permitRates ? standardPermitsPhp(t.permitRates, o.equipmentPhp ?? 0) : t.permitsPhp;
function optionTotals(o, t) {
  const equipmentPhp = equipmentCostPhp(o);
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
var systemLine = (o) => `${o.panels} \xD7 ${o.panelName} = ${o.kWp.toFixed(2)} kWp`;
var batteryLine = (o) => o.batteryCount > 0 && o.batteryName ? `${o.batteryCount} \xD7 ${o.batteryName} = ${o.batteryKwh.toFixed(1)} kWh` : "None";
var nightLine = (o) => o.batteryCount === 0 ? "No battery" : o.lastsNight ? "Whole night (6 pm to 6 am) on an average day" : `${pct(o.nightShareCovered)} of night use${o.runsOutAt ? `, lasts until about ${to12h(o.runsOutAt)}` : ""}`;
function buildQuoteDocument(i) {
  const t = i.terms;
  const sel = i.options.find((o) => o.label === i.selected);
  if (!sel) throw new Error(`Option ${i.selected} is not saved`);
  const totals = optionTotals(sel, t);
  const reds = unresolvedReds(sel);
  const sections = /* @__PURE__ */ new Map();
  for (const l of sel.lines) {
    if (l.qty <= 0) continue;
    const name = SECTION_NAMES[l.section] ?? l.section;
    if (!sections.has(name)) sections.set(name, []);
    sections.get(name).push({ description: l.description, qty: l.qty });
  }
  const unpriced = sel.lines.filter((l) => l.qty > 0 && l.unitPricePhp == null).length;
  const w = t.warranties;
  const manuf = "Per manufacturer's warranty";
  return {
    quoteNo: i.quoteNo,
    issuedOn: t.issuedOn,
    validUntil: totals.validUntil ?? t.issuedOn,
    company: i.company,
    client: i.client,
    selected: sel.label,
    draft: reds.length > 0,
    draftReasons: reds.map((c) => c.message),
    summary: i.options.map((o) => {
      const ot = optionTotals(o, t);
      return {
        label: o.label,
        system: systemLine(o),
        battery: batteryLine(o),
        offset: o.offset,
        monthlySavingPhp: o.monthlySavingPhp,
        totalPhp: ot.totalPhp,
        paybackYears: paybackYears(ot.totalPhp, o.monthlySavingPhp),
        blocked: unresolvedReds(o).length > 0
      };
    }),
    system: [
      { label: "Solar panels", value: systemLine(sel) },
      { label: "Inverter", value: sel.inverterName },
      { label: "Battery", value: batteryLine(sel) },
      { label: "Expected production", value: `${sel.dailyKwh.toFixed(1)} kWh/day, about ${Math.round(sel.monthlyKwh).toLocaleString("en-PH")} kWh/month` },
      { label: "Share of your use", value: pct(sel.offset) },
      { label: "Night coverage", value: nightLine(sel) }
    ],
    equipment: [...sections].map(([section, items]) => ({ section, items })),
    price: [
      { label: "Equipment and materials", amountPhp: r2(totals.equipmentPhp + totals.markupPhp) },
      { label: "Installation labour", amountPhp: totals.laborPhp },
      { label: "Permits and processing", amountPhp: totals.permitsPhp },
      { label: "Contingency", amountPhp: totals.contingencyPhp }
    ].filter((p2) => p2.amountPhp > 0 || p2.label === "Equipment and materials"),
    totals,
    savings: [
      { label: "Current bill", value: `${peso(i.monthlyBillPhp)}/month (${Math.round(i.monthlyUseKwh).toLocaleString("en-PH")} kWh)` },
      { label: "Estimated saving", value: `${peso(sel.monthlySavingPhp)}/month, ${peso(sel.monthlySavingPhp * 12)}/year` },
      { label: "Share of the bill covered", value: pct(sel.billCoverage) },
      {
        label: "Simple payback",
        value: paybackYears(totals.totalPhp, sel.monthlySavingPhp) != null ? `${paybackYears(totals.totalPhp, sel.monthlySavingPhp)} years on the total price` : "n/a"
      }
    ],
    overrides: sel.checks.filter((c) => c.status === "fail" && c.override).map((c) => ({ message: c.message, by: c.override.by, reason: c.override.reason, at: c.override.at.slice(0, 10) })),
    warranties: [
      { label: "Solar panels", value: w.panels?.trim() || manuf },
      { label: "Inverter", value: w.inverter?.trim() || manuf },
      { label: "Battery", value: w.battery?.trim() || manuf },
      { label: "Workmanship", value: w.workmanship?.trim() || "To be confirmed by the installer" }
    ],
    assumptions: [
      `Meralco rate \u20B1${i.assumptions.ratePhpPerKwh.toFixed(2)}/kWh (${i.assumptions.rateDate}); peak sun ${i.assumptions.peakSunHours} h/day; system derating ${pct(i.assumptions.derating)}.`,
      `Night use (6 pm to 6 am) taken as ${pct(i.assumptions.nightShare)} of daily use. Zero export: savings count only energy used on site, no net metering.`,
      `Equipment prices as of ${[...new Set(sel.lines.map((l) => l.priceDate).filter(Boolean))].sort().pop() ?? i.terms.issuedOn}.${unpriced ? ` Includes ${unpriced} minor item(s) sourced locally.` : ""}`
    ],
    notes: t.notes?.trim() || null,
    disclaimers: [
      "Production and savings are estimates from the assumptions above; actual results depend on weather, shading and how the household uses power.",
      "Final design is subject to a site survey. " + PEE_DISCLAIMER,
      "Prices are valid until the date shown at the top of this quotation and may change after that."
    ],
    snapshot: { designId: sel.designId, terms: t, totals, lines: sel.lines }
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

// src/sizing.ts
function runnerUps(ranked, chosen, brand, n = 2) {
  const rest = ranked.filter((x) => x !== chosen);
  const out = [];
  const seen = new Set(chosen ? [brand(chosen).toLowerCase()] : []);
  for (const x of rest) {
    if (out.length >= n) break;
    if (!seen.has(brand(x).toLowerCase())) {
      out.push(x);
      seen.add(brand(x).toLowerCase());
    }
  }
  for (const x of rest) if (out.length < n && !out.includes(x)) out.push(x);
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
    for (let n2 = 1; n2 <= s.maxPanels; n2++) if (alloc.fit(s, n2)) options.push(n2);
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
    const need = Math.ceil(remaining / (perPanel * s.orientationFactor) - 1e-9);
    const n = options.find((x) => x >= need) ?? options[options.length - 1];
    alloc.place(s, n);
    arrays.push({ surfaceId: s.id, panels: n });
    remaining -= n * perPanel * s.orientationFactor;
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
  const all = input.inverters.filter((i) => i.phase === input.supplyPhase && i.batteryClass != null).filter((i) => i.batteryClass === (b2.nominalV <= 60 ? "LV" : "HV"));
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
  const placed = (inv) => fillSurfaces(targetDailyKwh, input.surfaces, input.panel, inv, input.assumptions).arrays.reduce((n, x) => n + x.panels, 0);
  let best = first;
  let most = placed(first);
  for (const inv of largestPerBrand) {
    const n = placed(inv);
    if (n > most) [best, most] = [inv, n];
  }
  return best;
}
function buildOption(label, targetOffset, input) {
  const { consumption: c, surfaces, panel, battery, assumptions: a } = input;
  const provisional = provisionalInverter(c.dailyKwh * targetOffset, input);
  let { arrays, limitedBySite, skipped } = fillSurfaces(c.dailyKwh * targetOffset, surfaces, panel, provisional, a);
  let prod = production(arrays, surfaces, panel, a);
  let sur = surplus(prod.dailyKwh, c.dayKwh);
  const unit = battery.kwh;
  let batteryCount;
  if (label === "Good") batteryCount = 1;
  else if (label === "Better") {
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
  }
  const batteryKwh = batteryCount * unit;
  const inverter = pickInverterForArrays(prod.kWp, arrays, input);
  const { strings, unstrung } = proposeStrings(arrays, surfaces, panel, inverter, a);
  const takesAll = (i) => i.maxPvKwp >= prod.kWp && proposeStrings(arrays, surfaces, panel, i, a).unstrung.length === 0;
  const inverterRunnerUps = runnerUps(
    // Only inverters the battery maker names (or better), so a runner-up doesn't bring a red check.
    rankedInverters(input).filter(
      (i) => i === inverter || inverterBatteryFit(i, battery) <= Math.max(1, inverterBatteryFit(inverter, battery)) && takesAll(i)
    ),
    inverter,
    (i) => i.brand
  );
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
  return {
    label,
    targetOffset,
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
    checks,
    limitedBySite,
    skippedSurfaces: skipped,
    inverterRunnerUps,
    assumptions: a
  };
}
function sizeOptions(input) {
  const a = input.assumptions;
  return [
    buildOption("Good", a.targetOffsetGood, input),
    buildOption("Better", a.targetOffsetBetter, input),
    buildOption("Best", a.targetOffsetBest, input)
  ];
}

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
var STANDARD_FUSES_A = [10, 12, 15, 16, 20, 25, 30, 32];
function stringFuseA(panel) {
  const min = 1.56 * panel.iscA;
  const f = STANDARD_FUSES_A.find((x) => x >= min);
  if (f == null) return null;
  if (panel.maxSeriesFuseA != null && f > panel.maxSeriesFuseA) return null;
  return f;
}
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
function currents(inv) {
  const t = INVERTER_CURRENTS[inv.id];
  return {
    maxAcOutputA: inv.maxAcOutputA ?? t?.maxAcOutputA,
    maxAcInputA: inv.maxAcInputA ?? t?.maxAcInputA,
    acPassThroughA: inv.acPassThroughA ?? t?.acPassThroughA,
    maxBatteryCurrentA: inv.maxBatteryCurrentA ?? t?.maxBatteryCurrentA
  };
}
function batteryProtection(inv, battery, batteryCount) {
  const invA = currents(inv).maxBatteryCurrentA ?? inv.acKw * 1e3 / 48;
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
  const c = currents(inv);
  const currentA = Math.max(c.maxAcOutputA ?? rated, c.maxAcInputA ?? rated);
  const needA = 1.25 * currentA;
  const wire = THHN_A.find(([, a]) => a >= needA - 1e-9) ?? THHN_A[THHN_A.length - 1];
  return { currentA, needA, breakerA: nextUp(AC_BREAKERS_A, needA), mm2: wire[0], wireA: wire[1], passThroughA: c.acPassThroughA };
}
function buildBom(i) {
  const p2 = i.prices;
  const lines = [];
  const add = (l) => {
    if (l.qty > 0) lines.push(l);
  };
  const elsewhere = (itemId, description, qty, section, priceIds = [itemId]) => {
    const pr = priceIds.map((id) => p2.find((x) => x.itemId === id)).find(Boolean);
    return pr ? { itemId, description: `${pr.description} (${description})`, section, qty, unitPricePhp: pr.unitPricePhp, supplier: pr.supplier, source: "engine", priceDate: pr.priceDate, ...minQtyNote(pr, qty) } : { itemId, description, section, qty, unitPricePhp: null, supplier: null, source: "engine" };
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
  const rolls = Math.ceil(nStrings * runM / 100);
  add(priceLine(BOM_ITEMS.dc6Red, rolls, "dc", p2));
  add(priceLine(BOM_ITEMS.dc6Black, rolls, "dc", p2));
  add(priceLine(BOM_ITEMS.mc4, 4 * nStrings, "dc", p2));
  const mppts = new Set(i.strings.map((s) => s.mppt)).size;
  const maxVoc = Math.max(0, ...i.strings.map((s) => stringVocCold(s.series, i.panel, i.assumptions)));
  const fuse = stringFuseA(i.panel);
  add(elsewhere("pv-string-fuse", fuse ? `gPV string fuse ${fuse} A, 1000 V DC, with holder` : "gPV string fuse \u2014 no standard size fits, check panel datasheet", 2 * nStrings, "protection", fuse ? [`pv-string-fuse-${fuse}`] : []));
  add(elsewhere("dc-isolator", "DC isolator 1000 V, \u2265 32 A, 2-pole", mppts, "protection"));
  const spdV = Math.ceil(1.2 * maxVoc);
  add(elsewhere("dc-spd", `DC SPD Type 2, Ucpv \u2265 ${spdV} V, Imax 40 kA`, mppts, "protection", [...spdV <= 600 ? ["dc-spd-600v"] : [], ...spdV <= 800 ? ["dc-spd-800v"] : []]));
  if (i.battery && i.batteryCount > 0) {
    const b2 = batteryProtection(i.inverter, i.battery, i.batteryCount);
    const amps = `${Math.round(b2.currentA)} A \xD7 1.25 = ${Math.round(b2.needA)} A`;
    add(elsewhere("battery-cable", `Battery cable ${b2.mm2} mm\xB2 flexible copper (${amps}; \u2248 ${b2.cableA} A at 40 \xB0C), red + black, < 2 m each, equal lengths \u2014 m`, 4 * i.batteryCount, "protection", [`battery-cable-${b2.mm2}`]));
    add(elsewhere("battery-mccb", `DC MCCB 2-pole ${b2.mccbA} A at inverter (${amps})`, 1, "protection", [`battery-mccb-${b2.mccbA}`, ...b2.mccbA === 250 ? ["battery-mccb"] : []]));
    add(elsewhere("battery-fuse", `Class T / NH fuse ${b2.fuseA} A with holder, per battery (\u2265 1.25 \xD7 battery max current)`, i.batteryCount, "protection"));
    if (i.batteryCount > 1) add(elsewhere("battery-busbar", `Busbar \u2265 ${Math.max(400, b2.mccbA)} A for parallel battery packs`, 1, "protection"));
  }
  const ac = acProtection(i.inverter);
  const acAmps = `${Math.round(ac.currentA * 10) / 10} A \xD7 1.25 = ${Math.round(ac.needA)} A`;
  const pass = ac.passThroughA ? `; whole house through the inverter: size to the main breaker, up to the ${ac.passThroughA} A pass-through` : "";
  add(elsewhere(`ac-mcb-${ac.breakerA}`, `MCB ${ac.breakerA} A 2-pole, grid and load ports (${acAmps}, essential-loads panel${pass})`, 2, "ac"));
  add(elsewhere(`thhn-${ac.mm2}`, `THHN ${ac.mm2} mm\xB2 (L + N, ${ac.wireA} A at 75 \xB0C) \u2014 m`, 20, "ac"));
  add(elsewhere("thhn-8-green", "THHN 8.0 mm\xB2 green (equipment ground) \u2014 m", 20, "earthing"));
  add(elsewhere("ground-rod", "Grounding rod 16 mm \xD7 2.4 m", 3, "earthing"));
  add(elsewhere("bare-cu-22", "Bare copper 22 mm\xB2 (rods \u2265 2.4 m apart) \u2014 m", 10, "earthing"));
  return totalBom(lines);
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
  tier1: true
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
  ].map(([mm2, price]) => os(`battery-cable-${mm2}`, `Battery cable ${mm2} mm\xB2, 1 m with lug pair`, price)),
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
  ].map(([a, price, f]) => sm2(`battery-mccb-${a}`, `Suntree ${a}A DC MCCB 2P 1000V SM8-${f}-DC1KV2P`, price))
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
    avoidBrands: i.avoidBrands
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
  return inverters.filter((x) => x.phase === supplyPhase && x.batteryClass === cls);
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
    avoidBrands: i.avoidBrands
  });
  const result = options.map((option) => {
    const rows = option.arrays.flatMap((arr) => {
      const s = i.surfaces.find((x) => x.id === arr.surfaceId);
      return rowsFromArrays([arr], s?.panelsPerRow ?? 7);
    });
    const engineBom = buildBom({
      panel: i.panel,
      inverter: option.inverter,
      battery: i.battery,
      batteryCount: option.batteryCount,
      totalPanels: option.production.panels,
      strings: option.strings,
      rows,
      // The price for this option's panel count: a pallet price only from a full pallet.
      prices: pickPrices(i.prices, PRICE_GROUPS, { [i.panel.id]: option.production.panels }),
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
    return { option, bom, savings: sv };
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
    let n = 0;
    let kWp = 0;
    try {
      const r = computeProject({ ...input, panel });
      const o = r.options[1] ?? r.options[r.options.length - 1];
      n = o?.option.production.panels ?? 0;
      kWp = o?.option.production.kWp ?? 0;
    } catch {
    }
    const pr = pickPrices(input.prices, PRICE_GROUPS, { [panel.id]: n }).find((x) => x.itemId === panel.id);
    const w = phWarranty(panel.brand);
    const eligibility = avoid.includes(panel.brand.toLowerCase()) || !panel.tier1 || w === "no" ? 2 : w === "yes" ? 0 : 1;
    return {
      panel,
      phWarranty: w,
      eligibility,
      panels: n,
      kWp,
      unitPricePhp: pr?.unitPricePhp ?? null,
      supplier: pr?.supplier ?? null,
      ...pr?.minQty && n < pr.minQty ? { shortOfMinQty: pr.minQty } : {},
      phpPerW: pr ? pr.unitPricePhp / panel.watts : null
    };
  });
  const large = (p2) => p2.widthMm > STANDARD_PANEL_WIDTH_MM;
  const standard = raw.filter((x) => !large(x.panel));
  const maxKwp = Math.max(...(standard.length ? standard : raw).map((x) => x.kWp));
  const ranked = raw.map((x) => ({ ...x, largeFormat: large(x.panel), fitsRoof: x.kWp > 0 && x.kWp >= maxKwp * 0.95 })).sort(
    (a, b2) => cmp(
      [a.largeFormat ? 1 : 0, a.eligibility, a.fitsRoof ? 0 : 1, a.phpPerW == null ? 1 : 0, a.shortOfMinQty ? 1 : 0, -Math.round(a.kWp * 10), heatLoss(a.panel), a.phpPerW ?? 0],
      [b2.largeFormat ? 1 : 0, b2.eligibility, b2.fitsRoof ? 0 : 1, b2.phpPerW == null ? 1 : 0, b2.shortOfMinQty ? 1 : 0, -Math.round(b2.kWp * 10), heatLoss(b2.panel), b2.phpPerW ?? 0]
    )
  );
  const best = ranked[0];
  const peso2 = (x) => `\u20B1${x.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
  const parts = [];
  parts.push(
    best.eligibility === 0 ? "Tier 1 with PH warranty support" : best.eligibility === 1 ? "Tier 1 (PH warranty support not confirmed yet)" : "No Tier 1 panel with PH warranty support is available: verify the brand"
  );
  parts.push(`the most power on this roof (${best.kWp.toFixed(2)} kWp)`);
  if (best.panel.tempCoeffPmaxPct != null) parts.push(`${Math.abs(best.panel.tempCoeffPmaxPct)}%/\xB0C power loss in the heat`);
  if (best.phpPerW != null) parts.push(`${peso2(best.unitPricePhp)} each for ${best.panels} panels (${peso2(best.phpPerW)}/W, ${best.supplier})`);
  else parts.push("no supplier price yet");
  const cheaperNoFit = ranked.filter((x) => !x.largeFormat && x.eligibility === best.eligibility && !x.fitsRoof && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW);
  let reason = parts.join(", ") + ".";
  const cheaperFit = ranked.filter(
    (x) => x !== best && !x.largeFormat && x.eligibility === best.eligibility && x.fitsRoof && !x.shortOfMinQty && x.phpPerW != null && best.phpPerW != null && x.phpPerW < best.phpPerW
  );
  if (cheaperFit.length)
    reason += ` Cheaper but not as good here: ${cheaperFit.map((x) => `${panelLabel(x.panel)} (${x.kWp.toFixed(2)} kWp${x.panel.tempCoeffPmaxPct != null ? `, ${Math.abs(x.panel.tempCoeffPmaxPct)}%/\xB0C` : ""}, ${peso2(x.phpPerW)}/W)`).join(", ")}.`;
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
  const n = Number(/IP(\d\d)/i.exec(x.ip ?? "")?.[1] ?? 0);
  return n >= 65;
}
function batteryScore(x, inverters, supplyPhase, prices) {
  const p2 = unitPrice(prices, x.id);
  const life = batteryLifetimeCycles(x);
  return [
    FIT_RANK[batteryFit(x, inverters, supplyPhase)],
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

// src/persist.ts
var str = (x) => x === void 0 || x === null ? null : String(x);
var r12 = (x) => Math.round(x * 10) / 10;
var r22 = (x) => Math.round(x * 100) / 100;
function toDesignBundle(r, ctx) {
  return {
    client_id: ctx.clientId,
    site_id: ctx.siteId,
    engine_version: r.engineVersion,
    designs: r.options.map(({ option: o, bom, savings: savings2 }) => ({
      option_label: o.label,
      assumptions: o.assumptions,
      inverter_key: o.inverter.id,
      battery_key: o.batteryCount > 0 ? ctx.batteryId : null,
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
        limitedBySite: o.limitedBySite,
        unstrung: o.unstrung,
        savings: savings2,
        bomTotalPhp: bom.totalPhp,
        bomSectionTotals: bom.sectionTotals
      },
      arrays: o.arrays.filter((a) => a.panels > 0).map((a) => ({ surface_id: a.surfaceId, panel_key: ctx.panel.id, count: a.panels })),
      strings: o.strings.map((s) => ({
        surface_id: s.surfaceId,
        mppt: s.mppt,
        input: s.input,
        series_count: s.series,
        parallel_count: 1,
        voc: r12(stringVocCold(s.series, ctx.panel, o.assumptions)),
        isc: r22(ctx.panel.iscA)
      })),
      checks: o.checks.map((c) => ({ check_code: c.code, status: c.status, value: str(c.value), limit: str(c.limit), message: c.message })),
      bom_lines: bom.lines.map((l, i) => ({
        item_key: ctx.knownItemIds(l.itemId) ? l.itemId : null,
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
export {
  AC_BREAKERS_A,
  BOM_ITEMS,
  CLASS_T_FUSES_A,
  DC_MCCB_A,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_MOUNTING,
  DEFAULT_TERMS,
  ENGINE_VERSION,
  IDEAL_ROOF,
  PEE_DISCLAIMER,
  PH_WARRANTY,
  PRICE_GROUPS,
  RECOMMENDED_LABOR,
  RECOMMENDED_PERMITS,
  STANDARD_PANEL_WIDTH_MM,
  StringAllocator,
  acProtection,
  backupChecks,
  batteryAlternatives,
  batteryCableMm2,
  batteryCapBySurplus,
  batteryFill,
  batteryFit,
  batteryKwhForTarget,
  batteryLifetimeCycles,
  batteryOutdoorRated,
  batteryProtection,
  billRecommendation,
  blockingFailures,
  buildBom,
  buildQuoteDocument,
  primetech_2026_11_28_exports as catalog,
  chosenInverters,
  computeProject,
  consumptionFromBillPhp,
  consumptionFromBills,
  consumptionFromMonthlyKwh,
  dah_2026_11_30_exports as dah,
  datasheets_2026_11_30_exports as datasheets,
  datasheets_2026_12_01_exports as datasheets202612,
  defaultOrientationFactor,
  designDcLimitV,
  deye_2026_11_30_exports as deye,
  deye_sg01lp1_2026_11_30_exports as deye12,
  deye_2026_12_01_exports as deye202612,
  dyness_2026_11_29_exports as dyness,
  dyness_powerbrick_2026_12_01_exports as dynessPowerbrick,
  equalSplits,
  equipmentCostPhp,
  fillSurfaces,
  goodwe_6k_2026_11_30_exports as goodwe6k,
  hotVmpFactor,
  inverterBatteryFit,
  inverterPrices,
  jinko_590_2026_11_30_exports as jinko590,
  maxSeries,
  minQtyNote,
  minSeries,
  minimumKwp,
  mountingQuantities,
  mpptLimits,
  nightCoverage,
  offers_2026_11_30_exports as offers,
  offset,
  optionLaborPhp,
  optionPermitsPhp,
  optionTotals,
  panelCode,
  panelLabel,
  panelsForKwp,
  paybackYears,
  phWarrantyOf,
  pickPrices,
  priceLine,
  production,
  proposeStrings,
  quoteOptionFromProject,
  quoteTotals,
  rankBatteries,
  recommendBattery,
  recommendPanel,
  recommendPanelForJob,
  rowLengthMm,
  rowsFromArrays,
  runSafetyChecks,
  runnerUps,
  sameOrientation,
  savings,
  secondBattery,
  sizeOptions,
  sofar_2026_11_30_exports as sofar,
  specificYield,
  standardLaborPhp,
  standardPermitsPhp,
  stringFuseA,
  stringVmpHot,
  stringVocCold,
  suitableInverters,
  summariseMppts,
  surplus,
  toDesignBundle,
  totalBom,
  totalInputs,
  unresolvedReds,
  withAssumptions,
  withCompatibility
};
