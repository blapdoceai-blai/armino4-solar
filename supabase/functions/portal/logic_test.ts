import { assert, assertEquals } from 'jsr:@std/assert@1';
import { CATEGORY_CODES, isOpenStatus, LIMITS, parsePhoto, parseReport, photoPath, publicSummary, publicTicket, publicWarranty } from './logic.ts';

const ID = '11111111-2222-3333-4444-555555555555';
const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const jpeg = (n = 200) => `data:image/jpeg;base64,${b64([0xff, 0xd8, 0xff, 0xe0, ...new Array(n).fill(1)])}`;

Deno.test('report: category, title and name are required; text is trimmed', () => {
  assertEquals(parseReport({ category: 'x', title: 'No power', name: 'Ana' }), 'Choose what the problem is');
  assertEquals(parseReport({ category: 'no_power', title: ' ', name: 'Ana' }), 'Write a short title for the problem');
  assertEquals(parseReport({ category: 'no_power', title: 'No power', name: '' }), 'Type your name');
  const r = parseReport({ category: 'no_power', title: '  No   power  ', name: ' Ana Cruz ', contact: '0917', description: 'Since 8 AM', urgent: true });
  assertEquals(r, { title: 'No power', category: 'no_power', description: 'Since 8 AM', name: 'Ana Cruz', contact: '0917', urgent: true });
  const long = parseReport({ category: 'other', title: 'x'.repeat(500), name: 'Ana', urgent: 'yes' });
  assert(typeof long !== 'string' && long.title.length === 200 && long.urgent === false && long.contact === null);
});

Deno.test('photo: only real JPEG/PNG/WebP up to 5 MB, on a ticket id', () => {
  assertEquals(parsePhoto({ ticket_id: 'x', image: jpeg() }), 'Choose the problem report first');
  assertEquals(parsePhoto({ ticket_id: ID, image: 'data:image/gif;base64,R0lGOD' }), 'Choose a photo (JPEG, PNG or WebP)');
  assertEquals(parsePhoto({ ticket_id: ID, image: `data:image/png;base64,${b64(new Array(200).fill(1))}` }), 'That file is not a photo');
  assertEquals(parsePhoto({ ticket_id: ID, image: `data:image/webp;base64,${b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20, ...new Array(200).fill(1)])}` }), 'That file is not a photo');
  const big = 'A'.repeat(Math.ceil((LIMITS.photoBytes * 4) / 3) + 100);
  assertEquals(parsePhoto({ ticket_id: ID, image: `data:image/jpeg;base64,${big}` }), 'The photo is larger than 5 MB');
  const ok = parsePhoto({ ticket_id: ID, image: jpeg(), caption: ' inverter screen ' });
  assert(typeof ok !== 'string');
  assertEquals([ok.mime, ok.ext, ok.caption, ok.bytes.length], ['image/jpeg', 'jpg', 'inverter screen', 204]);
});

Deno.test('photo path stays under <company>/<client>/service/ (migration 29 guard)', () => {
  assertEquals(photoPath('co', 'cl', ID, 'u', 'jpg'), `co/cl/service/${ID}/u-client.jpg`);
});

Deno.test('client sees no cost, crew or internal notes', () => {
  const t = publicTicket({ id: ID, title: 'F23', category: 'inverter_alarm', priority: 'urgent', status: 'scheduled', reported_on: '2027-01-02', visit_on: '2027-01-04', cost_php: 1500, assigned_to: 'Jun', source: 'portal' });
  assertEquals(Object.keys(t).includes('cost_php') || Object.keys(t).includes('assignedTo'), false);
  assertEquals([t.status, t.visitOn, t.fromClient], ['scheduled', '2027-01-04', true]);
  const w = publicWarranty({ code: 'panels', label: 'Solar panels', product_years: '12.0', performance_years: null, notes: 'internal' });
  assertEquals([w.productYears, w.performanceYears, w.notes], [12, null, null]);
  assert(isOpenStatus('waiting_parts') && !isOpenStatus('resolved'));
});

Deno.test('summary keeps only the expected fields', () => {
  const s = publicSummary({ systemText: '24 × JinKo 615 W', kWp: 14.76, hasBattery: true, evil: '<script>', warranties: [{ code: 'panels', label: 'Solar panels', productYears: 12, serials: 'SN' }, { bad: 1 }] });
  assertEquals(s.systemText, '24 × JinKo 615 W');
  assertEquals(s.warranties.length, 1);
  assertEquals([s.warranties[0]!.serials, s.warranties[0]!.unsaved], [null, true]);
  assertEquals('evil' in s, false);
  assertEquals(publicSummary(null).warranties, []);
});

Deno.test('categories match the After-sales tab', async () => {
  const src = await Deno.readTextFile(new URL('../../../apps/web/src/aftersales.ts', import.meta.url));
  const codes = [...src.matchAll(/\{ code: '([a-z_]+)', label: '/g)].map((m) => m[1]);
  assertEquals(codes, [...CATEGORY_CODES]);
});
