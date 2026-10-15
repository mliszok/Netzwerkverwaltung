import { spawnSync } from 'node:child_process';
import { mkdtempSync, openSync, closeSync, rmSync, writeFileSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Never restores into the source. No ports, host volumes or external network.
const args = process.argv.slice(2);
const option = name => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const source = option('--source-container'), dump = option('--dump');
if (Boolean(source) === Boolean(dump) || (dump && !existsSync(resolve(dump)))) {
  throw new Error('Aufruf: node scripts/deploy/verify-restore.mjs --source-container NAME | --dump DATEI [--report DATEI]');
}
const task = randomUUID(), container = 'nv-restore-' + task, temp = mkdtempSync(join(tmpdir(), 'nv-restore-'));
const report = { startedAt: new Date().toISOString(), source: source ? 'local-container' : 'dump', checks: {}, passed: false };
let created = false;
function docker(args, input, outputFd) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', outputFd ?? 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  // pg_restore errors can contain data from a dump. Never print their SQL.
  if (result.status !== 0) throw new Error(`Docker-Prüfschritt ${args[0]} ${args[0] === 'exec' ? args.find(a => ['psql', 'pg_restore'].includes(a)) ?? '' : ''} fehlgeschlagen (Exit ${result.status ?? 'unbekannt'}).`);
  return result.stdout?.trim() ?? '';
}
// Per-table digest includes binary files and references, independent of row
// order. The source executes SELECTs only, in read-only transactions.
function manifest(target, isSource = false) {
  const command = isSource
    ? ['exec', '-i', target, 'sh', '-c', 'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']
    : ['exec', '-i', target, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'restore_review'];
  const query = sql => JSON.parse(docker(command, `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL TimeZone = 'UTC'; ${sql}; ROLLBACK;`));
  const tables = query("SELECT coalesce(json_agg(tablename ORDER BY tablename), '[]') FROM pg_tables WHERE schemaname = 'public'");
  const rows = tables.map(name => `SELECT '${name.replaceAll("'", "''")}'::text AS name, count(*) AS rows,
    md5(coalesce(string_agg(md5(row_to_json(r)::text), '' ORDER BY md5(row_to_json(r)::text)), '')) AS digest
    FROM public."${name.replaceAll('"', '""')}" r`).join(' UNION ALL ') || "SELECT NULL::text AS name, 0::bigint AS rows, ''::text AS digest WHERE false";
  return query(`SELECT json_build_object(
    'tables', (SELECT coalesce(json_agg(t ORDER BY name), '[]') FROM (${rows}) t),
    'sequences', (SELECT coalesce(json_agg(s ORDER BY sequencename), '[]') FROM
      (SELECT sequencename, start_value, min_value, max_value, increment_by, cycle, cache_size, last_value FROM pg_sequences WHERE schemaname = 'public') s))`);
}
try {
  let expected;
  const archive = dump ? resolve(dump) : join(temp, 'database.dump');
  if (source) {
    expected = manifest(source, true);
    const fd = openSync(archive, 'wx');
    try { docker(['exec', source, 'sh', '-c', 'exec pg_dump -Fc --no-owner --no-privileges -U "$POSTGRES_USER" "$POSTGRES_DB"'], undefined, fd); }
    finally { closeSync(fd); }
  }
  report.checks.archiveBytes = statSync(archive).size;
  if (!report.checks.archiveBytes) throw new Error('Leere Sicherung.');
  report.checks.image = docker(['image', 'inspect', option('--image') ?? 'postgres:16-alpine', '--format', '{{.Id}}']);
  docker(['create', '--name', container, '--label', 'codex.restore=' + task, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-e', 'POSTGRES_DB=restore_review', option('--image') ?? 'postgres:16-alpine']);
  created = true;
  docker(['start', container]);
  for (let attempt = 0; ; attempt++) {
    const ready = spawnSync('docker', ['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'restore_review'], { stdio: 'ignore' });
    if (ready.status === 0) break;
    if (attempt >= 60) throw new Error('Testdatenbank wird nicht bereit.');
    await new Promise(r => setTimeout(r, 500));
  }
  docker(['cp', archive, container + ':/tmp/restore.dump']);
  docker(['exec', container, 'pg_restore', '--list', '/tmp/restore.dump']);
  docker(['exec', container, 'pg_restore', '--exit-on-error', '--single-transaction', '--no-owner', '--no-privileges', '-U', 'postgres', '-d', 'restore_review', '/tmp/restore.dump']);
  report.checks.restored = true;
  const actual = manifest(container);
  for (const required of ['Tenant', 'User', 'Port', '_prisma_migrations']) {
    if (!actual.tables.some(t => t.name === required)) throw new Error('Erwartete Anwendungstabelle fehlt: ' + required);
  }
  report.checks.tables = actual.tables;
  report.checks.sequences = actual.sequences;
  if (expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected) || JSON.stringify(manifest(source, true)) !== JSON.stringify(expected)) {
      throw new Error('Quell- und Zielprüfsummen unterscheiden sich oder die Quelle wurde während der Prüfung verändert. In einem ruhigen Zeitfenster wiederholen.');
    }
    report.checks.sourceMatches = true;
  }
  report.passed = true;
} catch (error) {
  report.error = error instanceof Error ? error.message : 'Restore-Prüfung fehlgeschlagen.';
  process.exitCode = 1;
} finally {
  if (created) {
    try {
      if (docker(['inspect', container, '--format', '{{ index .Config.Labels "codex.restore" }}']) !== task) throw new Error('Container-Kennung stimmt nicht.');
      docker(['rm', '-f', '-v', container]);
      report.checks.containerRemoved = true;
    } catch { report.passed = false; report.error = 'Testcontainer konnte nicht sicher entfernt werden: ' + container; process.exitCode = 1; }
  }
  rmSync(temp, { recursive: true, force: true });
  report.finishedAt = new Date().toISOString();
  if (option('--report')) writeFileSync(resolve(option('--report')), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: report.passed, tableCount: report.checks.tables?.length, sourceMatches: report.checks.sourceMatches, containerRemoved: report.checks.containerRemoved, error: report.error }));
}
