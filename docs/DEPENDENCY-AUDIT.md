# Dependency-Audit & akzeptierte Ausnahmen

Stand: 2026-06-30 (nach Nest-11-Upgrade)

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

## Bereits behoben

- **form-data** `4.0.5 → 4.0.6` (High) – per `npm audit fix`.
- **Nest 10 → 11** (Branch `chore/nest11`): hebt `@nestjs/platform-express`,
  `jwt`, `passport`, `config@4`, `schedule@6`, `cli/schematics/testing@11`,
  `@types/express@5`. Bringt Express 5 (qs-Fix) und multer 2.x. **Prod-Audit
  17 → 9** – die komplette Kette `qs / body-parser / express` ist weg.

## Akzeptierte Ausnahmen (kein non-breaking Fix verfuegbar)

Die verbleibenden 9 Findings (Stand nach Nest 11) lassen sich NICHT sauber
beheben: `npm audit fix` wuerde absurde Downgrades erzwingen (z.B. `@nestjs/core@7`,
`prisma@6`, `exceljs@3`), weil die betroffenen Pakete bereits auf der **neuesten**
Version sind und der Fix upstream (noch) fehlt.

| Paket | Über | Schwere | Art | Status |
|-------|------|---------|-----|--------|
| multer 2.1.1 | @nestjs/platform-express@11 | High | DoS (deeply nested fields / aborted-upload cleanup) | neueste Version, Fix upstream offen |
| uuid 8.3.2 | exceljs 4.4.0 | Moderate | Buffer-Bounds (v3/v5/v6 mit `buf`) | exceljs nutzt uuid v4 ohne `buf` → nicht ausnutzbar |

### Warum vertretbar (Mitigations)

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
  in nginx + `limits.fileSize` im FileInterceptor). Der „deeply nested fields"-
  Vektor greift nicht: es gibt nur **ein** Datei-Feld, keine verschachtelten
  Formularfelder.
- **uuid** (ueber exceljs, nur XLSX-Export): exceljs erzeugt v4-UUIDs (random)
  ohne `buf`-Argument – der verwundbare Pfad (v3/v5/v6 mit `buf`) wird nie betreten.

## Nachtrag 2026-09-18: Prisma-CLI ist jetzt produktive Abhaengigkeit

`prisma` wurde in `apps/api/package.json` von `devDependencies` nach
`dependencies` verschoben (BE-3): Der Container braucht die CLI zur Laufzeit
fuer `prisma migrate deploy` im Entrypoint, und die Runtime-Stage des
Dockerfiles installiert seitdem schlicht `npm ci --omit=dev` statt einer
Prune-/Nachinstallations-Sonderbehandlung. **Am ausgelieferten Image aendert
das nichts** – die CLI war vorher per `npm install --no-save` ebenfalls
enthalten –, aber `npm audit --omit=dev` sieht die Kette jetzt (vorher als
Dev-Paket ausgeblendet). Neue Eintraege (Stand 2026-09-18, prisma 7.9.1):

| Paket | Ueber | Schwere | Art | Status |
|-------|------|---------|-----|--------|
| mysql2 3.15.x | prisma (CLI) | High | Auth-Plugin-Downgrade / zlib-Dekompressionsbombe im MySQL-Protokoll | **nicht erreichbar**: wir nutzen PostgreSQL (`@prisma/adapter-pg`); mysql2 wird nie geladen, keine MySQL-Verbindung |
| deepmerge-ts < 8 | @prisma/config -> prisma | High | Stack-Erschoepfung bei rekursiven Objekten | nur beim Laden der eigenen, vertrauenswuerdigen `prisma.config.ts` (keine Fremdeingabe) |
| prisma / @prisma/config | – | High (abgeleitet) | Sammel-Eintraege der beiden obigen | `npm audit fix --force` wuerde auf prisma@6 downgraden – nicht sinnvoll; auf Prisma-Release mit deepmerge-ts@8 / mysql2-Fix warten |

Damit meldet `npm audit --omit=dev --audit-level=high` derzeit 9 High-Eintraege
(davon 4 Prisma-Kette, 4 Nest/multer-Kette wie oben, 1 `fast-uri`). `fast-uri`
(ueber ajv) hat einen nicht-brechenden Fix (`npm audit fix`); ebenso `qs` und
`react-router` (Moderate, Web-Workspace) – diese wurden hier bewusst nicht
angefasst, weil parallel am Frontend gearbeitet wird; beim naechsten
Dependency-Update zuerst `npm audit fix` (ohne `--force`) ausfuehren und die
e2e-/Build-Pruefung laufen lassen.

## Restbehebung (Backlog)

Auf neue Upstream-Releases warten: ein **multer**-Patch (in `platform-express`
nachziehen, sobald verfuegbar) bzw. eine **exceljs**-Version mit `uuid@>=11`.
Beides per `npm audit --omit=dev` periodisch (oder in CI) nachhalten.
