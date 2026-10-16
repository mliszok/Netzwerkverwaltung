import type * as snmp from 'net-snmp';
import { bufToStr, createSession, IF_OID, lastIndex, walk, type SnmpTarget } from './snmp-client';
export type { SnmpTarget, SnmpV3Cred } from './snmp-client';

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
// MIB: https://github.com/cisco/cisco-mibs/blob/main/v2/LLDP-MIB.my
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

/** Lokale Portnummer aus dem lldpRemTable-Index (timeMark.portNum.remIndex). */
function remLocalPortNum(oid: string, base: string): number {
  const rest = oid.substring(base.length + 1).split('.'); // timeMark, portNum, remIndex
  return rest.length >= 2 ? Number(rest[1]) : NaN;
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

    // Die Entry-OID enthaelt zuerst die Spalte, danach den Nachbar-Index.
    // Mehrere Nachbarn am gleichen lokalen Port duerfen keine IP teilen.
    const mgmtByRow = new Map<string, string>();
    for (const vb of manAddrs) {
      const idx = vb.oid.substring(OID.remManAddr.length + 1).split('.');
      // column.timeMark.portNum.remIndex.addrSubtype.addrLen.addr[...]
      if (idx.length === 10 && idx[4] === '1' && idx[5] === '4' && idx.every(part => /^\d+$/.test(part)) && idx.slice(6).every(part => Number(part) <= 255)) {
        const key = idx.slice(1, 4).join('.');
        const ip = idx.slice(6).join('.');
        if (ip !== '0.0.0.0' && !mgmtByRow.has(key)) mgmtByRow.set(key, ip);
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
          remoteMgmtIp: mgmtByRow.get(key),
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
