import { csvToRecords, parseCsv } from './csv';

describe('csv-Parser', () => {
  describe('parseCsv', () => {
    it('parst Komma-getrennte Zeilen', () => {
      expect(parseCsv('a,b,c\n1,2,3')).toEqual([
        ['a', 'b', 'c'],
        ['1', '2', '3'],
      ]);
    });

    it('erkennt Semikolon als Trennzeichen automatisch (Excel-DE)', () => {
      expect(parseCsv('name;ip;mac\nsw1;10.0.0.1;aa:bb:cc:dd:ee:ff')).toEqual([
        ['name', 'ip', 'mac'],
        ['sw1', '10.0.0.1', 'aa:bb:cc:dd:ee:ff'],
      ]);
    });

    it('entscheidet das Trennzeichen anhand der ersten Zeile', () => {
      // Erste Zeile hat mehr Kommas -> Komma, auch wenn spätere Zeilen Semikolons enthalten.
      expect(parseCsv('a,b\nx;y,z')).toEqual([
        ['a', 'b'],
        ['x;y', 'z'],
      ]);
    });

    it('unterstützt Anführungszeichen, escapte Anführungszeichen und Zeilenumbrüche im Feld', () => {
      const text = 'name,notiz\n"Gerät ""A""","Zeile 1\nZeile 2"\n"a,b",c';
      expect(parseCsv(text)).toEqual([
        ['name', 'notiz'],
        ['Gerät "A"', 'Zeile 1\nZeile 2'],
        ['a,b', 'c'],
      ]);
    });

    it('normalisiert CRLF/CR und entfernt eine UTF-8-BOM', () => {
      expect(parseCsv('﻿a,b\r\n1,2\r3,4')).toEqual([
        ['a', 'b'],
        ['1', '2'],
        ['3', '4'],
      ]);
    });

    it('verwirft komplett leere Zeilen, behält aber leere Felder', () => {
      expect(parseCsv('a,b\n\n1,\n , \n,2\n')).toEqual([
        ['a', 'b'],
        ['1', ''],
        ['', '2'],
      ]);
    });

    it('liefert für leeren Text ein leeres Array', () => {
      expect(parseCsv('')).toEqual([]);
      expect(parseCsv('\n\n')).toEqual([]);
    });
  });

  describe('csvToRecords', () => {
    it('bildet Kopfzeile auf Objektschlüssel ab (kleingeschrieben, getrimmt)', () => {
      const recs = csvToRecords(' Name ,IP-Adresse\n sw1 , 10.0.0.1 ');
      expect(recs).toEqual([{ name: 'sw1', 'ip-adresse': '10.0.0.1' }]);
    });

    it('macht die Spaltenreihenfolge egal und füllt fehlende Zellen mit leerem String', () => {
      const recs = csvToRecords('ip,name,notiz\n10.0.0.1,sw1');
      expect(recs).toEqual([{ ip: '10.0.0.1', name: 'sw1', notiz: '' }]);
    });

    it('ignoriert überzählige Zellen ohne Header', () => {
      const recs = csvToRecords('a\n1,2,3');
      expect(recs).toEqual([{ a: '1' }]);
    });

    it('liefert für nur-Kopfzeile bzw. leeren Text ein leeres Array', () => {
      expect(csvToRecords('a,b')).toEqual([]);
      expect(csvToRecords('')).toEqual([]);
    });
  });
});
