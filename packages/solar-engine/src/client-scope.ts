/**
 * Client copy with the total only (6 Dec 2026, Billy): the quotation and proposal page the client
 * keeps show every description of the work but no amount per line, only each option's total. A
 * client who sees "Battery ₱316,250" shops that line to other installers; a scope list with one
 * total cannot be picked apart.
 *
 * `scopeOfWork` turns the price lines of a quote (turnkey categories or the older markup lines) into
 * plain descriptions of what the total buys, in the order the client reads them, with what the
 * equipment list and system rows say about this job. No peso amount appears in any line.
 */

export interface ScopeLine {
  title: string;
  detail: string;
}

export interface ScopeInput {
  /** The quote's price lines (labels decide the scope; amounts are only read for the discount/VAT). */
  price: { label: string; amountPhp: number }[];
  /** Selected option's system rows (Solar panels / Inverter / Battery …). */
  system: { label: string; value: string }[];
  /** Equipment sections of the purchasing list (names only are used). */
  equipment?: { section: string; items: { description: string; qty: number }[] }[];
  /** False: zero export (no net metering in the price). */
  netMetering?: boolean;
  /** The client's utility, short name (2026-12-07); missing = Meralco. */
  utility?: string;
  /** "Included" lines of a turnkey quote (Design & engineering, Monitoring setup, …). */
  included?: { label: string; value: string }[];
}

const val = (rows: { label: string; value: string }[], re: RegExp) => rows.find((r) => re.test(r.label))?.value ?? null;

/** Plain descriptions of everything the total price covers. Same input, same lines. */
export function scopeOfWork(i: ScopeInput): ScopeLine[] {
  const panels = val(i.system, /^solar panels$/i);
  const inverter = val(i.system, /^inverter$/i);
  const battery = val(i.system, /^battery$/i);
  const hasBattery = !!battery && !/^(none|no battery)/i.test(battery);
  const sections = new Set((i.equipment ?? []).map((s) => s.section.toLowerCase()));
  const labels = i.price.map((p) => p.label);
  const has = (re: RegExp) => labels.some((l) => re.test(l));
  const out: ScopeLine[] = [];

  out.push({
    title: 'Solar panels',
    detail: `${panels ? panels + ', ' : ''}supplied and installed on the roof with aluminium rails, clamps and roof hooks, sealed against leaks.`,
  });
  if (inverter)
    out.push({
      title: 'Inverter',
      detail: `${inverter}, supplied, wall-mounted and connected to the panels${hasBattery ? ', the battery' : ''} and your house panel board.`,
    });
  if (hasBattery)
    out.push({
      title: 'Battery',
      detail: `${battery}, supplied, installed and connected to the inverter with its DC cables, breaker and communication cable.`,
    });
  out.push({
    title: 'Wiring and protection',
    detail: [
      'PV cables and MC4 connectors',
      'DC and AC breakers, surge protection (SPD) and fuses as the design requires',
      'conduits, junction boxes and enclosures',
      sections.has('earthing') || !sections.size ? 'grounding (earthing) rod and cables' : '',
      'tie-in to your main panel board with a transfer/bypass switch',
    ]
      .filter(Boolean)
      .join('; ') + '.',
  });
  out.push({
    title: 'Design and engineering',
    detail: 'Site survey, system sizing, string and safety checks (voltage, current, inverter and battery match), single-line diagram and roof layout.',
  });
  out.push({
    title: 'Installation labour',
    detail:
      'Licensed electrician and installation crew: roof mounting, panel installation, DC and AC wiring, inverter and battery setup, panel board tie-in, earthing, clean-up and hauling of debris.',
  });
  out.push({
    title: 'Testing and commissioning',
    detail: 'String voltage and polarity tests, insulation and earthing checks, start-up, settings for your use, online monitoring app setup, handover and orientation on how to use the system.',
  });
  if (has(/net metering/i) || (has(/permit/i) && i.netMetering === true))
    out.push({
      title: 'Net metering service',
      detail:
        `Electrical plans signed and sealed by a licensed PEE, LGU electrical permit and CFEI, ${i.utility ?? 'Meralco'} net-metering application, and follow-up until the bidirectional meter is installed.`,
    });
  else if (has(/permit/i))
    out.push({
      title: 'Permits and PEE plans',
      detail: 'Electrical plans signed and sealed by a licensed PEE, LGU electrical permit and certificate of final electrical inspection (CFEI).',
    });
  if (has(/mobili[sz]ation/i))
    out.push({ title: 'Mobilization', detail: 'Delivery of all equipment and materials, tools and crew transport to your site.' });
  for (const l of i.included ?? []) {
    if (/design|transfer switch|bypass|monitoring/i.test(l.label)) continue; // already described above
    out.push({ title: l.label, detail: l.value });
  }
  const disc = i.price.find((p) => /discount/i.test(p.label) && p.amountPhp !== 0);
  if (disc) out.push({ title: 'Special discount', detail: 'Already deducted from the total price.' });
  return out;
}

/** The one line under the total about tax, from the price lines (VAT included / non-VAT). */
export function totalTaxLine(price: { label: string; amountPhp: number }[], taxNote?: string | null): string | null {
  const vat = price.find((p) => /^VAT/i.test(p.label));
  if (vat && vat.amountPhp > 0) {
    const m = /VAT\s*([\d.]+%)/i.exec(vat.label);
    return `Total price, VAT${m ? ` ${m[1]}` : ''} included.`;
  }
  if (taxNote && /non-vat|not vat-registered/i.test(taxNote)) return 'Total price. No VAT: we are not VAT-registered.';
  return null;
}
