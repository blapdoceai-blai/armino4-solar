/**
 * Permit and Meralco tracker (doc 01 module 9, doc 05). The checklist an installer follows for one
 * client: what each office asks for, which steps apply to this design, and the legal deadlines.
 *
 * Rules change. Everything here was checked on PERMIT_RULES_CHECKED against:
 *  - doc 05 (project spec): LGU electrical permit, CFEI, CoC, JMC No. 001 s. 2026 deadlines.
 *  - Meralco "Apply for Net Metering" page (six stages, June 2026 forms, ₱1,500 ERC CoC fee,
 *    meter-cost difference ≤ ₱3,000 for residential), read 2026-12-01, and again 2026-12-02 with its June 2026
 *    Documentary Requirements Checklist and Application Form (net-metering pack, packages/solar-engine
 *    src/net-metering-pack.ts).
 *  - Meralco "Solar and Net Metering" FAQ and Distributed Energy Resources page (SGF zero-export
 *    own-use notification, Building Permit, ERC CoC exemption for households), read 2026-12-01.
 *  - DOE advisory on fast-tracking net metering (Meralco lists it as 30 March 2026): 10 working days
 *    for the distribution utility, 3 working days for covered LGU permits.
 * Verify with the LGU and Meralco at the time of each job (doc 05).
 */

export const PERMIT_RULES_CHECKED = '2026-12-06';

export type PermitStatus = 'not_started' | 'preparing' | 'submitted' | 'approved' | 'rejected' | 'not_needed';

export const STATUS_LABEL: Record<PermitStatus, string> = {
  not_started: 'Not started',
  preparing: 'Preparing',
  submitted: 'Submitted',
  approved: 'Approved / done',
  rejected: 'Returned / rejected',
  not_needed: 'Not needed',
};

/** Files the app makes itself and can file against a requirement. */
export type AutoDoc = 'drawing_set' | 'quote' | 'net_metering_pack';

export interface Requirement {
  code: string;
  label: string;
  /** The app attaches this file itself. */
  auto?: AutoDoc;
  hint?: string;
}

export interface PermitContext {
  exportMode: 'zero' | 'net-metering';
  /** The client's utility, short name (2026-12-07). Missing or 'Meralco': steps as written. */
  utility?: string;
  /** A carport or other new structure is part of the design. */
  hasCarport: boolean;
}

export type Applies = 'required' | 'not_needed' | 'check';

export interface StepDef {
  code: string;
  title: string;
  office: string;
  phase: 'before' | 'after';
  applies: (ctx: PermitContext) => { applies: Applies; why: string };
  requirements: Requirement[];
  /** Legal processing time, counted in working days from the submitted date. */
  deadline?: { workingDays: number; rule: string; whenLate: string };
  fees?: string;
  notes?: string[];
  source: string;
}

const always = (why: string) => () => ({ applies: 'required' as const, why });

export const PERMIT_STEPS: StepDef[] = [
  {
    code: 'pee_seal',
    title: 'Plans signed and sealed by a PEE',
    office: 'Licensed Professional Electrical Engineer (PRC ID, current PTR)',
    phase: 'before',
    applies: always('The LGU needs electrical plans signed and sealed by a PEE (some LGUs accept an RME).'),
    requirements: [
      { code: 'drawing_set', label: 'Permit drawing set E-1 to E-7 from this app', auto: 'drawing_set', hint: 'Attached from the Drawings tab design. Print it to PDF, A4 landscape.' },
      { code: 'sealed_set', label: 'Scan of the signed and sealed set (with PRC no. and PTR)' },
      { code: 'bom_signed', label: 'Bill of materials / specifications signed by the engineer', hint: 'Print the materials list (no prices) from the Purchasing list tab.' },
    ],
    notes: ['Print 3 to 5 sets for the LGU (doc 05). Check the PTR is for the current year.'],
    source: 'doc 05',
  },
  {
    code: 'lgu_electrical',
    title: 'LGU electrical permit',
    office: 'City / municipal Office of the Building Official (OBO)',
    phase: 'before',
    applies: always('Needed before installation for every grid-connected system.'),
    requirements: [
      { code: 'permit_form', label: 'Electrical permit form, signed by the engineer' },
      { code: 'sealed_plans', label: 'Electrical plans, 3 to 5 sets, signed and sealed by the PEE', hint: 'Site plan, panel layout, single-line diagram (E-1 to E-7).' },
      { code: 'bom_specs', label: 'Bill of materials / specifications, signed' },
      { code: 'load_schedule', label: 'Load schedule and voltage-drop computation (some cities)', hint: 'Sheet E-7 of the drawing set.' },
      { code: 'project_cost', label: 'Project cost (some LGUs base the fee on it)', auto: 'quote' },
      { code: 'receipt', label: 'Official receipt of the permit fee' },
      { code: 'permit_copy', label: 'Approved electrical permit (copy)' },
    ],
    deadline: {
      workingDays: 3,
      rule: 'JMC No. 001 s. 2026 (DOE–DILG–DPWH)',
      whenLate: 'Past 3 working days: the permit is deemed approved under JMC No. 001 s. 2026. Keep the receiving copy.',
    },
    fees: 'Set by each LGU.',
    notes: ['No extra requirements beyond the circular, and no separate barangay clearance for solar (JMC No. 001 s. 2026).'],
    source: 'doc 05; DOE advisory 30 Mar 2026',
  },
  {
    code: 'building_permit',
    title: 'Building / structural permit',
    office: 'City / municipal Office of the Building Official (OBO)',
    phase: 'before',
    applies: (ctx) =>
      ctx.hasCarport
        ? { applies: 'required', why: 'The design has a carport: a new structure needs a building permit and structural plans.' }
        : ctx.exportMode === 'zero'
          ? { applies: 'required', why: 'Meralco lists a Building Permit for connected zero-export systems (own-use notification).' }
          : { applies: 'check', why: 'Ask the LGU. Needed when the roof is strengthened or the LGU asks for structural plans.' },
    requirements: [
      { code: 'building_form', label: 'Building permit application form' },
      { code: 'structural_plans', label: 'Structural plans / roof-load check, signed and sealed by a civil or structural engineer' },
      { code: 'building_copy', label: 'Approved building permit (copy)' },
    ],
    deadline: {
      workingDays: 3,
      rule: 'DOE advisory 30 Mar 2026 (covered LGU permits)',
      whenLate: 'Past 3 working days for a covered permit. Follow up with the OBO, citing the DOE advisory and JMC No. 001 s. 2026.',
    },
    source: 'Meralco DER / zero-export guidance (read 2026-12-01)',
  },
  {
    code: 'cfei',
    title: 'Certificate of Final Electrical Inspection (CFEI)',
    office: 'City / municipal Office of the Building Official (OBO)',
    phase: 'after',
    applies: always('After installation: confirms the system follows the PEC and the approved plans.'),
    requirements: [
      { code: 'inspection_request', label: 'Request for final electrical inspection' },
      { code: 'as_built', label: 'As-built single-line diagram, signed and sealed' },
      { code: 'cfei_copy', label: 'CFEI (copy)' },
    ],
    deadline: {
      workingDays: 7,
      rule: 'JMC No. 001 s. 2026 (DOE–DILG–DPWH)',
      whenLate: 'Past 7 working days: the final inspection certificate is deemed approved under JMC No. 001 s. 2026. Keep the receiving copy; Meralco may accept it in place of the CFEI.',
    },
    source: 'doc 05',
  },
  {
    code: 'coc_engineer',
    title: 'Certificate of Compliance from the installing engineer',
    office: 'Installing engineer',
    phase: 'after',
    applies: always('Read with the as-built single-line diagram.'),
    requirements: [
      { code: 'coc_signed', label: 'Certificate of Compliance, signed' },
      { code: 'as_built', label: 'As-built single-line diagram' },
      { code: 'commissioning', label: 'Commissioning results (string Voc, polarity, insulation, earth resistance)' },
    ],
    source: 'doc 05',
  },
  {
    code: 'meralco_zero_export',
    title: 'Meralco own-use notification (zero export)',
    office: 'Meralco',
    phase: 'after',
    applies: (ctx) =>
      ctx.exportMode === 'zero'
        ? { applies: 'required', why: 'Zero-export system connected to Meralco: notify Meralco after installation. No meter change needed.' }
        : { applies: 'not_needed', why: 'The design exports under net metering, so the net-metering application below applies instead.' },
    requirements: [
      {
        code: 'notification',
        label: 'Own-use notification sent (one channel only)',
        hint: 'Meralco online form, a Notification Form at a Meralco Business Center, or email customercare@meralco.com.ph with subject "Own-Use Notification - <client full name> - <CAN>".',
      },
      { code: 'building_copy', label: 'Building permit (copy)' },
      { code: 'export_limiter', label: 'Export limiter / reverse-power protection set and tested (photo of the setting)' },
      { code: 'meralco_ack', label: 'Meralco acknowledgement' },
    ],
    notes: [
      'No Distribution Impact Study before installing; Meralco may do one later at its own cost.',
      'ERC Certificate of Compliance: households and medical facilities are exempt; businesses need one.',
      'If the system ever exports, stop it and report it to Meralco. Net metering is only for exporting systems.',
    ],
    source: 'Meralco Solar and Net Metering FAQ and DER page (read 2026-12-01)',
  },
  {
    code: 'meralco_net_metering',
    title: 'Meralco net-metering application',
    office: 'Meralco',
    phase: 'after',
    applies: (ctx) =>
      ctx.exportMode === 'net-metering'
        ? { applies: 'required', why: 'The design exports surplus under net metering (up to 100 kW).' }
        : { applies: 'not_needed', why: 'Zero-export design. Apply only if the client wants export credits.' },
    requirements: [
      {
        code: 'application_form',
        label: 'Net Metering Application Form for Solar PV (June 2026 version), signed',
        auto: 'net_metering_pack',
        hint: 'Net-metering pack sheet NM-2 has every entry for Meralco’s form, filled in from this design.',
      },
      { code: 'req_checklist', label: 'Documentary Requirements Checklist (June 2026)', hint: 'Pack sheet NM-1 follows it.' },
      { code: 'annex', label: 'Application Annex (only if several panel, inverter or battery models)' },
      {
        code: 'rep_id',
        label: 'Authorization Letter / SPA and one valid ID of the representative (if the installer files for the client)',
        hint: 'Pack sheet NM-4. It must name the representative and who signs the Net Metering Agreement.',
      },
      {
        code: 'sealed_plans',
        label: 'Keep on file: as-built single-line diagram signed and sealed by the PEE, and the engineer’s CoC',
        hint: 'Not filed with Meralco (June 2026 checklist). Keep them for the CFEI inspection and the client’s records.',
      },
      { code: 'system_quote', label: 'System details (panel, inverter, battery)', auto: 'quote' },
      { code: 'cfei', label: 'CFEI (or, if deemed approved: Acknowledgment Receipt and Official Receipt, JMC No. 001 s. 2026 §6.4.3)' },
      { code: 'nma', label: 'Amended Net Metering Agreement and Fixed-Asset Boundary Document, signed (Meralco provides; e-signature allowed, notarization not mandatory)' },
      { code: 'rec_meter', label: 'REC meter decision (if declined: Meralco’s notarized affidavit and waiver)' },
      { code: 'meter_paid', label: 'Difference in meter cost paid, if the old meter is replaced (max ₱3,000 residential)' },
      { code: 'commissioning', label: 'Bidirectional meter installed and grid-safety tests passed' },
    ],
    deadline: {
      workingDays: 10,
      rule: 'DOE advisory 30 Mar 2026 (fast-tracked net metering)',
      whenLate: 'Past 10 working days for Meralco processing. Follow up and cite the DOE advisory of 30 Mar 2026.',
    },
    fees: 'No application fee. Meter-cost difference only if the meter is replaced, at most ₱3,000 for residential. Distribution Impact Study, testing and commissioning not charged under current rules.',
    notes: [
      'Six stages: application, evaluation (Distribution Impact Study), inspection, completion (agreement), energization and commissioning, then Meralco sends the file to the ERC.',
      'Exports are credited at the monthly blended generation cost, as bill credits, not cash.',
      'Hosting capacity is limited by the transformer (about 7 kW on a 10–15 kVA, 10 kW on 25 kVA). Meralco can approve less than asked.',
    ],
    source: 'Meralco RE Net-Metering Application page and June 2026 checklist and form (read 2026-12-02); doc 05',
  },
  {
    code: 'erc_coc',
    title: 'ERC Certificate of Compliance',
    office: 'Energy Regulatory Commission (filed through Meralco)',
    phase: 'after',
    applies: (ctx) =>
      ctx.exportMode === 'net-metering'
        ? { applies: 'required', why: 'Meralco sends the net-metering file to the ERC. Pay the fee on the ERC Statement of Account.' }
        : { applies: 'check', why: 'Zero export: households and medical facilities are exempt. Businesses need one.' },
    requirements: [
      { code: 'erc_soa', label: 'ERC Statement of Account' },
      { code: 'erc_paid', label: 'ERC fee paid (₱1,500, through ERC–LBP Link.BizPortal)' },
      { code: 'erc_coc', label: 'ERC Certificate of Compliance (copy)' },
    ],
    fees: '₱1,500 (ERC CoC application fee, per the ERC Statement of Account).',
    source: 'Meralco Apply for Net Metering page (read 2026-12-01)',
  },
];

/** What the database stores for one client and step (missing until someone touches the step). */
export interface StepRecord {
  code: string;
  status: PermitStatus;
  submittedOn: string | null;
  approvedOn: string | null;
  referenceNo: string | null;
  notes: string | null;
  checked: string[];
  updatedAt?: string | null;
}

export interface FiledDoc {
  id: string;
  stepCode: string;
  reqCode: string | null;
  kind: 'upload' | 'drawing_set' | 'quote' | 'net_metering_pack';
  name: string;
}

export interface StepView {
  def: StepDef;
  applies: Applies;
  why: string;
  status: PermitStatus;
  /** True when nobody has set this step yet (status follows the design). */
  untouched: boolean;
  record: StepRecord | null;
  requirements: { req: Requirement; done: boolean; byFile: boolean; ticked: boolean }[];
  /** Deadline from the submitted date, when a rule sets one. */
  dueOn: string | null;
  late: boolean;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Adds working days (Mon–Fri). Philippine holidays are not counted, so the real date can be later. */
export function addWorkingDays(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return iso(d);
}

/**
 * The steps are written from Meralco's pages. For another utility or an electric cooperative (2026-12-07) the
 * same ERC net-metering and DOE own-use rules apply, but the forms, offices and contacts are the utility's own:
 * the steps name that utility, Meralco-only contacts are dropped, and a note says to confirm with it.
 */
export function stepForUtility(def: StepDef, utility: string | undefined): StepDef {
  if (!utility || utility === 'Meralco' || !/Meralco/.test(JSON.stringify({ ...def, applies: undefined }) + def.applies({ exportMode: 'net-metering', hasCarport: false }).why + def.applies({ exportMode: 'zero', hasCarport: false }).why))
    return def;
  const r = (t: string) => t.replace(/Meralco’s|Meralco's/g, `${utility}’s`).replace(/Meralco/g, utility);
  const meralcoOnly = (t?: string) => !!t && /meralco\.com|Business Center|June 2026|10 digits/i.test(t);
  return {
    ...def,
    title: r(def.title),
    office: r(def.office),
    applies: (ctx) => {
      const a = def.applies(ctx);
      return { ...a, why: r(a.why) };
    },
    requirements: def.requirements.map((q) => ({ ...q, label: r(q.label), hint: meralcoOnly(q.hint) ? undefined : q.hint && r(q.hint) })),
    deadline: def.deadline && { ...def.deadline, whenLate: r(def.deadline.whenLate) },
    notes: [
      ...(def.notes ?? []).filter((n) => !meralcoOnly(n)).map(r),
      `${utility} follows the same ERC and DOE rules, but uses its own forms and may ask for other papers or take longer. Ask ${utility} for its current checklist before filing.`,
    ],
    source: `${def.source} (Meralco’s process; confirm with ${utility})`,
  };
}

export function permitView(ctx: PermitContext, records: StepRecord[], docs: FiledDoc[], today: string): StepView[] {
  return PERMIT_STEPS.map((d) => stepForUtility(d, ctx.utility)).map((def) => {
    const { applies, why } = def.applies(ctx);
    const record = records.find((r) => r.code === def.code) ?? null;
    const status: PermitStatus = record?.status ?? (applies === 'not_needed' ? 'not_needed' : 'not_started');
    const requirements = def.requirements.map((req) => {
      const byFile = docs.some((d) => d.stepCode === def.code && d.reqCode === req.code);
      const ticked = !!record?.checked.includes(req.code);
      return { req, byFile, ticked, done: byFile || ticked };
    });
    const dueOn = def.deadline && record?.submittedOn ? addWorkingDays(record.submittedOn, def.deadline.workingDays) : null;
    const late = !!dueOn && status === 'submitted' && today > dueOn;
    return { def, applies, why, status, untouched: !record, record, requirements, dueOn, late };
  });
}

export interface PermitSummary {
  needed: number;
  done: number;
  late: number;
  /** The first step still open, in order. */
  next: StepView | null;
}

export function permitSummary(view: StepView[]): PermitSummary {
  const needed = view.filter((s) => s.status !== 'not_needed');
  return {
    needed: needed.length,
    done: needed.filter((s) => s.status === 'approved').length,
    late: view.filter((s) => s.late).length,
    next: needed.find((s) => s.status !== 'approved') ?? null,
  };
}

/** Storage-safe file name: keeps letters, digits, dot, dash and underscore. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').replace(/^[_.]+/, '');
  return (cleaned || 'file').slice(-80);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/** A printable A4 permit checklist for one client (white background, page numbers via the print footer). */
export function permitChecklistHtml(view: StepView[], info: { clientName: string; siteAddress: string; companyName?: string; today: string; exportMode: PermitContext['exportMode']; utility?: string }): string {
  const du = info.utility || 'Meralco';
  const s = permitSummary(view);
  const rows = view
    .map((v, i) => {
      const reqs = v.requirements
        .map((r) => `<li>${r.done ? '☑' : '☐'} ${esc(r.req.label)}${r.byFile ? ' <em>(file attached)</em>' : ''}</li>`)
        .join('');
      const dates = [
        v.record?.submittedOn ? `Submitted ${v.record.submittedOn}` : '',
        v.dueOn ? `Due ${v.dueOn}${v.late ? ' (LATE)' : ''}` : '',
        v.record?.approvedOn ? `Approved ${v.record.approvedOn}` : '',
        v.record?.referenceNo ? `Ref. ${esc(v.record.referenceNo)}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `<section class="step${v.status === 'not_needed' ? ' nn' : ''}">
  <h3>${i + 1}. ${esc(v.def.title)} <span class="st">${STATUS_LABEL[v.status]}</span></h3>
  <p class="muted">${esc(v.def.office)}. ${esc(v.why)}</p>
  ${dates ? `<p>${dates}</p>` : ''}
  ${v.status === 'not_needed' ? '' : `<ul>${reqs}</ul>`}
  ${v.def.deadline ? `<p class="muted">Deadline: ${v.def.deadline.workingDays} working days, ${esc(v.def.deadline.rule)}.</p>` : ''}
  ${v.record?.notes ? `<p>Notes: ${esc(v.record.notes)}</p>` : ''}
</section>`;
    })
    .join('\n');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Permit checklist · ${esc(info.clientName)}</title>
<style>
@page { size: A4 portrait; margin: 14mm 14mm 16mm; @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9pt sans-serif; } }
body { font: 10pt/1.4 system-ui, sans-serif; color: #111; background: #fff; margin: 0; }
h1 { font-size: 15pt; margin: 0 0 2px; } h3 { font-size: 11pt; margin: 0 0 2px; }
.muted { color: #555; margin: 2px 0; } ul { margin: 4px 0 0 0; padding-left: 4px; list-style: none; }
.step { border: 1px solid #bbb; border-radius: 4px; padding: 6px 8px; margin: 6px 0; break-inside: avoid; }
.step.nn { color: #777; } .st { float: right; font-weight: 600; font-size: 9.5pt; }
.foot { margin-top: 10px; font-size: 8.5pt; color: #444; border-top: 1px solid #bbb; padding-top: 6px; }
</style></head><body>
<h1>Permit and ${esc(du)} checklist</h1>
<p><strong>${esc(info.clientName || 'Client')}</strong>${info.siteAddress ? ` · ${esc(info.siteAddress)}` : ''}${info.companyName ? ` · ${esc(info.companyName)}` : ''}</p>
<p class="muted">Printed ${info.today}. ${info.exportMode === 'net-metering' ? `Net metering (exports to ${esc(du)}).` : `Zero export (no export to ${esc(du)}).`} ${s.done} of ${s.needed} steps done.</p>
${rows}
<p class="foot">Requirements checked on ${PERMIT_RULES_CHECKED} against doc 05, Meralco's net-metering and DER pages, JMC No. 001 s. 2026 and the DOE advisory of 30 Mar 2026. Rules change: verify with the LGU and Meralco for each job. Deadlines count Monday to Friday only; holidays move them later. Prepared for review — must be signed and sealed by a licensed PEE before permit submission.</p>
</body></html>`;
}
