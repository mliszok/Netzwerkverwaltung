import PDFDocument from 'pdfkit';
import type { CabinetReport, CabinetRow, CabinetState } from './cabinet-report';

const MARGIN = 34;
const LINE_HEIGHT = 12;
const PADDING = 4;
const INK = '#18252b';
const MUTED = '#4c5b62';
const ACCENT = '#245c69';
const LINE = '#bdc8cd';
const KEYS: (keyof CabinetRow)[] = ['port', 'patch', 'outlet', 'room', 'endpoint', 'vlan', 'state'];
const HEADERS = [
  'Switch-\nPort',
  'Patchfeld / Port',
  'Datendose',
  'Zielraum',
  'Endgerät / Gegenstelle',
  'VLAN',
  'Belegung',
];
const STATES: CabinetState[] = ['Belegt', 'Gepatcht', 'Frei', 'Reserviert', 'Prüfen', 'Uplink', 'Fehler'];

/** Measured wrapping, including unbroken identifiers. Never use ellipsis in documentation. */
function wrap(doc: PDFKit.PDFDocument, value: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (doc.widthOfString(line ? line + ' ' + word : word) <= width) {
        line = line ? line + ' ' + word : word;
        continue;
      }
      if (line) {
        lines.push(line);
        line = '';
      }
      for (const char of word) {
        if (line && doc.widthOfString(line + char) > width) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawCabinetReport(doc: PDFKit.PDFDocument, report: CabinetReport) {
    const width = doc.page.width - 2 * MARGIN;
    const bottom = doc.page.height - 100;
    const widths = [65, 112, 90, 118, 161, 130, width - 676];
    const date = new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Berlin',
    }).format(report.createdAt);
    const summary =
      report.rows.length +
      ' Ports  |  ' +
      STATES.map((s) => {
        const count = report.rows.filter((r) => r.state === s).length;
        return count
          ? count + ' ' + (s === 'Uplink' ? (count === 1 ? 'Uplink' : 'Uplinks') : s.toLocaleLowerCase('de-DE'))
          : '';
      })
        .filter(Boolean)
        .join(' · ');
    const font = (size = 10, bold = false) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    const line = (x: number, y: number, value: string, color = INK) =>
      doc.fillColor(color).text(value, x, y, { lineBreak: false });
    const lines = (values: string[], x: number, y: number, leading = LINE_HEIGHT, color = INK) => {
      values.forEach((value, i) => line(x, y + i * leading, value, color));
    };
    const rule = (y: number) =>
      doc
        .moveTo(MARGIN, y)
        .lineTo(MARGIN + width, y)
        .lineWidth(0.5)
        .strokeColor(LINE)
        .stroke();
    let y = 0;
    let rowCount = 0;
    let tableTop = 0;
    function pageHeader() {
      font(9, true);
      line(MARGIN, 22, 'NETZWERKVERWALTUNG  /  SCHRANKDOKUMENTATION', ACCENT);
      font(26, true);
      const title = wrap(doc, report.hostname, width);
      lines(title, MARGIN, 47, 29);
      let top = 47 + title.length * 29;
      if (title.length === 1 && doc.widthOfString(report.hostname) < width - 290) {
        font(11);
        line(MARGIN + width - 270, 57, 'Portbelegung und Anschlusswege', MUTED);
      }
      font(9.5);
      line(MARGIN, top + 2, summary, MUTED);
      top += 18;
      rule(top);
      const blockWidths = [width * 0.36, width * 0.36, width * 0.28];
      const blocks = [
        ['STANDORT', report.site, report.location],
        ['NETZWERKSCHRANK', report.rack, report.hardware],
        ['DOKUMENTSTAND', date, 'Management-IP: ' + report.managementIp],
      ];
      let x = MARGIN;
      let height = 0;
      blocks.forEach(([label, value, detail], i) => {
        font(8, true);
        line(x, top + 12, label, MUTED);
        font(11, true);
        const first = wrap(doc, value, blockWidths[i] - 14);
        lines(first, x, top + 26, 13);
        font(9);
        const second = wrap(doc, detail, blockWidths[i] - 14);
        lines(second, x, top + 29 + first.length * 13, 11, MUTED);
        height = Math.max(height, 29 + first.length * 13 + second.length * 11);
        x += blockWidths[i];
      });
      y = top + height + 15;
      font(10, true);
      line(MARGIN, y, 'ANSCHLUSSPLAN', ACCENT);
      font(8.5);
      line(MARGIN + width - 235, y + 1, 'Leserichtung: Switch > Patchfeld > Dose', MUTED);
      y += 20;
      font(9.5, true);
      const cells = HEADERS.map((h, i) => wrap(doc, h, widths[i] - 13));
      const headerHeight = Math.max(...cells.map((c) => c.length)) * LINE_HEIGHT + 12;
      doc.rect(MARGIN, y, width, headerHeight).fill('#e0e7ea');
      x = MARGIN;
      cells.forEach((cell, i) => {
        lines(cell, x + 7, y + 6);
        x += widths[i];
      });
      y += headerHeight;
      rule(y);
      tableTop = y;
      rowCount = 0;
      if (bottom - tableTop < 2 * LINE_HEIGHT + 2 * PADDING) {
        throw new Error('Die Geräte- oder Standortbezeichnungen sind zu lang für den Dokumentkopf. Bitte kürzen.');
      }
    }
    function nextPage() {
      doc.addPage();
      pageHeader();
    }
    pageHeader();
      for (const row of report.rows) {
        let cells = KEYS.map((key, i) => {
          font(10, i === 0);
          return wrap(doc, row[key], widths[i] - 13);
        });
        const rowHeight = Math.max(...cells.map((c) => c.length)) * LINE_HEIGHT + 2 * PADDING;
        if (rowCount >= 12 || (y + rowHeight > bottom && y > tableTop)) nextPage();
        let continued = false;
        while (cells.some((cell) => cell.length)) {
          const availableLines = Math.floor((bottom - y - 2 * PADDING) / LINE_HEIGHT);
          const maxLines = Math.max(...cells.map((cell) => cell.length));
          const take = Math.min(availableLines, maxLines);
          if (take < 1) {
            nextPage();
            continue;
          }
          const h = take * LINE_HEIGHT + 2 * PADDING;
          doc
            .rect(MARGIN, y, width, h)
            .fill(row.state === 'Prüfen' || row.state === 'Fehler' ? '#e7ecee' : rowCount % 2 ? '#f5f7f8' : '#ffffff');
          let x = MARGIN;
          cells.forEach((cell, i) => {
            font(10, i === 0);
            lines(cell.slice(0, take), x + 7, y + PADDING);
            x += widths[i];
          });
          if (row.state === 'Prüfen' || row.state === 'Fehler') {
            doc.rect(MARGIN, y, width, h).lineWidth(0.7).strokeColor(INK).stroke();
          }
          doc
            .moveTo(MARGIN + widths[0], y)
            .lineTo(MARGIN + widths[0], y + h)
            .lineWidth(0.4)
            .strokeColor(LINE)
            .stroke();
          y += h;
          rule(y);
          rowCount++;
          cells = cells.map((cell) => cell.slice(take));
          if (cells.some((cell) => cell.length)) {
            nextPage();
            // Repeat the port on continuation pages, without dropping any remaining port text.
            if (!cells[0].length) {
              font(10, true);
              cells[0] = wrap(doc, row.port + ' (Forts.)', widths[0] - 13);
            }
            continued = true;
          }
        }
        if (continued) rowCount = 12; // Next port starts on a fresh page after a split row.
      }
      if (!report.rows.length) {
        font(11);
        line(MARGIN + 7, y + 15, 'Für diesen Netzwerkknoten sind keine Ports dokumentiert.', MUTED);
      }

}
export interface CabinetCover { title: string; overview: string[]; verification?: string }
/** Ein druckbares Paket: Übersicht und vollständige Anschlusspläne aller enthaltenen Switches. */
export function toCabinetPdf(input: CabinetReport | CabinetReport[], cover?: CabinetCover): Promise<Buffer> {
  const reports = Array.isArray(input) ? input : [input];
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: MARGIN, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.info.Title = cover?.title ?? 'Schrankdokumentation - ' + reports[0]?.hostname; doc.info.Author = 'Netzwerkverwaltung';
    try {
      if (cover) {
        doc.font('Helvetica-Bold').fontSize(24).fillColor(INK).text(cover.title);
        doc.moveDown(0.5).font('Helvetica').fontSize(11).fillColor(MUTED).text('Schrankübersicht und Anschlussdokumentation | ' + new Date().toLocaleDateString('de-DE'));
        doc.moveDown().fontSize(10).text('Prüfstand: ' + (cover.verification ?? 'Noch nicht vor Ort bestätigt.'));
        doc.moveDown().font('Helvetica-Bold').fontSize(13).text('SCHRANKÜBERSICHT'); doc.moveDown(0.5).font('Helvetica').fontSize(11);
        for (const value of cover.overview) {
          const height = doc.heightOfString(value, { width: doc.page.width - 2 * MARGIN });
          if (doc.y + height > doc.page.height - 110) { doc.addPage(); doc.font('Helvetica-Bold').fontSize(14).text('Schrankübersicht - Fortsetzung').moveDown().font('Helvetica').fontSize(11); }
          doc.text(value, { width: doc.page.width - 2 * MARGIN }).moveDown(0.35);
        }
        if (!reports.length) doc.moveDown().text('In den ausgewählten Schränken sind keine Netzwerkknoten dokumentiert.');
      }
      reports.forEach((report, index) => { if (index > 0 || cover) doc.addPage(); drawCabinetReport(doc, report); });
      const width = doc.page.width - 2 * MARGIN;
      const bottom = doc.page.height - 100;
      const date = new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Berlin' }).format(reports[0]?.createdAt ?? new Date());
      const font = (size = 10, bold = false) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
      const line = (x: number, y: number, value: string, color = INK) => doc.fillColor(color).text(value, x, y, { lineBreak: false });
      const lines = (values: string[], x: number, y: number, leading: number, color: string) => values.forEach((value, i) => line(x, y + i * leading, value, color));
      const rule = (y: number) => doc.moveTo(MARGIN, y).lineTo(MARGIN + width, y).lineWidth(0.5).strokeColor(LINE).stroke();
      const range = doc.bufferedPageRange();
      for (let page = 0; page < range.count; page++) {
        doc.switchToPage(range.start + page);
        font(8.5);
        const legend =
          'Dokumentierter Stand, keine Live-Messung. Direkt = ohne Patchfeld/Dose. U = untagged, T = tagged. Prüfen = fehlende oder widersprüchliche Zuordnung.';
        lines(wrap(doc, legend, width), MARGIN, bottom + 11, 11, MUTED);
        font(9);
        line(
          MARGIN,
          doc.page.height - 64,
          cover?.verification ? 'Prüfstand: ' + cover.verification : 'Vor Ort geprüft am: __________________   Kürzel: __________   Änderungen: __________________________________',
          MUTED,
        );
        rule(doc.page.height - 40);
        font(8);
        line(MARGIN, doc.page.height - 29, 'Nach Änderungen neu ausdrucken. | Netzwerkverwaltung', MUTED);
        const pagination = date + '  |  Seite ' + (page + 1) + ' von ' + range.count;
        line(MARGIN + width - doc.widthOfString(pagination), doc.page.height - 29, pagination, MUTED);
      }

      doc.end();
    } catch (error) { doc.destroy(); reject(error); }
  });
}
