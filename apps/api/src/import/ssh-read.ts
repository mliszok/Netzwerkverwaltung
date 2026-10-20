import { BadGatewayException } from '@nestjs/common';
import { Client } from 'ssh2';
import { createHash, timingSafeEqual } from 'node:crypto';

export interface SshReadOptions { host: string; port: number; username: string; fingerprint: string; password?: string; privateKey?: string; passphrase?: string; command: 'show running-config' | 'cat /tmp/running.cfg' }
export function sshFingerprintMatches(key: Buffer, expected: string) {
  const actual = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
  return actual.length === expected.length && timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}
export function readSshConfiguration(options: SshReadOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const client = new Client();
    let finished = false, mismatch = false, length = 0;
    const chunks: Buffer[] = [];
    const complete = (error?: Error) => {
      if (finished) return;
      finished = true; clearTimeout(timeout); client.end();
      if (error) reject(error); else resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const timeout = setTimeout(() => { client.destroy(); complete(new BadGatewayException('SSH-Abruf nach 45 Sekunden abgebrochen.')); }, 45000);
    client.on('error', () => complete(new BadGatewayException(mismatch ? 'SSH-Hostschlüssel stimmt nicht mit dem hinterlegten SHA256-Fingerabdruck überein.' : 'SSH-Anmeldung oder Konfigurationsabruf fehlgeschlagen. Zugang und lesende Berechtigungen prüfen.')));
    client.on('ready', () => client.exec(options.command, { pty: { term: 'dumb', cols: 120, rows: 10000 } }, (error, stream) => {
      if (error) { complete(new BadGatewayException('Der festgelegte Lesebefehl wird vom Gerät nicht unterstützt.')); return; }
      stream.on('data', (chunk: Buffer) => {
        length += chunk.length;
        if (length > 1_000_000) { client.destroy(); complete(new BadGatewayException('Konfiguration überschreitet 1 MB.')); return; }
        chunks.push(Buffer.from(chunk));
      });
      stream.on('close', (code?: number) => {
        if ((code != null && code !== 0) || !length) complete(new BadGatewayException('SSH lieferte keine vollständige lesbare Konfiguration.')); else complete();
      });
      stream.on('error', () => complete(new BadGatewayException('SSH-Ausgabekanal wurde unterbrochen.')));
      stream.stderr.resume();
    }));
    try { client.connect({ host: options.host, port: options.port, username: options.username, password: options.password, privateKey: options.privateKey, passphrase: options.passphrase, readyTimeout: 15000,
      hostVerifier: (key: Buffer) => {
        mismatch = !sshFingerprintMatches(key, options.fingerprint);
        return !mismatch;
      },
    }); } catch { complete(new BadGatewayException('SSH-Zugang konnte nicht geöffnet werden. Zugangsdaten und Schlüssel prüfen.')); }
  });
}
