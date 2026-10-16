import { parseCliConfig } from './config-cli';
import { parseSophosXml } from './config-sophos';
import { CONFIG_FORMATS, MAX_CONFIG_BYTES, type ConfigFormat, type ParsedConfig } from './config-types';

export function parseConfig(text: string, format: ConfigFormat): ParsedConfig {
  // Reject binary control characters explicitly; ETX (Cisco banner delimiter), tabs and newlines are allowed.
  if (
    !CONFIG_FORMATS.includes(format) ||
    !text.trim() ||
    Buffer.byteLength(text) > MAX_CONFIG_BYTES ||
    // eslint-disable-next-line no-control-regex
    /[\x00-\x02\x04-\x08\x0b\x0c\x0e-\x1f\ufffd]/.test(text)
  ) {
    return {
      ports: [],
      vlans: [],
      warnings: [],
      errors: [
        {
          line: 0,
          message:
            'Eine lesbare UTF-8-Textdatei bis 1 MB verwenden. Binäre, komprimierte oder verschlüsselte Backups werden nicht unterstützt.',
        },
      ],
    };
  }
  const result = format === 'SOPHOS_SFOS' ? parseSophosXml(text) : parseCliConfig(text, format);
  if (!result.ports.length && !result.vlans.length && !result.errors.length)
    result.errors.push({
      line: 0,
      message: 'Keine unterstützten Ports oder VLANs gefunden. Format und Export prüfen.',
    });
  return result;
}
