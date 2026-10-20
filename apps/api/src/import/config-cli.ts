import {
  type ConfigFormat,
  type ConfigPort,
  type ConfigVlan,
  type ParsedConfig,
  MAX_CONFIG_OBJECTS,
  portList,
  vlanList,
} from './config-types';

type InterfaceState = ConfigPort & {
  members?: number[]; egressUntagged?: number[];
  switchMode?: string;
  access?: number;
  native?: number;
  allowed?: number[];
  blockedTags?: boolean;
  voice?: number[];
  hybridEgress?: string;
  blockedVlans?: boolean;
};
const unquote = (text: string) => (text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text);

export function parseCliConfig(text: string, format: Exclude<ConfigFormat, 'SOPHOS_SFOS'>): ParsedConfig {
  const result: ParsedConfig = { ports: [], vlans: [], warnings: [], errors: [] };
  const ports = new Map<string, InterfaceState>(),
    vlans = new Map<number, ConfigVlan>();
  let activePorts: InterfaceState[] = [],
    activeVlans: ConfigVlan[] = [],
    banner: string | undefined;
  const warn = (line: number, message: string) => {
    if (result.warnings.length < 512) result.warnings.push({ line, message });
  };
  const error = (line: number, message: string) => {
    if (result.errors.length < 512) result.errors.push({ line, message });
  };
  const ensurePort = (name: string, line: number) => {
    const key = name.toLowerCase().replace(/\s+/g, '');
    const existing = ports.get(key);
    if (existing) return existing;
    if (ports.size >= MAX_CONFIG_OBJECTS) throw new Error('Zu viele Ports.');
    const port: InterfaceState = { name: name.trim(), line };
    ports.set(key, port);
    return port;
  };
  const ensureVlan = (vlanId: number, line: number) => {
    const existing = vlans.get(vlanId);
    if (existing) return existing;
    if (vlans.size >= MAX_CONFIG_OBJECTS) throw new Error('Zu viele VLANs.');
    const vlan: ConfigVlan = { vlanId, line };
    vlans.set(vlanId, vlan);
    return vlan;
  };
  const member = (names: string[] | undefined, vlan: ConfigVlan, tagged: boolean, line: number) => {
    if (!names) {
      warn(
        line,
        'Portliste oder logische Bündelung nicht unterstützt; Mitgliedschaften dieser Zeile bleiben unverändert.',
      );
      return;
    }
    for (const name of names) {
      const port = ensurePort(name, line);
      if (tagged) port.tagged = [...new Set([...(port.tagged ?? []), vlan.vlanId])];
      else if (port.untagged != null && port.untagged !== vlan.vlanId)
        error(line, `Port ${name}: mehrere ungetaggte VLANs sind nicht eindeutig abbildbar.`);
      else port.untagged = vlan.vlanId;
    }
  };
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n');
  if (lines.length > 50000) {
    error(0, 'Zu viele Konfigurationszeilen.');
    return result;
  }
  try {
    for (let index = 0; index < lines.length; index++) {
      const raw = lines[index],
        line = index + 1,
        command = raw.trim();
      if (banner) {
        if (command.includes(banner)) banner = undefined;
        continue;
      }
      const bannerStart = /^banner\s+\S+\s+(.+)$/i.exec(command);
      if (bannerStart) {
        const value = bannerStart[1],
          delimiter = value.startsWith('^C') ? '^C' : value[0];
        if (!value.slice(delimiter.length).includes(delimiter)) banner = delimiter;
        activePorts = [];
        activeVlans = [];
        continue;
      }
      if (!command || command.startsWith('#')) continue;
      if (command.length > 4096) {
        error(line, 'Konfigurationszeile ist zu lang.');
        continue;
      }
      if (/^(?:!|exit|end)$/i.test(command)) {
        activePorts = [];
        activeVlans = [];
        continue;
      }
      let match: RegExpExecArray | null;
      if (format === 'UBIQUITI_SWITCH' && (match = /^vlan name (\d+)\s+(.+)$/i.exec(command))) {
        const ids = vlanList(match[1]), name = unquote(match[2]);
        if (!ids || name.length > 100) error(line, 'VLAN-ID oder Name ungültig.');
        else ensureVlan(ids[0], line).name = name;
        activePorts = []; activeVlans = []; continue;
      }
      if ((match = /^interface\s+(?:range\s+)?(.+)$/i.exec(command))) {
        activeVlans = [];
        activePorts = [];
        const name = match[1].trim();
        if (/^(?:vlan|lag|port-channel|loopback|tunnel)\b/i.test(name)) {
          warn(line, 'Logisches Interface wird nicht als physischer Port importiert.');
          continue;
        }
        // LCOS SX and Sophos separate the interface type from the numeric list.
        const split = /^(GigabitEthernet|10GigabitEthernet|TenGigabitEthernet|FastEthernet|Ethernet)\s+(.+)$/i.exec(
          name,
        );
        const names = split ? portList(split[2], split[1]) : portList(name);
        if (!names) {
          warn(line, 'Interface-Liste nicht eindeutig unterstützt; diesen Abschnitt manuell prüfen.');
          continue;
        }
        activePorts = names.map((port) => ensurePort(port, line));
        continue;
      }
      if ((match = /^vlan\s+([\d, -]+)$/i.exec(command))) {
        activePorts = [];
        activeVlans = [];
        const ids = vlanList(match[1]);
        if (!ids) {
          error(line, 'VLAN-Liste ungültig oder zu groß.');
          continue;
        }
        activeVlans = ids.map((id) => ensureVlan(id, line));
        continue;
      }
      if (activeVlans.length) {
        if ((match = /^(?:ports\s+)?name\s+(.+)$/i.exec(command))) {
          const name = unquote(match[1].trim());
          if (!name || name.length > 100) error(line, 'VLAN-Name muss 1 bis 100 Zeichen enthalten.');
          else
            activeVlans.forEach((vlan) => {
              vlan.name = name;
            });
        } else if (format === 'ARUBA_AOS_S' && (match = /^(tagged|untagged)\s+(.+)$/i.exec(command))) {
          for (const vlan of activeVlans) member(portList(match[2]), vlan, match[1].toLowerCase() === 'tagged', line);
        } else if (format === 'SOPHOS_SWITCH' && /^ports\s+(?:add\s+)?gigabitethernet\s+/i.test(command)) {
          const value = command.replace(/^ports\s+(?:add\s+)?gigabitethernet\s+/i, '');
          const pieces = value.split(/\s+untagged\s+/i);
          const members = portList(pieces[0], 'GigabitEthernet');
          const native = pieces[1]
            ? /^all$/i.test(pieces[1])
              ? members
              : portList(pieces[1].replace(/^gigabitethernet\s+/i, ''), 'GigabitEthernet')
            : [];
          if (!members || !native) {
            warn(line, 'Sophos-Portmitgliedschaft nicht vollständig unterstützt; Zeile manuell prüfen.');
            continue;
          }
          for (const vlan of activeVlans) {
            member(
              members.filter((name) => !native.includes(name)),
              vlan,
              true,
              line,
            );
            // Untagged egress membership is not the same setting as the ingress PVID.
            for (const name of native) {
              const port = ensurePort(name, line);
              if (port.native != null && port.native !== vlan.vlanId)
                error(line, `Port ${name}: mehrere ungetaggte VLANs.`);
              port.native = vlan.vlanId;
            }
          }
        } else if (/^(?:no\s+)?(?:tagged|untagged|ports)\b/i.test(command))
          warn(line, 'VLAN-Mitgliedschaft dieser Zeile wird nicht verändert; Syntax manuell prüfen.');
        else if (!/^\s/.test(raw)) {
          activeVlans = [];
        }
        continue;
      }
      if (!activePorts.length) continue;
      if (format === 'UBIQUITI_SWITCH' && (match = /^(vlan pvid|vlan participation include|vlan tagging|no vlan tagging)\s+(.+)$/i.exec(command))) {
        const ids = vlanList(match[2]);
        if (!ids) { error(line, 'Ubiquiti-VLAN-Liste ungültig.'); continue; }
        for (const port of activePorts) {
          const verb = match[1].toLowerCase();
          if (verb === 'vlan pvid' && ids.length === 1) port.native = ids[0];
          else if (verb === 'vlan participation include') port.members = [...new Set([...(port.members ?? []), ...ids])];
          else if (verb === 'vlan tagging') port.tagged = [...new Set([...(port.tagged ?? []), ...ids])];
          else if (verb === 'no vlan tagging') port.egressUntagged = [...new Set([...(port.egressUntagged ?? []), ...ids])];
          else error(line, 'PVID muss genau eine VLAN-ID enthalten.');
        }
        continue;
      }
      if ((match = /^(?:description|name)\s+(.+)$/i.exec(command))) {
        const description = unquote(match[1].trim());
        if (description.length > 1000) error(line, 'Portbeschreibung ist länger als 1000 Zeichen.');
        else
          activePorts.forEach((port) => {
            port.description = description;
          });
      } else if (/^no description$/i.test(command))
        activePorts.forEach((port) => {
          port.description = null;
        });
      else if (/^no switchport$/i.test(command)) {
        activePorts.forEach((port) => {
          port.blockedVlans = true;
        });
        warn(line, 'Geroutetes Interface: VLAN-Einstellungen werden nicht übertragen.');
      } else if ((match = /^switchport mode\s+(\S+)$/i.exec(command)))
        activePorts.forEach((port) => {
          port.switchMode = match![1].toLowerCase();
        });
      else if ((match = /^(?:switchport access vlan|vlan access)\s+(\d+)$/i.exec(command))) {
        const ids = vlanList(match[1]);
        if (!ids) error(line, 'Access-VLAN ungültig.');
        else
          activePorts.forEach((port) => {
            port.access = ids[0];
            if (format === 'ARUBA_AOS_CX') port.switchMode = 'access';
          });
      } else if (
        (match = /^(?:switchport (trunk|hybrid) native vlan|vlan (trunk) native)\s+(\d+)(.*)$/i.exec(command))
      ) {
        const ids = vlanList(match[3]);
        if (!ids || match[4].trim()) {
          warn(
            line,
            'Getaggtes natives VLAN ist nicht als ungetaggtes VLAN abbildbar; VLAN-Einstellungen dieses Ports bleiben unverändert.',
          );
          activePorts.forEach((port) => {
            port.blockedVlans = true;
          });
        } else
          activePorts.forEach((port) => {
            port.native = ids[0];
            if (format === 'ARUBA_AOS_CX') port.switchMode = 'trunk';
          });
      } else if ((match = /^switchport pvid\s+(\d+)$/i.exec(command)) && format === 'SOPHOS_SWITCH') {
        const ids = vlanList(match[1]);
        if (!ids) error(line, 'PVID ungültig.');
        else
          activePorts.forEach((port) => {
            port.untagged = ids[0];
          });
      } else if ((match = /^switchport hybrid egress-tag\s+(.+)$/i.exec(command)))
        activePorts.forEach((port) => {
          port.hybridEgress = match![1].trim().toLowerCase();
        });
      else if ((match = /^(?:switchport (?:trunk|hybrid) allowed vlan|vlan trunk allowed)\s+(.+)$/i.exec(command))) {
        const operation = /^(add|remove)\s+(.+)$/i.exec(match[1]);
        const list = /^none$/i.test(match[1]) ? [] : vlanList(operation?.[2] ?? match[1]);
        for (const port of activePorts) {
          if (format === 'ARUBA_AOS_CX') port.switchMode = 'trunk';
          if (!list || (operation && port.allowed === undefined)) {
            port.blockedTags = true;
            warn(
              line,
              'Implizite oder relative VLAN-Liste ohne vollständige Basis: getaggte VLANs dieses Ports bleiben unverändert.',
            );
          } else if (!operation) {
            port.allowed = list;
            port.blockedTags = false;
          } else if (operation[1].toLowerCase() === 'add') port.allowed = [...new Set([...port.allowed!, ...list])];
          else port.allowed = port.allowed!.filter((id) => !list.includes(id));
        }
      } else if ((match = /^switchport voice vlan\s+(\d+)$/i.exec(command))) {
        const ids = vlanList(match[1]);
        if (!ids) error(line, 'Voice-VLAN ungültig.');
        else
          activePorts.forEach((port) => {
            port.voice = ids;
          });
      } else if (/^no switchport voice vlan$/i.test(command))
        activePorts.forEach((port) => {
          port.voice = [];
        });
      else if (
        /^switchport (?:nonegotiate|trunk encapsulation dot1q|port-security(?:\s|$)|protected$|hybrid acceptable-frame-type all$|hybrid ingress-filtering$|hybrid port-type c-port$)/i.test(
          command,
        )
      ) {
        /* No change to documented VLAN membership. */
      } else if (/^(?:switchport|vlan|no switchport|untagged|tagged)\b/i.test(command)) {
        warn(line, 'Weitere VLAN-Einstellung nicht unterstützt; VLAN-Zuordnung dieses Abschnitts manuell prüfen.');
        activePorts.forEach((port) => {
          port.blockedVlans = true;
        });
      } else if (
        !/^\s/.test(raw) &&
        !/^(?:shutdown|no shutdown|speed|duplex|spanning-tree|lldp|cdp|channel-group)\b/i.test(command)
      )
        activePorts = [];
    }
    if (banner) error(lines.length, 'Banner-Abschnitt ist nicht abgeschlossen.');
    for (const port of ports.values()) {
      const { name, line, description } = port;
      const output: ConfigPort = { name, line, ...(description !== undefined ? { description } : {}) };
      if (!port.blockedVlans) {
        if (format === 'UBIQUITI_SWITCH') {
          if (port.native !== undefined && port.members?.includes(port.native) && port.egressUntagged?.includes(port.native)) output.untagged = port.native;
          else if (port.native !== undefined) warn(line, 'Ubiquiti-PVID: Egress-Tagging nicht ausdrücklich belegt; ungetaggte Zuordnung bleibt erhalten.');
          if (port.tagged && port.tagged.every(id => port.members?.includes(id))) output.tagged = port.tagged;
          else if (port.tagged) warn(line, 'Ubiquiti: Getaggte VLANs ohne ausdrückliche Mitgliedschaft bleiben unverändert.');
        } else if (format === 'ARUBA_AOS_S' || format === 'SOPHOS_SWITCH') {
          if (port.untagged !== undefined) output.untagged = port.untagged;
          if (port.tagged !== undefined) output.tagged = port.tagged;
          if (
            format === 'SOPHOS_SWITCH' &&
            (port.native !== undefined || port.untagged !== undefined) &&
            port.native !== port.untagged
          ) {
            warn(
              line,
              'Sophos-PVID und ungetaggte Mitgliedschaft fehlen oder unterscheiden sich; ungetaggte Zuordnung bleibt unverändert.',
            );
            delete output.untagged;
          }
        } else {
          const hybrid =
            format === 'LANCOM_SX' && port.switchMode === 'hybrid' && port.hybridEgress === 'all except-native';
          if (port.switchMode === 'access') {
            output.mode = 'ACCESS';
            output.untagged = port.access;
            output.tagged = port.voice;
          } else if (port.switchMode === 'trunk' || hybrid) {
            output.mode = 'TRUNK';
            output.untagged = port.native;
            if (!port.blockedTags) output.tagged = port.allowed;
          } else if (
            port.access !== undefined ||
            port.native !== undefined ||
            port.allowed !== undefined ||
            port.voice !== undefined
          )
            warn(line, 'Portmodus ist nicht eindeutig abbildbar; VLAN-Zuordnungen bleiben unverändert.');
        }
      }
      result.ports.push(output);
    }
    result.vlans = [...vlans.values()];
  } catch {
    error(0, 'Konfiguration überschreitet die unterstützte Anzahl an Ports oder VLANs.');
  }
  return result;
}
