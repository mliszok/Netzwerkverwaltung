import { isIP } from 'node:net';
import { isValidMac } from '../common/validators/network.validator';
import {
  EQUIPMENT_PRESETS,
  FIELD_CATALOG,
  TARGETS,
  EMPTY_CAPABILITIES,
  type EquipmentField,
  type EquipmentCapabilities,
} from './catalog';
export type Values = Record<string, unknown>;
export const isRecord = (v: unknown): v is Values => !!v && typeof v === 'object' && !Array.isArray(v);
const KEY = /^[a-z][a-zA-Z0-9_]{0,63}$/;
const KINDS = ['text', 'number', 'boolean', 'date', 'choice', 'url', 'ip', 'reference', 'list', 'measurement'];
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
export function definitionErrors(value: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(value)) return ['Ungültige Vorlage.'];
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100)
    errors.push('Name: 1 bis 100 Zeichen.');
  if (!TARGETS.includes(value.target as (typeof TARGETS)[number])) errors.push('Ungültiger Erfassungsbereich.');
  if (typeof value.icon !== 'string' || !/^[a-z0-9-]{1,50}$/.test(value.icon)) errors.push('Ungültiges Symbol.');
  if (typeof value.color !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value.color)) errors.push('Ungültige Farbe.');
  const caps = value.capabilities;
  if (
    !isRecord(caps) ||
    Object.keys(caps).some((k) => !Object.prototype.hasOwnProperty.call(EMPTY_CAPABILITIES, k)) ||
    Object.keys(EMPTY_CAPABILITIES).some((k) => typeof caps[k] !== 'boolean')
  )
    errors.push('Ungültige Funktionsauswahl.');
  else {
    if (caps.networkPorts !== (value.target === 'switch'))
      errors.push(
        'Netzwerkknoten benötigen die Netzwerkport-Verwaltung; andere Bereiche nutzen ihre vorhandenen Geräteanschlüsse.',
      );
    if ((caps.vlans || caps.snmp || caps.lldp) && !caps.networkPorts)
      errors.push('VLAN, SNMP und LLDP/CDP benötigen Netzwerkports.');
    if (caps.lldp && !caps.snmp) errors.push('LLDP-/CDP-Abfragen benötigen SNMP.');
  }
  const fields = value.fields;
  const check = (raw: unknown, depth: number, path: string) => {
    if (!Array.isArray(raw) || raw.length > (depth ? 20 : 160)) {
      errors.push(`${path}: zu viele oder ungültige Felder.`);
      return;
    }
    const keys = new Set<string>();
    for (const entry of raw) {
      if (!isRecord(entry) || typeof entry.key !== 'string' || !KEY.test(entry.key) || forbidden.has(entry.key)) {
        errors.push(`${path}: ungültige Feldkennung.`);
        continue;
      }
      const field = entry as unknown as EquipmentField;
      if (keys.has(field.key)) errors.push(`Doppelte Feldkennung: ${field.key}.`);
      keys.add(field.key);
      if (
        !KINDS.includes(field.kind) ||
        typeof field.label !== 'string' ||
        !field.label.trim() ||
        field.label.length > 100 ||
        typeof field.section !== 'string' ||
        field.section.length > 80
      )
        errors.push(`${field.key}: ungültiger Feldtyp oder Beschriftung.`);
      for (const key of ['required', 'archived', 'integer'] as const)
        if (field[key] !== undefined && typeof field[key] !== 'boolean')
          errors.push(`${field.key}: ${key} muss Ja/Nein sein.`);
      for (const key of ['min', 'max'] as const)
        if (field[key] !== undefined && (typeof field[key] !== 'number' || !Number.isFinite(field[key])))
          errors.push(`${field.key}: ungültiger Grenzwert.`);
      if (field.min !== undefined && field.max !== undefined && field.min > field.max)
        errors.push(`${field.key}: Minimum größer als Maximum.`);
      if (field.unit !== undefined && (typeof field.unit !== 'string' || field.unit.length > 30))
        errors.push(`${field.key}: ungültige Einheit.`);
      if (field.help !== undefined && (typeof field.help !== 'string' || field.help.length > 500))
        errors.push(`${field.key}: Hilfetext zu lang.`);
      if (field.binding !== undefined || (!depth && FIELD_CATALOG.find((f) => f.key === field.key)?.binding)) {
        const original = FIELD_CATALOG.find((f) => f.key === field.key);
        if (depth || original?.binding !== field.binding || original?.kind !== field.kind)
          errors.push(`${field.key}: Funktionsfelder dürfen nicht umdefiniert werden.`);
        if (
          original?.binding &&
          original.options &&
          Array.isArray(field.options) &&
          field.options.some((option) => !original.options!.includes(option))
        )
          errors.push(`${field.key}: Funktionswerte müssen aus der Standardsammlung stammen.`);
      }
      if (field.kind === 'reference' && field.defaultValue !== undefined && field.defaultValue !== null)
        errors.push(`${field.key}: Objektzuordnungen werden am Gerät gewählt, nicht als Vorlagenstandard.`);
      if (
        field.kind === 'choice' &&
        (!Array.isArray(field.options) ||
          !field.options.length ||
          field.options.length > 100 ||
          field.options.some((o) => typeof o !== 'string' || !o.trim() || o.length > 100) ||
          new Set(field.options).size !== field.options.length)
      )
        errors.push(`${field.key}: ungültige Auswahleinträge.`);
      if (field.kind === 'list') {
        if (depth) errors.push(`${field.key}: Listen können keine weiteren Listen enthalten.`);
        else check(field.columns, depth + 1, field.key);
      }
      if (
        field.condition &&
        (!isRecord(field.condition) ||
          typeof field.condition.field !== 'string' ||
          !KEY.test(field.condition.field) ||
          !['string', 'boolean', 'number'].includes(typeof field.condition.equals))
      )
        errors.push(`${field.key}: ungültige Sichtbarkeitsregel.`);
      if (field.defaultValue !== undefined && !errors.length)
        errors.push(
          ...valueErrors([{ ...field, condition: undefined }], { [field.key]: field.defaultValue }, {}, false),
        );
    }
    for (const entry of raw)
      if (isRecord(entry) && isRecord(entry.condition) && !keys.has(String(entry.condition.field)))
        errors.push(`${entry.key}: Bedingung verweist auf ein nicht vorhandenes Feld.`);
  };
  check(fields, 0, 'Felder');
  if (Array.isArray(fields)) {
    const name = fields.find((f) => isRecord(f) && f.key === 'name');
    if (!name || !name.required || name.archived || name.binding !== 'name')
      errors.push('Bezeichnung muss als Pflichtfeld erhalten bleiben.');
    if (
      isRecord(caps) &&
      caps.networkPorts &&
      !fields.some((f) => isRecord(f) && f.key === 'portCount' && f.binding === 'portCount' && !f.archived)
    )
      errors.push('Netzwerkport-Anzahl fehlt.');
    if (value.target !== 'switch' && fields.some((f) => isRecord(f) && f.key === 'portCount' && !f.archived))
      errors.push(
        'Netzwerkport-Anzahl ist ein Funktionsfeld für Netzwerkknoten. Andere Geräte dokumentieren ihre Schnittstellen unter Anschlüsse.',
      );
  }
  if (JSON.stringify(value).length > 100_000) errors.push('Vorlage zu groß.');
  if (!errors.length && referenceValues(fields as EquipmentField[], defaultsFor(fields as EquipmentField[])).length)
    errors.push('Objektzuordnungen werden am Gerät gewählt, nicht als Vorlagenstandard.');
  return errors.slice(0, 30);
}
export const fieldVisible = (f: EquipmentField, values: Values) =>
  !f.archived && (!f.condition || values[f.condition.field] === f.condition.equals);
export function valueErrors(
  fields: EquipmentField[],
  values: Values,
  previous: Values = {},
  requireAll = true,
  prefix = '',
  forceRequired = false,
): string[] {
  const errors: string[] = [];
  for (const key of Object.keys(values))
    if (!fields.some((f) => f.key === key) && !Object.prototype.hasOwnProperty.call(previous, key))
      errors.push(`${prefix}${key}: unbekanntes Feld.`);
  for (const f of fields) {
    const value = values[f.key],
      path = prefix + f.label;
    if (f.archived) {
      if (f.archived && JSON.stringify(value) !== JSON.stringify(previous[f.key]) && value !== undefined)
        errors.push(`${path}: archiviertes Feld kann nicht geändert werden.`);
      continue;
    }
    const empty = value === undefined || value === null || (typeof value === 'string' && !value.trim());
    if (empty) {
      if (
        requireAll &&
        fieldVisible(f, values) &&
        f.required &&
        (forceRequired || f.key === 'name' || previous[f.key] !== undefined || !Object.keys(previous).length)
      )
        errors.push(`${path}: erforderlich.`);
      continue;
    }
    if (f.kind === 'number') {
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        (f.integer && !Number.isInteger(value)) ||
        (f.min !== undefined && value < f.min) ||
        (f.max !== undefined && value > f.max)
      )
        errors.push(`${path}: ungültige Zahl${f.unit ? ' (' + f.unit + ')' : ''}.`);
    } else if (f.kind === 'boolean') {
      if (typeof value !== 'boolean') errors.push(`${path}: Ja/Nein erwartet.`);
    } else if (f.kind === 'reference') {
      if (
        !isRecord(value) ||
        !['switch', 'rackdevice', 'device', 'room', 'rack'].includes(String(value.kind)) ||
        !Number.isSafeInteger(value.id) ||
        Number(value.id) < 1 ||
        (value.label !== undefined && (typeof value.label !== 'string' || value.label.length > 200))
      )
        errors.push(`${path}: ungültige Objektzuordnung.`);
    } else if (f.kind === 'list') {
      if (!Array.isArray(value) || value.length > 100 || value.some((v) => !isRecord(v)))
        errors.push(`${path}: höchstens 100 Einträge.`);
      else
        for (let i = 0; i < value.length; i++)
          errors.push(
            ...valueErrors(
              f.columns ?? [],
              value[i],
              Array.isArray(previous[f.key]) && isRecord((previous[f.key] as unknown[])[i])
                ? (previous[f.key] as Values[])[i]
                : {},
              requireAll,
              `${path}[${i + 1}].`,
              forceRequired,
            ),
          );
    } else if (f.kind === 'measurement') {
      if (
        !isRecord(value) ||
        Object.keys(value).some((k) => !['value', 'source', 'measuredAt'].includes(k)) ||
        typeof value.value !== 'number' ||
        !Number.isFinite(value.value) ||
        typeof value.source !== 'string' ||
        !value.source.trim() ||
        value.source.length > 200 ||
        typeof value.measuredAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T/.test(value.measuredAt) ||
        !Number.isFinite(Date.parse(value.measuredAt))
      )
        errors.push(`${path}: Messwert, Quelle und Zeitpunkt erforderlich.`);
    } else {
      if (typeof value !== 'string' || value.length > (f.key === 'description' ? 1000 : 500))
        errors.push(`${path}: ungültiger oder zu langer Text.`);
      else if (f.kind === 'choice' && !f.options?.includes(value) && value !== previous[f.key])
        errors.push(`${path}: ungültige Auswahl.`);
      else if (
        f.kind === 'date' &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== value)
      )
        errors.push(`${path}: ungültiges Datum.`);
      else if (f.kind === 'ip' && !isIP(value)) errors.push(`${path}: ungültige IP-Adresse.`);
      else if ((f.key === 'macAddress' || f.key === 'mac') && !isValidMac(value))
        errors.push(`${path}: ungültige MAC-Adresse.`);
      else if (f.kind === 'url') {
        try {
          const u = new URL(value);
          if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
            errors.push(`${path}: HTTP-/HTTPS-Adresse ohne Zugangsdaten erforderlich.`);
        } catch {
          errors.push(`${path}: ungültige URL.`);
        }
      }
    }
  }
  return errors.slice(0, 30);
}
export function defaultsFor(fields: EquipmentField[]): Values {
  return Object.fromEntries(
    fields.filter((f) => !f.archived && f.defaultValue !== undefined).map((f) => [f.key, f.defaultValue]),
  );
}
export function capabilities(value: unknown): EquipmentCapabilities {
  return { ...EMPTY_CAPABILITIES, ...(isRecord(value) ? value : {}) } as EquipmentCapabilities;
}
export function referenceValues(fields: EquipmentField[], values: Values): Values[] {
  const result: Values[] = [];
  for (const f of fields) {
    const v = values[f.key];
    if (f.kind === 'reference' && isRecord(v)) result.push(v);
    if (f.kind === 'list' && Array.isArray(v))
      for (const row of v) if (isRecord(row)) result.push(...referenceValues(f.columns ?? [], row));
  }
  return result;
}
// Einmaliger Katalog-Selbstcheck beim Entwickeln/Testen: alle ausgelieferten Vorlagen sind reguläre Definitionen.
export function presetErrors() {
  return EQUIPMENT_PRESETS.flatMap((p) => definitionErrors(p).map((e) => `${p.key}: ${e}`));
}
