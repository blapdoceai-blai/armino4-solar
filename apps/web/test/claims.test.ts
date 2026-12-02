import { describe, expect, it } from 'vitest';
import { warrantyView, type TicketRecord, type WarrantyRecord } from '../src/aftersales';
import {
  claimAge,
  claimAlerts,
  claimFormHtml,
  claimFromTicket,
  claimMessage,
  claimNo,
  coverOf,
  fileProblem,
  isOpenClaim,
  stepIndex,
  type ClaimRecord,
} from '../src/claims';

const w = (code: string, product: string, serials: string | null, years: number): WarrantyRecord => ({
  code,
  label: code,
  product,
  serials,
  startOn: null,
  productYears: years,
  performanceYears: null,
  registeredOn: null,
  notes: null,
});
const views = [
  warrantyView(w('panels', '24 × JA Solar JAM66D45-630/LB', 'P1\nP2\nP3', 12), '2026-06-01', '2026-12-02'),
  warrantyView(w('inverter', 'Deye SUN-12K-SG01LP1-EU', '2405012345', 5), '2026-06-01', '2026-12-02'),
];
const ticket: Pick<TicketRecord, 'id' | 'title' | 'description' | 'reportedOn' | 'warrantyCode' | 'category'> = {
  id: 't1',
  title: 'Inverter shows F23, no power since Friday',
  description: 'Screen blank in the morning',
  reportedOn: '2026-11-28',
  warrantyCode: 'inverter',
  category: 'inverter_alarm',
};

const claim = (p: Partial<ClaimRecord> = {}): ClaimRecord => ({
  ...claimFromTicket(ticket, views, '2026-06-01', '2026-12-02'),
  id: 'c1',
  seq: 7,
  filedOn: null,
  decidedOn: null,
  shippedOn: null,
  receivedOn: null,
  closedOn: null,
  supplierUpdatedAt: null,
  createdAt: '2026-11-28T02:00:00Z',
  ...p,
});

describe('warranty claims', () => {
  it('fills a claim from a ticket and the client warranty', () => {
    const c = claimFromTicket(ticket, views, '2026-06-01', '2026-12-02');
    expect(c).toMatchObject({
      ticketId: 't1',
      warrantyCode: 'inverter',
      partType: 'inverter',
      product: 'Deye SUN-12K-SG01LP1-EU',
      serials: '2405012345',
      installedOn: '2026-06-01',
      warrantyEndOn: '2031-06-01',
      failedOn: '2026-11-28',
      errorCode: 'F23',
      status: 'draft',
      claimTo: 'supplier',
    });
  });

  it('drops the panel count and leaves the failed panel serials to the installer', () => {
    const c = claimFromTicket(null, views, '2026-06-01', '2026-12-02', 'panels');
    expect(c.product).toBe('JA Solar JAM66D45-630/LB');
    expect(c.partType).toBe('panel');
    expect(c.serials).toBeNull();
    expect(c.errorCode).toBeNull();
  });

  it('says what is missing before a claim can be filed', () => {
    expect(fileProblem(claim())).toMatch(/Pick the supplier/);
    expect(fileProblem(claim({ supplierId: 's1', serials: null }))).toMatch(/serial/);
    expect(fileProblem(claim({ claimTo: 'brand' }))).toBeNull();
    expect(fileProblem(claim({ claimTo: 'brand', symptoms: ' ' }))).toMatch(/Describe/);
  });

  it('checks the failure date against the warranty end', () => {
    expect(coverOf({ warrantyEndOn: '2031-06-01', failedOn: '2026-11-28' }, '2026-12-02')).toBe('in');
    expect(coverOf({ warrantyEndOn: '2026-01-01', failedOn: '2026-11-28' }, '2026-12-02')).toBe('out');
    expect(coverOf({ warrantyEndOn: null, failedOn: '2026-11-28' }, '2026-12-02')).toBe('unknown');
  });

  it('numbers claims and places them on the progress line', () => {
    expect(claimNo(7)).toBe('WC-0007');
    expect(stepIndex('info_needed')).toBe(stepIndex('in_review'));
    expect(stepIndex('rejected')).toBe(stepIndex('approved'));
    expect(isOpenClaim({ status: 'rejected' })).toBe(false);
    expect(claimAge(claim({ filedOn: '2026-11-01', status: 'filed' }), '2026-12-02')).toBe(31);
  });

  it('raises follow-ups and stuck claims, red first', () => {
    const a = claimAlerts(
      [
        claim({ status: 'filed', filedOn: '2026-10-20', followUpOn: '2026-12-02' }),
        claim({ id: 'c2', seq: 8, status: 'info_needed', filedOn: '2026-11-20', followUpOn: '2026-11-30' }),
        claim({ id: 'c3', seq: 9, status: 'draft', createdAt: '2026-11-20T00:00:00Z' }),
        claim({ id: 'c4', seq: 10, status: 'received', receivedOn: '2026-11-20' }),
        claim({ id: 'c5', seq: 11, status: 'closed', followUpOn: '2026-11-01' }),
      ],
      '2026-12-02',
    );
    const text = a.map((x) => `${x.level} ${x.text}`);
    expect(text[0]).toMatch(/^fail WC-0008/);
    expect(text).toContain('fail WC-0008 Deye SUN-12K-SG01LP1-EU: follow-up was due 2026-11-30 (2 days ago)');
    expect(text).toContain('warn WC-0007 Deye SUN-12K-SG01LP1-EU: follow up today');
    expect(text).toContain('warn WC-0007 Deye SUN-12K-SG01LP1-EU: with the supplier 43 days and no decision');
    expect(text.some((t) => t.includes('WC-0009') && t.includes('not filed yet'))).toBe(true);
    expect(text.some((t) => t.includes('WC-0010') && t.includes('install it and close'))).toBe(true);
    expect(text.some((t) => t.includes('WC-0011'))).toBe(false);
  });

  it('writes a message for a brand with no client name', () => {
    const m = claimMessage(claim({ claimTo: 'brand', contact: 'Deye PH service' }), { companyName: 'A Solar', to: 'Deye PH service', siteCity: 'Quezon City' });
    expect(m).toContain('Warranty claim WC-0007 from A Solar');
    expect(m).toContain('Serial number: 2405012345');
    expect(m).toContain('Error code: F23');
    expect(m).toContain('Site: Quezon City');
  });

  it('prints an A4 claim form with escaped text', () => {
    const html = claimFormHtml(claim({ symptoms: 'Beeps <loud>' }), { companyName: 'A Solar', to: 'X Trading', printedOn: '2026-12-02', photos: [], events: [] });
    expect(html).toContain('size: A4 portrait');
    expect(html).toContain('Warranty claim WC-0007');
    expect(html).toContain('Beeps &lt;loud&gt;');
    expect(html).toContain('Inside warranty');
    expect(html).toContain('Page " counter(page)');
  });
});
