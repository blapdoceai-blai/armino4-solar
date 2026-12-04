import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { priceListFileProblem, xlsxToCsv } from '../src/cloud/priceListUpload';

/** A minimal zip (deflated entries) like an .xlsx. */
function zip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(enc.encode(name));
    const data = deflateRawSync(Buffer.from(enc.encode(text)));
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt16LE(n.length, 26);
    locals.push(lh, n, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(offset, 42);
    centrals.push(ch, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...locals, cd, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length) as ArrayBuffer;
}

describe('price list upload', () => {
  it('turns an Excel price list into CSV rows, every sheet', async () => {
    const csv = await xlsxToCsv(
      zip({
        'xl/workbook.xml': '<workbook><sheets><sheet name="Inverters" sheetId="1"/><sheet name="Cables &amp; MC4" sheetId="2"/></sheets></workbook>',
        'xl/sharedStrings.xml': '<sst><si><t>Brand</t></si><si><t>Model</t></si><si><t>Price</t></si><si><t>Deye</t></si><si><r><t>SUN-10K</t></r><r><t xml:space="preserve">-SG06LP1</t></r></si><si><t>PV wire, 4 mm²</t></si></sst>',
        'xl/worksheets/sheet1.xml':
          '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3" t="s"><v>4</v></c><c r="D3"><v>58500</v></c></row></sheetData></worksheet>',
        'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="B1" t="s"><v>5</v></c><c r="C1" t="inlineStr"><is><t>4,200 / roll</t></is></c></row></sheetData></worksheet>',
      }),
    );
    expect(csv).toBe('# Sheet: Inverters\nBrand,Model,Price\nDeye,SUN-10K-SG06LP1,,58500\n\n# Sheet: Cables & MC4\n,"PV wire, 4 mm²","4,200 / roll"');
  });
  it('accepts PDF, photos, Excel and CSV only', () => {
    expect(priceListFileProblem({ name: 'list.pdf', type: 'application/pdf', size: 1000 })).toBeNull();
    expect(priceListFileProblem({ name: 'list.xlsx', type: '', size: 1000 })).toBeNull();
    expect(priceListFileProblem({ name: 'list.xls', type: 'application/vnd.ms-excel', size: 1000 })).toMatch(/xlsx/);
    expect(priceListFileProblem({ name: 'list.docx', type: 'application/msword', size: 1000 })).toMatch(/PDF/);
    expect(priceListFileProblem({ name: 'big.pdf', type: 'application/pdf', size: 20 * 1024 * 1024 })).toMatch(/10 MB/);
  });
});
