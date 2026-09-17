import * as snmp from 'net-snmp';

// Abfrage der LLDP-Nachbarschaftstabelle eines Geraets per SNMP (read-only).
//
// Genutzte OIDs (LLDP-MIB, 1.0.8802.1.1.2):
//   lldpRemTable      1.0.8802.1.1.2.1.4.1.1   (Nachbarn)
//     .5  lldpRemChassisId
//     .7  lldpRemPortId
//     .8  lldpRemPortDesc
//     .9  lldpRemSysName
//   lldpLocPortTable  1.0.8802.1.1.2.1.3.7.1   (lokale Ports)
//     .3  lldpLocPortId
//     .4  lldpLocPortDesc
//   lldpRemManAddrTable 1.0.8802.1.1.2.1.4.2.1 (Remote-Management-Adressen)
//
// Der lldpRemTable-Index ist timeMark.localPortNum.remIndex – die mittlere Zahl
// verbindet den Nachbarn mit dem lokalen Port (ueber lldpLocPortTable).

const OID = {
  remChassisId: '1.0.8802.1.1.2.1.4.1.1.5',
  remPortId: '1.0.8802.1.1.2.1.4.1.1.7',
  remPortDesc: '1.0.8802.1.1.2.1.4.1.1.8',
  remSysName: '1.0.8802.1.1.2.1.4.1.1.9',
  locPortId: '1.0.8802.1.1.2.1.3.7.1.3',
  locPortDesc: '1.0.8802.1.1.2.1.3.7.1.4',
  remManAddr: '1.0.8802.1.1.2.1.4.2.1',
};

export interface SnmpV3Cred {
  securityName: string;
  authProto?: string; // MD5 | SHA | SHA256 | SHA224 | SHA384 | SHA512
  authKey?: string;
  privProto?: string; // DES | AES | AES256 (=aes256r) | AES256B | AES256R
  privKey?: string;
}

// Protokollnamen aus der App auf net-snmp-Enums abbilden.
function authProtocol(name?: string): snmp.AuthProtocols {
  switch ((name ?? 'SHA').toUpperCase()) {
    case 'MD5':
      return snmp.AuthProtocols.md5;
    case 'SHA224':
      return snmp.AuthProtocols.sha224;
    case 'SHA256':
      return snmp.AuthProtocols.sha256;
    case 'SHA384':
      return snmp.AuthProtocols.sha384;
    case 'SHA512':
      return snmp.AuthProtocols.sha512;
    default:
      return snmp.AuthProtocols.sha; // SHA(1)
  }
}
function privProtocol(name?: string): snmp.PrivProtocols {
  switch ((name ?? 'AES').toUpperCase()) {
    case 'DES':
      return snmp.PrivProtocols.des;
    // AES-256 gibt es in zwei Varianten (Reeder/Blumenthal) – Default Reeder.
    case 'AES256':
    case 'AES256R':
      return snmp.PrivProtocols.aes256r;
    case 'AES256B':
      return snmp.PrivProtocols.aes256b;
    default:
      return snmp.PrivProtocols.aes; // AES(128)
  }
}

export interface SnmpTarget {
  host: string;
  port: number;
  version: 'v2c' | 'v3';
  community?: string; // v2c
  v3?: SnmpV3Cred; // v3
}

export interface LldpNeighbor {
  localPortNum: number;
  localPortName?: string;
  remoteChassisId?: string;
  remotePortId?: string;
  remotePortDesc?: string;
  remoteSysName?: string;
  remoteMgmtIp?: string;
}

type Varbind = snmp.Varbind;

/** Buffer in lesbaren Text oder – falls binaer (z.B. MAC) – in Hex-Form. */
function bufToStr(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (Buffer.isBuffer(value)) {
    const printable = value.every((b) => b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b < 0x7f));
    if (printable && value.length > 0) return value.toString('utf8').trim();
    return [...value].map((b) => b.toString(16).padStart(2, '0')).join(':');
  }
  return String(value).trim();
}

/** Letztes OID-Segment als Zahl (Spaltenindex). */
function lastIndex(oid: string): string {
  return oid.substring(oid.lastIndexOf('.') + 1);
}

/** Lokale Portnummer aus dem lldpRemTable-Index (timeMark.portNum.remIndex). */
function remLocalPortNum(oid: string, base: string): number {
  const rest = oid.substring(base.length + 1).split('.'); // timeMark, portNum, remIndex
  return rest.length >= 2 ? Number(rest[1]) : NaN;
}

function createSession(t: SnmpTarget): snmp.Session {
  if (t.version === 'v3') {
    const c = t.v3!;
    const hasAuth = !!c.authProto && !!c.authKey;
    const hasPriv = !!c.privProto && !!c.privKey;
    const level = hasPriv
      ? snmp.SecurityLevel.authPriv
      : hasAuth
        ? snmp.SecurityLevel.authNoPriv
        : snmp.SecurityLevel.noAuthNoPriv;
    const user: snmp.User = {
      name: c.securityName,
      level,
      authProtocol: authProtocol(c.authProto),
      authKey: c.authKey,
      privProtocol: privProtocol(c.privProto),
      privKey: c.privKey,
    };
    const options: snmp.SessionOptionsV3 = { port: t.port, version: snmp.Version3, timeout: 6000, retries: 1 };
    return snmp.createV3Session(t.host, user, options);
  }
  const options: snmp.SessionOptions = { port: t.port, version: snmp.Version2c, timeout: 6000, retries: 1 };
  return snmp.createSession(t.host, t.community ?? 'public', options);
}

/** SNMP-Subtree-Walk; sammelt alle Varbinds unterhalb von baseOid. */
function walk(session: snmp.Session, baseOid: string): Promise<Varbind[]> {
  return new Promise((resolve, reject) => {
    const out: Varbind[] = [];
    session.subtree(
      baseOid,
      20,
      (vbs: Varbind[]) => {
        for (const vb of vbs) {
          if (!snmp.isVarbindError(vb)) out.push(vb);
        }
      },
      (err: Error | null) => (err ? reject(err) : resolve(out)),
    );
  });
}

/**
 * Liest die LLDP-Nachbarn eines Geraets aus. Wirft bei Verbindungs-/Auth-Fehlern.
 */
export async function fetchLldpNeighbors(target: SnmpTarget): Promise<LldpNeighbor[]> {
  const session = createSession(target);
  try {
    const [chassis, portIds, portDescs, sysNames, locPortIds, locPortDescs, manAddrs] = await Promise.all([
      walk(session, OID.remChassisId),
      walk(session, OID.remPortId),
      walk(session, OID.remPortDesc).catch(() => [] as Varbind[]),
      walk(session, OID.remSysName).catch(() => [] as Varbind[]),
      walk(session, OID.locPortId).catch(() => [] as Varbind[]),
      walk(session, OID.locPortDesc).catch(() => [] as Varbind[]),
      walk(session, OID.remManAddr).catch(() => [] as Varbind[]),
    ]);

    // Lokale Portnummer -> Portname (bevorzugt PortId, sonst PortDesc).
    const localPortName = new Map<string, string>();
    for (const vb of locPortDescs) localPortName.set(lastIndex(vb.oid), bufToStr(vb.value) ?? '');
    for (const vb of locPortIds) {
      const name = bufToStr(vb.value);
      if (name) localPortName.set(lastIndex(vb.oid), name);
    }

    // Remote-Management-IP grob je lokalem Port (best effort: erste IPv4 je Port).
    const mgmtByPort = new Map<number, string>();
    for (const vb of manAddrs) {
      const idx = vb.oid.substring(OID.remManAddr.length + 1).split('.');
      // Index: timeMark.portNum.remIndex.addrSubtype.addrLen.addr[...]
      const portNum = Number(idx[1]);
      const subtype = Number(idx[3]);
      if (subtype === 1 && idx.length >= 9) {
        const ip = idx.slice(5, 9).join('.');
        if (!mgmtByPort.has(portNum)) mgmtByPort.set(portNum, ip);
      }
    }

    // Nachbarn ueber den gemeinsamen Index (gleicher rest nach base) zusammenfuehren.
    const byRowKey = new Map<string, LldpNeighbor>();
    const ensure = (oid: string, base: string): LldpNeighbor => {
      const key = oid.substring(base.length + 1); // timeMark.portNum.remIndex
      let n = byRowKey.get(key);
      if (!n) {
        const portNum = remLocalPortNum(oid, base);
        n = {
          localPortNum: portNum,
          localPortName: localPortName.get(String(portNum)),
          remoteMgmtIp: mgmtByPort.get(portNum),
        };
        byRowKey.set(key, n);
      }
      return n;
    };
    for (const vb of chassis) ensure(vb.oid, OID.remChassisId).remoteChassisId = bufToStr(vb.value);
    for (const vb of portIds) ensure(vb.oid, OID.remPortId).remotePortId = bufToStr(vb.value);
    for (const vb of portDescs) ensure(vb.oid, OID.remPortDesc).remotePortDesc = bufToStr(vb.value);
    for (const vb of sysNames) ensure(vb.oid, OID.remSysName).remoteSysName = bufToStr(vb.value);

    return [...byRowKey.values()].filter((n) => n.remoteChassisId || n.remoteSysName);
  } finally {
    try {
      session.close();
    } catch {
      /* ignore */
    }
  }
}

// IF-MIB-OIDs fuer den Betriebsstatus der Ports (Link aktiv/inaktiv).
const IF_OID = {
  ifDescr: '1.3.6.1.2.1.2.2.1.2', // Portname (klassisch, z.B. "GigabitEthernet1/0/1")
  ifOperStatus: '1.3.6.1.2.1.2.2.1.8', // 1=up, 2=down, ...
  ifName: '1.3.6.1.2.1.31.1.1.1.1', // ifXTable-Kurzname (z.B. "Gi1/0/1"), bevorzugt
};

export interface IfStatus {
  ifIndex: number;
  name: string;
  up: boolean;
}

/**
 * Liest den Betriebsstatus (ifOperStatus) je Port eines Geraets aus und ordnet
 * ihn dem Portnamen zu (ifName bevorzugt, sonst ifDescr). Wirft bei Verbindungs-/
 * Auth-Fehlern.
 */
export async function fetchIfStatus(target: SnmpTarget): Promise<IfStatus[]> {
  const session = createSession(target);
  try {
    const [descrs, names, opers] = await Promise.all([
      walk(session, IF_OID.ifDescr).catch(() => [] as Varbind[]),
      walk(session, IF_OID.ifName).catch(() => [] as Varbind[]),
      walk(session, IF_OID.ifOperStatus),
    ]);
    // ifIndex -> Name; ifName ueberschreibt ifDescr (kuerzere, an Switch-Namen angelehnte Form).
    const nameByIdx = new Map<string, string>();
    for (const vb of descrs) {
      const n = bufToStr(vb.value);
      if (n) nameByIdx.set(lastIndex(vb.oid), n);
    }
    for (const vb of names) {
      const n = bufToStr(vb.value);
      if (n) nameByIdx.set(lastIndex(vb.oid), n);
    }

    const out: IfStatus[] = [];
    for (const vb of opers) {
      const idx = lastIndex(vb.oid);
      const name = nameByIdx.get(idx);
      if (!name) continue;
      out.push({ ifIndex: Number(idx), name, up: Number(vb.value) === 1 });
    }
    return out;
  } finally {
    try {
      session.close();
    } catch {
      /* ignore */
    }
  }
}
