import { SaxesParser } from 'saxes';
import { type ParsedConfig, type ConfigPort, MAX_CONFIG_OBJECTS, physicalPort, vlanList } from './config-types';

/** Only selected direct fields of VLAN entities are retained, never credentials or policy objects. */
export function parseSophosXml(text: string): ParsedConfig {
  const result: ParsedConfig = { ports: [], vlans: [], errors: [], warnings: [] };
  const ports = new Map<string, ConfigPort>(),
    names = new Map<number, string>();
  const stack: string[] = [];
  let fields: Record<string, string> | undefined,
    entityDepth = 0,
    line = 0,
    nodes = 0;
  let seenFields = new Set<string>();
  const parser = new SaxesParser({ xmlns: false });
  parser.on('doctype', () => {
    throw new Error('DTD');
  });
  parser.on('processinginstruction', () => {
    throw new Error('PI');
  });
  parser.on('opentag', (tag) => {
    stack.push(tag.name);
    if (++nodes > 50000 || stack.length > 40) throw new Error('XML limits');
    // Export: Configuration/VLAN; API response: Response/VLAN.
    if (stack.length === 2 && tag.name === 'VLAN' && ['Configuration', 'Response'].includes(stack[0])) {
      fields = Object.create(null) as Record<string, string>;
      entityDepth = stack.length;
      line = parser.line + 1;
      seenFields = new Set();
    } else if (
      fields &&
      stack.length === entityDepth + 1 &&
      ['Name', 'Hardware', 'Interface', 'VLANID'].includes(tag.name)
    ) {
      if (seenFields.has(tag.name)) throw new Error('Duplicate XML field');
      seenFields.add(tag.name);
    }
  });
  const content = (value: string) => {
    if (
      !fields ||
      stack.length !== entityDepth + 1 ||
      !['Name', 'Hardware', 'Interface', 'VLANID'].includes(stack[stack.length - 1])
    )
      return;
    const key = stack[stack.length - 1];
    fields[key] = (fields[key] ?? '') + value;
    if (fields[key].length > 1000) throw new Error('XML field limit');
  };
  parser.on('text', content);
  parser.on('cdata', content);
  parser.on('closetag', () => {
    if (fields && stack.length === entityDepth) {
      const ids = vlanList((fields.VLANID ?? '').trim());
      const name = (fields.Name ?? '').trim(),
        hardware = (fields.Hardware ?? '').trim(),
        parent = (fields.Interface ?? '').trim();
      if (!ids || ids.length !== 1) result.errors.push({ line, message: 'Sophos-VLAN-ID ungültig.' });
      else {
        const vlanId = ids[0];
        if (name.length > 100) result.errors.push({ line, message: 'Sophos-VLAN-Name ist länger als 100 Zeichen.' });
        else if (names.has(vlanId) && name && names.get(vlanId) !== name)
          result.errors.push({
            line,
            message: `VLAN ${vlanId}: unterschiedliche Namen im Export; Zuordnung manuell klären.`,
          });
        else if (!names.has(vlanId)) {
          result.vlans.push({ vlanId, name: name || undefined, line });
          names.set(vlanId, name);
        }
        const portName = parent || hardware;
        if ((parent && hardware && parent !== hardware) || !physicalPort(portName))
          result.warnings.push({
            line,
            message: `VLAN ${vlanId}: übergeordnetes physisches Interface nicht eindeutig erkannt; nur VLAN-Stammdaten werden berücksichtigt.`,
          });
        else {
          const port = ports.get(portName) ?? { name: portName, line, tagged: [] };
          port.tagged = [...new Set([...port.tagged!, vlanId])];
          ports.set(portName, port);
        }
      }
      fields = undefined;
      if (names.size > MAX_CONFIG_OBJECTS || ports.size > MAX_CONFIG_OBJECTS) throw new Error('XML object limit');
    }
    stack.pop();
  });
  parser.on('error', () => {
    throw new Error('Invalid XML');
  });
  try {
    parser.write(text.replace(/^\uFEFF/, '')).close();
  } catch {
    // A malformed document is never partly importable. Parser errors can include input secrets.
    return {
      ports: [],
      vlans: [],
      warnings: [],
      errors: [
        {
          line: 0,
          message:
            'Sophos-XML ist ungültig, enthält nicht erlaubte XML-Anweisungen oder überschreitet die Größenbegrenzung.',
        },
      ],
    };
  }
  result.ports = [...ports.values()];
  result.warnings.push({
    line: 0,
    message:
      'SFOS: Nur VLAN-Stammdaten und getaggte Mitgliedschaften an physischen Eltern-Ports. IP-Adressen, Zonen, Regeln und Zugangsdaten werden nicht übernommen.',
  });
  return result;
}
