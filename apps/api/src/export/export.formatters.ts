import { Workbook } from 'exceljs';
import PDFDocument from 'pdfkit';

export interface ExportColumn {
  header: string;
  key: string;
  width?: number; // relatives Gewicht (PDF) bzw. Spaltenbreite (Excel)
}

export interface ExportReport {
  title: string;
  columns: ExportColumn[];
  rows: Record<string, string | number>[];
}

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

export const contentType: Record<ExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** CSV mit BOM und Semikolon-Trenner (oeffnet sich in Excel mit korrekten Umlauten). */
export function toCsv(report: ExportReport): Buffer {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = report.columns.map((c) => esc(c.header)).join(';');
  const body = report.rows.map((r) => report.columns.map((c) => esc(r[c.key])).join(';'));
  return Buffer.from('﻿' + [head, ...body].join('\r\n'), 'utf8');
}

export async function toXlsx(report: ExportReport): Promise<Buffer> {
  const wb = new Workbook();
  const ws = wb.addWorksheet('Export');
  ws.columns = report.columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 22 }));
  report.rows.forEach((r) => ws.addRow(r));
  ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toPdf(report: ExportReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const landscape = report.columns.length > 6;
    const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 30 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(15).font('Helvetica-Bold').text(report.title);
    doc
      .fontSize(8)
      .font('Helvetica')
      .fillColor('#666')
      .text(`Erstellt: ${new Date().toLocaleString('de-DE')} · ${report.rows.length} Eintraege`);
    doc.fillColor('#000').moveDown(0.5);

    const startX = doc.page.margins.left;
    const usableW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const totalWeight = report.columns.reduce((s, c) => s + (c.width ?? 1), 0);
    const widths = report.columns.map((c) => ((c.width ?? 1) / totalWeight) * usableW);
    const rowH = 16;
    let y = doc.y + 2;

    const drawRow = (cells: (string | number)[], bold: boolean) => {
      if (y + rowH > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      doc.fontSize(8).font(bold ? 'Helvetica-Bold' : 'Helvetica');
      let x = startX;
      report.columns.forEach((c, i) => {
        doc.text(String(cells[i] ?? ''), x + 2, y + 4, {
          width: widths[i] - 4,
          height: rowH - 2,
          ellipsis: true,
          lineBreak: false,
        });
        x += widths[i];
      });
      doc
        .moveTo(startX, y + rowH)
        .lineTo(startX + usableW, y + rowH)
        .strokeColor('#dddddd')
        .stroke();
      y += rowH;
    };

    drawRow(
      report.columns.map((c) => c.header),
      true,
    );
    report.rows.forEach((r) =>
      drawRow(
        report.columns.map((c) => r[c.key]),
        false,
      ),
    );
    doc.end();
  });
}

export async function render(report: ExportReport, format: ExportFormat): Promise<Buffer> {
  if (format === 'xlsx') return toXlsx(report);
  if (format === 'pdf') return toPdf(report);
  return toCsv(report);
}
