import { EQUIPMENT_PRESETS, FIELD_CATALOG, type EquipmentField } from './catalog';
import { definitionErrors, defaultsFor, presetErrors, referenceValues, valueErrors } from './validation';
describe('Equipment templates', () => {
  it('ships valid templates for network, power, KVM, consoles, servers and sensors', () => {
    expect(presetErrors()).toEqual([]);
    expect(EQUIPMENT_PRESETS.length).toBeGreaterThanOrEqual(22);
    expect(EQUIPMENT_PRESETS.find((p) => p.key === 'ups')!.fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['ratedVA', 'ratedW', 'batteryReplaceAt', 'runtimeTests', 'remainingRuntime']),
    );
    expect(EQUIPMENT_PRESETS.find((p) => p.key === 'kvm')!.fields.map((f) => f.key)).toEqual(
      expect.arrayContaining(['kvmChannels', 'consoleCount', 'kvmComputers']),
    );
  });
  it('rejects redefining functional fields and duplicate keys', () => {
    const p = structuredClone(EQUIPMENT_PRESETS[0]);
    p.fields.push({ ...p.fields[0] });
    expect(definitionErrors(p).join(' ')).toContain('Doppelte');
    p.fields = [
      { key: 'name', label: 'Name', kind: 'text', section: 'Allgemein', required: true, binding: 'name' },
      { key: 'portCount', label: 'Ports', kind: 'text', section: 'Ports', binding: 'portCount' },
    ];
    expect(definitionErrors(p).join(' ')).toContain('Funktionsfelder');
  });
  it('requires a resolvable visibility condition and avoids evaluating malformed list defaults', () => {
    const p = structuredClone(EQUIPMENT_PRESETS.find((p) => p.key === 'other')!);
    p.fields.push({
      key: 'custom',
      label: 'Custom',
      kind: 'text',
      section: 'Extras',
      condition: { field: 'absent', equals: true },
    });
    expect(definitionErrors(p).join(' ')).toContain('nicht vorhandenes');
    p.fields.push({
      key: 'bad',
      label: 'Bad',
      kind: 'list',
      section: 'Extras',
      columns: {} as EquipmentField[],
      defaultValue: [{}],
    });
    expect(() => definitionErrors(p)).not.toThrow();
    expect(definitionErrors(p).length).toBeGreaterThan(0);
  });
  it('validates numeric units, optional booleans and exact dates', () => {
    const fields = FIELD_CATALOG.filter((f) => ['ratedVA', 'phases', 'purchasedAt', 'bypass'].includes(f.key));
    expect(valueErrors(fields, { ratedVA: 1500, phases: 1, purchasedAt: '2026-10-13', bypass: false })).toEqual([]);
    expect(valueErrors(fields, { ratedVA: -1, phases: 1.5, purchasedAt: '2026-02-30', bypass: 'yes' })).toHaveLength(4);
  });
  it('validates repeatable rows and collects references from nested fields', () => {
    const field = FIELD_CATALOG.find((f) => f.key === 'kvmComputers')!;
    const values = { kvmComputers: [{ channel: 1, computer: { kind: 'device', id: 12 }, adapter: 'USB-HDMI' }] };
    expect(valueErrors([field], values)).toEqual([]);
    expect(referenceValues([field], values)).toEqual([{ kind: 'device', id: 12 }]);
    expect(valueErrors([field], { kvmComputers: [{ channel: -1 }] }).length).toBe(1);
  });
  it('keeps archived values immutable and allows new missing required fields on existing objects', () => {
    const fields: EquipmentField[] = [
      { key: 'name', label: 'Name', kind: 'text', section: 'Allgemein', required: true },
      { key: 'retired', label: 'Old', kind: 'text', section: 'Extras', archived: true },
      { key: 'newField', label: 'New', kind: 'text', section: 'Extras', required: true },
    ];
    expect(valueErrors(fields, { name: 'UPS', retired: 'kept' }, { name: 'UPS', retired: 'kept' })).toEqual([]);
    expect(
      valueErrors(fields, { name: 'UPS', retired: 'changed' }, { name: 'UPS', retired: 'kept' }).join(' '),
    ).toContain('archiviertes');
    expect(valueErrors(fields, { name: 'UPS' }).join(' ')).toContain('erforderlich');
  });
  it('requires a timestamp and source for measurements, while permitting negative temperatures', () => {
    const field = FIELD_CATALOG.find((f) => f.key === 'temperature')!;
    expect(
      valueErrors([field], { temperature: { value: -2, source: 'Manuell', measuredAt: '2026-10-13T09:00:00.000Z' } }),
    ).toEqual([]);
    expect(valueErrors([field], { temperature: { value: 30 } })).toHaveLength(1);
  });
  it('rejects credential-bearing URLs and validates IPv4 / IPv6 addresses', () => {
    const fields = FIELD_CATALOG.filter((f) => ['managementUrl', 'managementIp'].includes(f.key));
    expect(valueErrors(fields, { managementUrl: 'https://example.test/admin', managementIp: '2001:db8::1' })).toEqual(
      [],
    );
    expect(
      valueErrors(fields, { managementUrl: 'https://user:password@example.test', managementIp: '999.1.1.1' }),
    ).toHaveLength(2);
  });
  it('supports zero-U defaults without requiring an HE value', () => {
    const p = EQUIPMENT_PRESETS.find((p) => p.key === 'pdu')!;
    expect(valueErrors(p.fields, { ...defaultsFor(p.fields), name: 'PDU A', rackUnits: 0 })).toEqual([]);
  });
  it('validates supplied hidden values and rejects preset object references', () => {
    const fields: EquipmentField[] = [
      { key: 'enabled', label: 'Enabled', kind: 'boolean', section: 'Test' },
      {
        key: 'ref',
        label: 'Ref',
        kind: 'reference',
        section: 'Test',
        required: true,
        condition: { field: 'enabled', equals: true },
      },
    ];
    expect(valueErrors(fields, { enabled: false })).toEqual([]);
    expect(valueErrors(fields, { enabled: false, ref: { kind: 'device', id: 'invalid' } })).toHaveLength(1);
    const p = structuredClone(EQUIPMENT_PRESETS.find((p) => p.key === 'kvm')!);
    p.fields.push({ ...fields[1], condition: undefined, defaultValue: { kind: 'device', id: 12 } });
    expect(definitionErrors(p).join(' ')).toContain('Vorlagenstandard');
  });
  it('rejects malformed functional choices and object references in list defaults without throwing', () => {
    const p = structuredClone(EQUIPMENT_PRESETS.find((p) => p.key === 'kvm')!);
    p.fields.find((f) => f.key === 'mountMode')!.options = {} as string[];
    expect(() => definitionErrors(p)).not.toThrow();
    expect(definitionErrors(p).join(' ')).toContain('Auswahleinträge');
    const valid = structuredClone(EQUIPMENT_PRESETS.find((p) => p.key === 'kvm')!);
    valid.fields.find((f) => f.key === 'kvmComputers')!.defaultValue = [
      { channel: 1, computer: { kind: 'device', id: 12 } },
    ];
    expect(definitionErrors(valid).join(' ')).toContain('Vorlagenstandard');
  });
});
