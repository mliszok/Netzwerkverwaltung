import { Injectable } from '@nestjs/common';

/**
 * Bekannte Zähler-Namen. Bewusst als String-Union, damit Tippfehler beim
 * Erhöhen auffallen und die Metrik-Antwort stabil bleibt.
 */
export type MetricName =
  | 'http_requests_total'
  | 'http_errors_total' // 5xx-Antworten
  | 'login_success'
  | 'login_failure'
  | 'snmp_scan'
  | 'snmp_scan_error'
  | 'import_run'
  | 'import_error'
  | 'backup_export'
  | 'backup_import';

const METRIC_NAMES: MetricName[] = [
  'http_requests_total',
  'http_errors_total',
  'login_success',
  'login_failure',
  'snmp_scan',
  'snmp_scan_error',
  'import_run',
  'import_error',
  'backup_export',
  'backup_import',
];

export interface MetricsSnapshot {
  since: string;
  uptimeSeconds: number;
  counters: Record<MetricName, number>;
}

/**
 * Einfache In-Memory-Betriebsmetriken (P2 „Observability"). Prozesslokal und
 * nicht persistent – bewusst leichtgewichtig für ein internes LAN-Tool ohne
 * Prometheus/OpenTelemetry. Zählt sicherheits- und betriebsrelevante Ereignisse
 * (Login-Fehler, SNMP-Scans, Import-/Backup-Läufe), damit Betreiber Auffälliges
 * schnell erkennen.
 */
@Injectable()
export class MetricsService {
  private readonly counters = new Map<MetricName, number>();
  private readonly startedAt = new Date();

  inc(name: MetricName, by = 1) {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  snapshot(): MetricsSnapshot {
    const counters = {} as Record<MetricName, number>;
    for (const name of METRIC_NAMES) counters[name] = this.counters.get(name) ?? 0;
    return {
      since: this.startedAt.toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      counters,
    };
  }
}
