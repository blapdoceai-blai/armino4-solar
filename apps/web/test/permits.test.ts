import { describe, expect, it } from 'vitest';
import { addWorkingDays, permitChecklistHtml, permitSummary, permitView, safeFileName, PERMIT_STEPS, type StepRecord } from '../src/permits';
import { quoteForPermits } from '../src/screens/PermitsScreen';
import type { QuoteRow } from '../src/cloud/api';

const rec = (code: string, patch: Partial<StepRecord> = {}): StepRecord => ({
  code, status: 'not_started', submittedOn: null, approvedOn: null, referenceNo: null, notes: null, checked: [], ...patch,
});
const zero = { exportMode: 'zero' as const, hasCarport: false };
const nm = { exportMode: 'net-metering' as const, hasCarport: false };

describe('working days', () => {
  it('skips weekends (JMC 001 s. 2026 counts working days)', () => {
    expect(addWorkingDays('2026-12-01', 3)).toBe('2026-12-04'); // Tue -> Fri
    expect(addWorkingDays('2026-12-03', 3)).toBe('2026-12-08'); // Thu -> Tue
    expect(addWorkingDays('2026-12-04', 10)).toBe('2026-12-18'); // Fri -> Fri two weeks on
  });
});

describe('permit checklist', () => {
  it('zero export: own-use notification needed, net-metering application not', () => {
    const v = permitView(zero, [], [], '2026-12-01');
    const st = Object.fromEntries(v.map((s) => [s.def.code, s.status]));
    expect(st.meralco_zero_export).toBe('not_started');
    expect(st.meralco_net_metering).toBe('not_needed');
    expect(v.find((s) => s.def.code === 'building_permit')!.applies).toBe('required');
    expect(v.find((s) => s.def.code === 'erc_coc')!.applies).toBe('check');
  });
  it('net metering: application and ERC CoC needed, zero-export notice not', () => {
    const v = permitView(nm, [], [], '2026-12-01');
    const st = Object.fromEntries(v.map((s) => [s.def.code, s.status]));
    expect(st.meralco_net_metering).toBe('not_started');
    expect(st.meralco_zero_export).toBe('not_needed');
    expect(v.find((s) => s.def.code === 'erc_coc')!.applies).toBe('required');
    expect(v.find((s) => s.def.code === 'building_permit')!.applies).toBe('check');
    expect(permitView({ ...nm, hasCarport: true }, [], [], '2026-12-01').find((s) => s.def.code === 'building_permit')!.applies).toBe('required');
  });
  it('a stored status wins over the default, and deadlines flag late steps', () => {
    const v = permitView(zero, [rec('lgu_electrical', { status: 'submitted', submittedOn: '2026-12-01' }), rec('meralco_net_metering', { status: 'preparing' })], [], '2026-12-07');
    const lgu = v.find((s) => s.def.code === 'lgu_electrical')!;
    expect(lgu.dueOn).toBe('2026-12-04');
    expect(lgu.late).toBe(true);
    expect(v.find((s) => s.def.code === 'meralco_net_metering')!.status).toBe('preparing');
    const approved = permitView(zero, [rec('lgu_electrical', { status: 'approved', submittedOn: '2026-12-01', approvedOn: '2026-12-03' })], [], '2026-12-30');
    expect(approved.find((s) => s.def.code === 'lgu_electrical')!.late).toBe(false);
  });
  it('a requirement is done when ticked or when a file is filed against it', () => {
    const v = permitView(zero, [rec('lgu_electrical', { checked: ['permit_form'] })], [{ id: '1', stepCode: 'lgu_electrical', reqCode: 'receipt', kind: 'upload', name: 'or.pdf' }], '2026-12-01');
    const reqs = Object.fromEntries(v.find((s) => s.def.code === 'lgu_electrical')!.requirements.map((r) => [r.req.code, r]));
    expect(reqs.permit_form.done && !reqs.permit_form.byFile).toBe(true);
    expect(reqs.receipt.done && reqs.receipt.byFile).toBe(true);
    expect(reqs.sealed_plans.done).toBe(false);
  });
  it('summary counts only the steps that apply', () => {
    const v = permitView(zero, [rec('pee_seal', { status: 'approved' }), rec('erc_coc', { status: 'not_needed' })], [], '2026-12-01');
    const s = permitSummary(v);
    expect(s.needed).toBe(PERMIT_STEPS.length - 2); // net metering + ERC not needed
    expect(s.done).toBe(1);
    expect(s.next!.def.code).toBe('lgu_electrical');
  });
  it('step and requirement codes fit the database check', () => {
    for (const s of PERMIT_STEPS) {
      expect(s.code).toMatch(/^[a-z0-9_]{2,40}$/);
      const codes = s.requirements.map((r) => r.code);
      expect(new Set(codes).size).toBe(codes.length);
      for (const c of codes) expect(c).toMatch(/^[a-z0-9_]{2,40}$/);
    }
  });
  it('printable checklist escapes text and carries the PEE disclaimer and the rules date', () => {
    const html = permitChecklistHtml(permitView(zero, [rec('lgu_electrical', { notes: '<script>x</script>' })], [], '2026-12-01'), {
      clientName: 'A & B', siteAddress: 'QC', today: '2026-12-01', exportMode: 'zero',
    });
    expect(html).not.toContain('<script>x');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('must be signed and sealed by a licensed PEE');
    expect(html).toContain('2026-12-01');
  });
});

describe('files', () => {
  it('safe storage names', () => {
    expect(safeFileName('Electrical Permit (signed) ñ.pdf')).toBe('Electrical_Permit_signed_n.pdf');
    expect(safeFileName('../../x.pdf')).toBe('x.pdf');
    expect(safeFileName('')).toBe('file');
  });
  it('files the approved quote first, never a draft', () => {
    const q = (id: string, status: QuoteRow['status'], draft = false): QuoteRow => ({ id, quoteNo: id, option: 'Better', status, totalPhp: 1, issuedOn: null, validUntil: null, pdfPath: `p/${id}.pdf`, draft });
    expect(quoteForPermits([q('d', 'draft', true), q('s', 'sent'), q('a', 'approved')])!.id).toBe('a');
    expect(quoteForPermits([q('d', 'draft', true), q('x', 'draft')])!.id).toBe('x');
    expect(quoteForPermits([q('d', 'draft', true)])).toBeNull();
  });
});
