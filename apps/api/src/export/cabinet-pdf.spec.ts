import { inflateSync } from 'node:zlib';
import { toCabinetPdf } from './cabinet-pdf';
import type { CabinetReport, CabinetRow } from './cabinet-report';

function report(count: number): CabinetReport {
  return {
    hostname: 'SW-OG2-01',
    site: 'Rathaus · Hauptgebäude',
    location: '2. OG · Technikraum',
    rack: 'NV-OG2-01 · HE 18',
    hardware: 'Switch',
    managementIp: '192.0.2.12',
    createdAt: new Date('2026-10-08T10:00:00Z'),
    rows: Array.from({ length: count }, (_, i): CabinetRow => ({
      port: String(i + 1).padStart(2, '0'),
      patch: 'PP-A / ' + (i + 1),
      outlet: 'D-201-01',
      room: '201 · Büro',
      endpoint: 'PC-Sekretariat',
      vlan: '10 U',
      state: 'Belegt',
    })),
  };
}
// Inspect real PDFKit page streams, including text split into kerning segments.
function inspect(buffer: Buffer) {
  const raw = buffer.toString('latin1');
  const texts: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let stream: string;
    try {
      stream = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const text of stream.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      texts.push(
        [...text[1].matchAll(/<([0-9a-f]+)>/gi)].map((h) => Buffer.from(h[1], 'hex').toString('latin1')).join(''),
      );
    }
  }
  return { pages: (raw.match(/\/Type \/Page\b/g) ?? []).length, text: texts.join('\n') };
}

describe('Schrankdokumentation PDF', () => {
  it.each([
    [0, 1],
    [24, 2],
    [48, 4],
    [50, 5],
  ])('druckt %i Ports auf %i Seiten mit wiederholtem Kopf', async (count, pages) => {
    const pdf = await toCabinetPdf(report(count));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const result = inspect(pdf);
    expect(result.pages).toBe(pages);
    expect(result.text.split('SCHRANKDOKUMENTATION').length - 1).toBe(pages);
    expect(result.text.split('Patchfeld / Port').length - 1).toBe(pages);
    for (let p = 1; p <= pages; p++) expect(result.text).toContain('Seite ' + p + ' von ' + pages);
    if (!count) expect(result.text).toContain('keine Ports dokumentiert');
  });
  it('setzt sehr lange Zellen auf Folgeseiten fort und verliert kein Textende', async () => {
    const data = report(1);
    data.rows[0].endpoint = Array.from({ length: 150 }, (_, i) => 'Geraet-' + i).join('\n') + '\nENDE-DER-GERAETELISTE';
    data.rows[0].patch = 'PATCHFELD' + 'X'.repeat(200) + 'FERTIG';
    const result = inspect(await toCabinetPdf(data));
    expect(result.pages).toBeGreaterThan(1);
    expect(result.text).toContain('(Forts.)');
    expect(result.text).toContain('ENDE-DER-GERAETELISTE');
    for (let i = 0; i < 150; i++) expect(result.text).toContain('Geraet-' + i);
    expect(result.text.replace(/\n/g, '')).toContain('PATCHFELD' + 'X'.repeat(200) + 'FERTIG');
  });
});
