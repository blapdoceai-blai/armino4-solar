/**
 * Plain-language explanation for each safety check, shown when a check is tapped (Billy, 2026-11-30:
 * "click and the detailed description will show to let the client know additional information").
 * Keyed by the check code without its MPPT/input suffix (IMP_MPPT2 -> IMP).
 */
export interface CheckHelp {
  /** What the check looks at. */
  what: string;
  /** Why it matters for the client. */
  why: string;
  /** What fixes it when it is yellow or red. */
  fix: string;
}

const HELP: Record<string, CheckHelp> = {
  PHASE: {
    what: 'Whether the inverter is built for the house supply: single-phase (most homes) or three-phase.',
    why: 'A three-phase inverter cannot connect to a single-phase home, and the other way round.',
    fix: 'Pick an inverter of the same phase as the electric meter.',
  },
  BATTERY_CLASS: {
    what: 'Whether the battery voltage class (low-voltage 48–51.2 V, or high-voltage 150 V and up) matches the inverter.',
    why: 'A low-voltage inverter cannot charge a high-voltage battery, and the other way round.',
    fix: 'Pick a battery of the class the inverter takes.',
  },
  BATTERY_VOLTAGE: {
    what: "Whether the battery's voltage is inside the inverter's battery range.",
    why: 'Outside the range the inverter will not charge or use the battery.',
    fix: 'Pick a battery whose voltage is inside the range.',
  },
  BATTERY_COMPAT: {
    what: "Whether the inverter maker has confirmed this battery model works with this inverter (its compatibility list).",
    why: 'The inverter and battery talk to each other through the BMS cable. A pair that is not confirmed may not communicate, and warranty claims can be refused.',
    fix: 'Get written confirmation from the supplier, pick a battery that is on the list, or have a licensed engineer override with a reason.',
  },
  MPPT_EXISTS: {
    what: 'Whether the inverter has enough MPPTs (solar inputs that each track their own roof) for the design.',
    why: 'Each MPPT can follow only one roof direction well.',
    fix: 'Use a larger inverter or fewer roof groups.',
  },
  INPUT_EXISTS: {
    what: 'Whether each MPPT has enough string inputs for the strings assigned to it.',
    why: 'Strings must not be joined outside the inverter without fuses.',
    fix: 'Move a string to another MPPT or use an inverter with more inputs.',
  },
  VOC_COLD: {
    what: 'The highest voltage the panels can reach on a cold, bright morning, against the inverter maximum.',
    why: 'Above the maximum the inverter can be damaged and the warranty lost. This is a safety limit.',
    fix: 'Use fewer panels per string.',
  },
  VMP_HIGH: {
    what: 'The normal working voltage of the string against the top of the inverter tracking range.',
    why: 'Above the range the inverter cannot track the best power point, so some energy is lost.',
    fix: 'Use fewer panels per string.',
  },
  VMP_HOT: {
    what: 'The working voltage on a hot afternoon (panel voltage drops with heat) against the bottom of the inverter tracking range.',
    why: 'Below the range the inverter stops harvesting from that string in the heat of the day.',
    fix: 'Use more panels per string.',
  },
  IMP: {
    what: 'The working current of all strings on one MPPT against what that MPPT can use.',
    why: 'Above the limit the extra power is cut off ("clipped"). It is not dangerous, but some energy is lost at midday.',
    fix: 'Put the strings on separate MPPTs, or use an inverter with higher input current.',
  },
  ISC: {
    what: 'The short-circuit current of the strings on one MPPT against the inverter maximum.',
    why: 'This is a safety limit: above it the inverter input can be damaged.',
    fix: 'Spread strings over more MPPTs or use an inverter with a higher limit.',
  },
  INPUT_CURRENT: {
    what: 'The current of one string against the limit of the single inverter input it is plugged into.',
    why: 'Above it the extra power is cut off.',
    fix: 'Use an inverter with a higher per-input current.',
  },
  PARALLEL_LENGTH: {
    what: 'Whether strings sharing one MPPT have the same number of panels.',
    why: 'Strings of different lengths on one MPPT pull each other down and lose energy.',
    fix: 'Make the strings equal or put them on separate MPPTs.',
  },
  ORIENTATION: {
    what: 'Whether the roofs sharing one MPPT face the same direction and tilt.',
    why: 'Roofs facing different ways peak at different times; on one MPPT both lose energy.',
    fix: 'Confirm on site that they face the same way, or give each its own MPPT.',
  },
  PV_MAX_INPUT: {
    what: 'The total panel power against the most the inverter accepts.',
    why: 'Above the limit the warranty may not cover the inverter, and power is clipped.',
    fix: 'Use fewer panels or a larger inverter.',
  },
  STRINGS_COMPLETE: {
    what: 'Whether every panel in the design is connected in a valid string.',
    why: 'Panels that cannot be strung safely would not produce anything.',
    fix: 'Change the panel count on that roof or pick another inverter.',
  },
  STRING_TOO_LONG: {
    what: 'Whether any string has more panels than the voltage limit allows.',
    why: 'Too many panels in series exceeds the inverter voltage limit.',
    fix: 'Split into shorter strings.',
  },
  BACKUP_INVERTER: {
    what: 'The loads ticked under Brownout backup (all on at once) against the inverter backup power.',
    why: 'If the backup load is larger than the inverter, it shuts off during a brownout.',
    fix: 'Untick some brownout loads (fewer circuits on the essential loads panel) or use a larger inverter.',
  },
  BACKUP_BATTERY: {
    what: 'The ticked brownout loads against how much power the batteries can deliver at once.',
    why: 'If the batteries cannot deliver enough current, backup trips during a brownout.',
    fix: 'Untick some brownout loads or add a battery.',
  },
  PV06_STRING_FUSE: {
    what: 'The string fuse size (1.56 × the panel short-circuit current) against the largest fuse the panel maker allows.',
    why: 'The fuse protects the PV wire and panels when current from other strings flows back into a faulty one. It is a must with 3 or more strings in parallel on one MPPT; with 1 or 2 the app still includes it as good practice.',
    fix: 'Get the maximum series fuse from the panel datasheet, or pick a panel that allows a larger fuse.',
  },
  AC01_AC_BREAKER: {
    what: 'The AC breaker size against 1.25 × the largest AC current of the inverter.',
    why: 'A breaker that is too small trips on normal full load.',
    fix: 'Add the inverter AC input and output current from its datasheet, so the breaker is not an estimate.',
  },
  AC02_AC_CONDUCTOR: {
    what: 'The current the AC wire can carry against its breaker.',
    why: 'A wire smaller than its breaker can overheat before the breaker trips.',
    fix: 'Use a larger wire.',
  },
  BT01_BATTERY_CABLE: {
    what: 'The current the battery cable can carry against 1.25 × the battery circuit current.',
    why: 'Battery cables carry very high current. A thin cable overheats.',
    fix: 'Add the inverter battery current from its datasheet, or use a larger cable.',
  },
  BT02_BATTERY_OCPD: {
    what: 'The battery breaker and fuse sizes, and whether the battery short-circuit current is on file.',
    why: 'The breaker must be able to stop the full short-circuit current of the battery, not only its normal current.',
    fix: 'Ask the battery supplier for the short-circuit current, then buy a DC breaker with a higher interrupting rating (Icu).',
  },
  BRAND_PANEL: {
    what: 'Whether the panel brand is a known or Tier 1 brand.',
    why: 'Unknown brands carry more risk of failure and unsupported warranties.',
    fix: 'Pick a known brand, or explain the choice to the client.',
  },
  BRAND_INVERTER: {
    what: 'Whether the inverter brand is known and supported in the Philippines.',
    why: 'Service and warranty support depend on a local distributor.',
    fix: 'Pick a known brand, or explain the choice to the client.',
  },
  BRAND_BATTERY: {
    what: 'Whether the battery brand is known.',
    why: 'Battery warranty and safety depend on the maker.',
    fix: 'Pick a known brand, or explain the choice to the client.',
  },
  SPECS_UNVERIFIED: {
    what: 'Whether the panel, inverter and battery specs were checked against the datasheet by a person.',
    why: 'Specs read automatically from a datasheet can be misread. A wrong Voc or MPPT range could let an unsafe string pass the other checks.',
    fix: 'Ask the ARMINO4 team or the supplier to check the specs side by side with the datasheet, or pick equipment whose specs are checked.',
  },
};

export function checkHelp(code: string): CheckHelp | undefined {
  return HELP[code] ?? HELP[code.replace(/_MPPT\d+(_IN\d+)?$/, '')];
}
