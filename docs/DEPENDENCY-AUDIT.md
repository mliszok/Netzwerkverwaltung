# Dependency-Audit & akzeptierte Ausnahmen

Stand: 2026-06-29

Grundlage: `npm audit --omit=dev` (nur produktive Abhaengigkeiten – Dev-Tools
wie Jest/ts-node sind nicht Teil des ausgelieferten Containers).

## Vorgehen

```bash
# produktive Schwachstellen anzeigen
npm audit --omit=dev

# nicht-brechende Fixes anwenden (keine Major-Upgrades)
npm audit fix
```

Empfehlung: Diese Pruefung in der CI laufen lassen (z.B. `npm audit --omit=dev
--audit-level=high`) und neue High-Findings als Build-Warnung sichtbar machen.

## Bereits behoben (nicht-brechend)

- **form-data** `4.0.5 → 4.0.6` (High) – per `npm audit fix`. Schliesst eine
  der zuvor 4 High-Findings.

## Akzeptierte Ausnahmen (erfordern Major-Upgrade)

Alle verbleibenden Findings lassen sich nur ueber **Breaking-Upgrades** beheben
(`@nestjs/platform-express` 10 → 11 bzw. `@nestjs/schedule` 4 → 6). Das ist ein
bewusst separater, zu testender Schritt (eigener Branch `chore/dep-audit`), kein
Blind-`--force` auf `main`.

| Paket | Über | Schwere | Art | Behebung |
|-------|------|---------|-----|----------|
| multer | @nestjs/platform-express@10 | High | DoS (Upload) | platform-express@11 |
| qs / body-parser / express | @nestjs/platform-express@10 | Moderate | DoS (`qs.stringify`) | platform-express@11 |
| uuid (<11.1.1) | exceljs, @nestjs/schedule@4 | Moderate | Buffer-Bounds | @nestjs/schedule@6 / exceljs |
| lodash | exceljs u.a. | Moderate | Prototype Pollution (`_.unset/_.omit`) | transitive |

### Warum vorerst vertretbar (Mitigations)

Die offenen Findings sind ueberwiegend **Denial-of-Service-Vektoren**, keine
RCE/Datenabfluss. Im konkreten Betrieb stark abgeschwaecht:

- Die **API ist nicht direkt exponiert** – nur ueber den nginx-Reverse-Proxy
  (`nv-web`) erreichbar; der API-Port ist nach aussen nicht gemappt.
- **Globales Rate-Limit** (`ThrottlerGuard`, 120/min/Route; Login 10/min) bremst
  Massen-Requests.
- **Alle Routen sind JWT-geschuetzt** (ausser `/auth/login`, ebenfalls
  rate-limitiert) – DoS setzt also ein gueltiges Konto voraus.
- **multer** wird nur fuer **einen** Upload genutzt (Rack-Foto, `@Roles(ADMIN,
  TECHNICIAN)`), hart auf **5 MB / 1 Datei** begrenzt (`client_max_body_size 6m`
  in nginx + `limits.fileSize` im FileInterceptor).
- `qs`/`lodash`/`uuid`-Pfade sind interne, nicht von beliebigem Nutzer-Input in
  den verwundbaren Code-Pfad steuerbare Verwendungen.

## Geplante Behebung (Backlog)

Nest **10 → 11** auf eigenem Branch durchziehen (zieht `platform-express@11`,
`@nestjs/schedule@6`), App + e2e-Tests gegen die Testdatenbank gruen halten,
dann nach `main` mergen. Damit fallen die multer/qs/uuid-Findings weg.
