// Minimaler, abhängigkeitsfreier CSV-Parser (RFC-4180-nah): unterstützt
// Trennung per Komma oder Semikolon (automatisch erkannt), doppelte
// Anführungszeichen zum Escapen und Felder mit Zeilenumbrüchen.

/** Parst CSV-Text in ein Array von Zeilen (jede Zeile ein Array von Feldern). */
export function parseCsv(text: string): string[][] {
  // BOM entfernen, Zeilenenden normalisieren.
  const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const delimiter = detectDelimiter(input);

  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (inQuotes) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } // escaptes Anführungszeichen
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === delimiter) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  // letztes Feld/Zeile (sofern nicht leer abgeschlossen)
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // komplett leere Zeilen verwerfen
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

function detectDelimiter(input: string): ',' | ';' {
  const firstLine = input.split('\n', 1)[0] ?? '';
  return firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
}

/**
 * Wandelt eine geparste CSV mit Kopfzeile in Objekte um. Header werden
 * kleingeschrieben und getrimmt, sodass die Spaltenreihenfolge egal ist.
 */
export function csvToRecords(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((cells) => {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      rec[h] = (cells[i] ?? '').trim();
    });
    return rec;
  });
}
