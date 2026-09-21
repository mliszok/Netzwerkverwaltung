import { unzipSync, strFromU8 } from 'fflate';
import { toCsv, toXlsx, type ExportReport } from './export.formatters';

// Eine .xlsx-Datei ist ein ZIP aus XML-Dateien. Die Tests packen das Ergebnis
// wieder aus und pruefen den Inhalt, statt sich auf die Bibliothek zu verlassen
// (bis v1.49 war das exceljs, seitdem write-excel-file).
function entpacken(buffer: Buffer): Record<string, string> {
  const dateien = unzipSync(new Uint8Array(buffer));
  return Object.fromEntries(Object.entries(dateien).map(([name, inhalt]) => [name, strFromU8(inhalt)]));
}

const bericht: ExportReport = {
  title: 'Portliste',
  columns: [
    { header: 'Bezeichnung', key: 'name', width: 30 },
    { header: 'Portnummer', key: 'port' },
    { header: 'Gemischt', key: 'mix', width: 12 },
  ],
  rows: [
    { name: 'Büro 1.02 „Süd"', port: 24, mix: 'Text' },
    { name: 'Serverraum', port: 1, mix: 7 },
    { name: 'Semikolon; und "Anfuehrung"', port: 48, mix: '' },
    { name: 'Raum <A&B>', port: 2, mix: 'x' },
  ],
};

describe('toXlsx', () => {
  it('erzeugt eine ZIP-Struktur mit Arbeitsblatt "Export"', async () => {
    const dateien = entpacken(await toXlsx(bericht));
    expect(Object.keys(dateien)).toEqual(expect.arrayContaining(['xl/workbook.xml', 'xl/worksheets/sheet1.xml']));
    expect(dateien['xl/workbook.xml']).toContain('name="Export"');
  });

  it('uebernimmt die Spaltenbreiten, fehlende Angaben mit 22', async () => {
    const blatt = entpacken(await toXlsx(bericht))['xl/worksheets/sheet1.xml'];
    expect(blatt).toContain('width="30"');
    expect(blatt).toContain('width="22"');
    expect(blatt).toContain('width="12"');
  });

  it('schreibt die Kopfzeile und Textwerte inklusive Umlauten', async () => {
    const dateien = entpacken(await toXlsx(bericht));
    const texte = dateien['xl/sharedStrings.xml'] ?? '';
    for (const wert of ['Bezeichnung', 'Portnummer', 'Gemischt', 'Serverraum']) {
      expect(texte).toContain(wert);
    }
    // Umlaute und typografische Zeichen stehen als UTF-8 in der XML-Datei.
    expect(texte).toContain('Büro 1.02 „Süd"');
  });

  it('maskiert XML-Sonderzeichen in Werten', async () => {
    const texte = entpacken(await toXlsx(bericht))['xl/sharedStrings.xml'] ?? '';
    // Ohne Maskierung waere die Datei kaputt und Excel wuerde sie ablehnen.
    expect(texte).toContain('Raum &lt;A&amp;B&gt;');
    expect(texte).not.toContain('Raum <A&B>');
  });

  it('schreibt Zahlen als Zahl, nicht als Text', async () => {
    const blatt = entpacken(await toXlsx(bericht))['xl/worksheets/sheet1.xml'];
    // Zahlzellen tragen kein t="s" (shared string), sondern den Wert direkt.
    expect(blatt).toMatch(/<c r="B2"[^>]*><v>24<\/v><\/c>/);
    expect(blatt).toMatch(/<c r="C3"[^>]*><v>7<\/v><\/c>/);
  });

  it('laesst leere Werte als leere Zelle aus', async () => {
    const blatt = entpacken(await toXlsx(bericht))['xl/worksheets/sheet1.xml'];
    expect(blatt).not.toContain('r="C4"');
  });
});

describe('toCsv', () => {
  it('trennt mit Semikolon, maskiert Anfuehrungszeichen und beginnt mit BOM', () => {
    const text = toCsv(bericht).toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1).split('\r\n')[0]).toBe('Bezeichnung;Portnummer;Gemischt');
    expect(text).toContain('"Semikolon; und ""Anfuehrung"""');
  });
});
