import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const script = new URL('./check-node-version.mjs', import.meta.url).href;
// Die echte Prüfung in getrennten Prozessen ausführen; der Testprozess und
// die tatsächlich installierte Laufzeit werden dabei nicht verändert.
for (const version of ['24.16.0', '24.22.0', '24.22.1-rc.1', '24.22.NaN', '22.23.4', '25.0.0', '26.12.0']) {
  test(`weist ungepatchte oder ungeprüfte Laufzeit ${version} zurück`, () => {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `Object.defineProperty(process.versions, 'node', { value: ${JSON.stringify(version)} }); await import(${JSON.stringify(script)});`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 1);
    assert.match(result.stderr, /24\.22\.1 installieren/);
  });
}
for (const version of ['24.22.1', '24.22.2', '24.23.0']) {
  test(`akzeptiert gepatchte 24er-LTS-Laufzeit ${version}`, () => {
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `Object.defineProperty(process.versions, 'node', { value: ${JSON.stringify(version)} }); await import(${JSON.stringify(script)});`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Sicherheitsuntergrenze 24\.22\.1 erfüllt/);
  });
}
