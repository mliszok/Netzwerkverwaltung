# Dependency-Audit & akzeptierte Ausnahmen

Nachtrag 2026-10-19, Backlogpaket 1–8: `ssh2` 1.17.0 für den ausdrücklich
gestarteten lesenden SSH-Konfigurationsabruf aufgenommen; Hostschlüsselprüfung,
feste Befehle und Abruflimits sind verpflichtend. Der produktive JavaScript-
Paketbaum meldet mit `npm audit --omit=dev --audit-level=high` **0 Befunde**.
Der Updater verwendet für AES-GCM das Distributionspaket `py3-cryptography`;
Python-Tests laufen mit eigener virtueller Umgebung. Keine globale Python-
Installation und keine Lockerung der SSH-/TLS-Prüfung.

Releaseprüfung am 20.10.2026: Die optionalen nativen Installationsskripte von
`ssh2` und `cpu-features` sind ausdrücklich gesperrt. Der geprüfte SSH-Abruf
verwendet den JavaScript-/Node-Kryptographiepfad; zusätzliche native Compiler
oder CPU-Erkennung werden für die NAS-Images nicht benötigt.

Nachtrag 2026-10-16, v1.74.0: Für den SFOS-Konfigurationsimport wurde
`saxes` 6.0.0 mit `xmlchars` 2.2.0 aufgenommen. XML-DTDs und zusätzliche
Verarbeitungsanweisungen werden im Import ausdrücklich abgewiesen; Größen-,
Knoten- und Tiefenlimits begrenzen die Verarbeitung. Der erneute Lauf von
`npm audit --omit=dev --audit-level=high` meldet **0 Befunde** im produktiven
Paketbaum. Die zuvor dokumentierten Entwicklungsbefunde bleiben unverändert.

Aktueller Prüfstand: 2026-10-15 (v1.69.0). Die Nachträge am Ende enthalten die
aktuellen Ergebnisse; ältere Abschnitte dokumentieren frühere Paketstände.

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

## Nachtrag 2026-09-21 (v1.48): Laufzeit- und Paket-Update

Behoben in diesem Release:

- **Node.js 20 -> 24 (LTS)** in beiden Dockerfiles, in der CI und in `engines`.
  Node 20 hat seit dem 30.04.2026 keinen Support mehr und erhielt keine
  Sicherheitsfixes; das betraf die Laufzeit aller ausgelieferten Container.
- **Docker-CLI 27.5 -> 29** im Updater-Image - **mit v1.48.4 zurueckgenommen**.
  Die 29er-Reihe nutzt beim Entpacken (docker cp) den erst mit Linux 6.6
  eingefuehrten Systemaufruf fchmodat2; auf NAS-Systemen mit aelterem Kernel
  bricht das Ausrollen damit ab. Die CLI ist dort reiner Client des
  Host-Daemons und nicht von aussen erreichbar, der Sicherheitsgewinn also
  gering. Begruendung steht als Kommentar in apps/updater/Dockerfile.
- **nginx** im Web-Image auf `1.31-alpine` festgelegt statt des wandernden
  `alpine`-Tags, damit ein Build reproduzierbar bleibt.
- `npm audit fix` (ohne `--force`): **fast-uri** und **qs** sind damit erledigt.
- Kleinere Paketstaende: Nest 11.2.5, Prisma 7.10.0, pg 8.23, net-snmp 3.29.1,
  axios 1.20, react-query 5.103.2, react-router-dom 6.30.6, ts-jest 29.4.12,
  `@nestjs/throttler` 6.7.0.

Offen, Stand danach (`npm audit --omit=dev`: 12 Findings, 8 High):

| Paket | Ueber | Schwere | Status |
|-------|-------|---------|--------|
| multer 2.2.0 | @nestjs/platform-express@11 | High | Fix erst mit **NestJS 12** (Major). Mitigation wie oben: genau ein Upload-Feld, 5 MB, rollengeschuetzt, hinter nginx. |
| react-router 6.30.6 | react-router-dom@6 | Moderate | Offener Redirect ueber Backslash in `<Link>`/`useNavigate`. Fix erst mit **react-router-dom 7** (Major). Die Anwendung baut Ziele ausschliesslich aus eigenen, festen Pfaden; es wird kein Ziel aus Benutzer- oder URL-Eingaben uebernommen. |
| mysql2 3.15.3 | prisma (CLI) | High | unveraendert **nicht erreichbar** (PostgreSQL-Adapter, mysql2 wird nie geladen). |
| deepmerge-ts 7.1.5 | @prisma/config -> prisma | High | unveraendert nur beim Laden der eigenen `prisma.config.ts`. |
| uuid 8.3.2 | exceljs 4.4.0 | Moderate | unveraendert: exceljs nutzt v4 ohne `buf`. |

`npm audit fix --force` wuerde hier auf `prisma@6` und `@nestjs/core@7`
downgraden und ist deshalb weiterhin keine Option.

### Geplante Major-Upgrades (BACKLOG)

NestJS 12 (loest multer), react-router-dom 7 (loest react-router), Jest 30,
Vite 8, React 19, MUI 9, TypeScript 7 sowie der Ersatz von `exceljs` und
`reactflow` (letzteres nur noch als `@xyflow/react` gepflegt).

## Nachtrag 2026-09-21 (v1.49): NestJS 12 und kleinere Major-Upgrades

**multer ist erledigt.** `@nestjs/platform-express@12` bringt multer 2.4.0; der
seit Monaten offene High-Befund faellt damit weg. Ebenfalls angehoben: Jest 30,
zustand 5, helmet 8, pdfkit 0.20, bcryptjs 3, class-validator 0.15.

Zu bcryptjs 2 -> 3: Vorhandene `$2a$`-Hashes werden weiterhin korrekt geprueft
(gegen mit Version 2 erzeugte Hashes nachgemessen), neue Hashes tragen den
Praefix `$2b$`. Beides ist Standard-bcrypt, Anmeldungen bleiben intakt.

Zwei Nebenwirkungen des Upgrades, beide im Code dokumentiert:

- NestJS 12 liefert **reines ESM** aus. Die Anwendung bleibt CommonJS und laedt
  es ueber `require(esm)` (Node >= 22.12, wir fordern 24). Jest braucht dafuer
  `node --experimental-vm-modules`; das steht jetzt in den Testskripten.
  Ausserdem benennt `apps/api/tsconfig.json` die global sichtbaren Typpakete
  jetzt ausdruecklich (`types: [node, jest]`), weil die automatische
  Einbindung nach der Umstellung nicht mehr griff.
- `@nestjs/cli` und `@nestjs/schematics` bleiben auf **11**, weil ihre
  12er-Reihe TypeScript >= 6 verlangt. Der TypeScript-Sprung ist ein eigenes
  Vorhaben (BACKLOG).

Stand danach: `npm audit --omit=dev` meldet **8 Findings (4 High)** statt 12 (8):

| Paket | Ueber | Schwere | Status |
|-------|-------|---------|--------|
| react-router 6.30.6 | react-router-dom@6 | Moderate | Fix erst mit react-router-dom 7 (Major). Ziele werden ausschliesslich aus eigenen, festen Pfaden gebaut. |
| mysql2 | prisma (CLI) | High | unveraendert nicht erreichbar (PostgreSQL-Adapter). |
| deepmerge-ts | @prisma/config -> prisma | High | unveraendert nur beim Laden der eigenen `prisma.config.ts`. |
| uuid 8.3.2 | exceljs 4.4.0 | Moderate | unveraendert: exceljs nutzt v4 ohne `buf`. |

## Nachtrag 2026-09-21 (v1.49.1): exceljs ersetzt, Installationsskripte freigegeben

**exceljs ist raus.** Der XLSX-Export laeuft jetzt ueber `write-excel-file`
(eine Abhaengigkeit: `fflate`). Beim Wechsel sind **84 Pakete entfallen**,
darunter saemtliche verbliebenen Deprecation-Warnungen des Builds:
`rimraf@2`, `lodash.isequal`, `inflight`, `fstream` und `glob@7`. Ebenfalls
erledigt: der `uuid`-Befund, der nur ueber exceljs im Baum hing.

Gegengeprueft wurde das Ergebnis, indem beide Fassungen dieselbe Datei
erzeugen und wieder eingelesen werden: gleiches Arbeitsblatt, gleiche
Spaltenbreiten, fette Kopfzeile, Zahlen bleiben Zahlen, Umlaute intakt. Der
einzige Unterschied: ein leerer Wert wird als leere Zelle geschrieben statt
als Zelle mit Leertext - in Excel nicht unterscheidbar. Fuenf neue Unit-Tests
in `export.formatters.spec.ts` packen die erzeugte Datei aus und pruefen
Aufbau, Breiten, Zahlentypen und die XML-Maskierung von `<`, `>` und `&`.

**Installationsskripte sind freigegeben.** npm fuehrt ab Version 12 keine
nicht freigegebenen Installationsskripte mehr aus. Ohne Freigabe wuerde
Prisma seine Engine nicht mehr einrichten und das API-Image still kaputtgehen.
Das Feld `allowScripts` in der `package.json` listet die fuenf betroffenen
Pakete versionsgenau: `esbuild`, `@parcel/watcher` (Vite), `unrs-resolver`
(ESLint), `prisma` und `@prisma/engines`. Erzeugt mit `npm approve-scripts`.

> **Bei jedem Versionssprung dieser fuenf Pakete muss die Freigabe erneuert
> werden** (`npm approve-scripts --all`, npm >= 11.16). Das ist gewollt: genau
> dort greift der Schutz gegen untergeschobene Installationsskripte.

Stand danach: `npm audit --omit=dev` meldet **6 Findings (4 High)**:
unveraendert `mysql2` und `deepmerge-ts` (Prisma-CLI, im Betrieb nie geladen)
sowie `react-router` (Fix erst mit react-router-dom 7).

## Nachtrag 2026-09-22 (v1.50): React 19, MUI 9, Vite 8, React Router 7

**Kein Befund betrifft mehr die ausgelieferte Anwendung.** React Router 7
schliesst den letzten (offener Redirect ueber Backslash). Uebrig bleiben vier
High-Eintraege, alle ueber die Prisma-CLI: `mysql2` (wir nutzen PostgreSQL,
das Paket wird nie geladen) und `deepmerge-ts` (nur beim Laden der eigenen
`prisma.config.ts`). Von 12 Findings im September auf 4.

Ersetzt wurde ausserdem `reactflow` durch `@xyflow/react` - dieselbe
Bibliothek unter neuem Namen, die alte Fassung wird nicht mehr gepflegt.

### Stolperstein: zwei React-Kopien

Nach dem Sprung auf React 19 startete die Oberflaeche nicht mehr
("Cannot read properties of null (reading 'useEffect')"), obwohl
Typpruefung, Lint und Build fehlerfrei durchliefen. Ursache: Im
Wurzel-`node_modules` liegt ein aelteres React, das die Abhaengigkeiten der
Prisma-CLI mitbringen. Pakete, die npm nach oben gehoben hat (hier
`@dnd-kit`), loesen `react` von dort auf - zwei Instanzen im Bundle.

Behoben mit `resolve.dedupe: ['react', 'react-dom']` in
`apps/web/vite.config.ts`. **Diesen Eintrag nicht entfernen**, solange die
Prisma-CLI React-Abhaengigkeiten mitbringt. Der Fehler faellt bei keiner
statischen Pruefung auf, nur beim tatsaechlichen Laden der Seite.

## Restbehebung (Backlog)

Multer und ExcelJS sind bereits durch die oben beschriebenen Umstellungen
erledigt. Die verbleibenden Prisma- und Entwicklungsabhängigkeiten werden
mit `npm audit` und `npm audit --omit=dev` nachgehalten.

## Nachtrag 2026-10-10 (v1.56.0): erneute Prüfung

Kompatible Korrekturen wurden mit `npm audit fix` übernommen. Darunter fallen
die Befunde in `shell-quote` und `source-map-js`. Der geprüfte Lockfile-Stand
meldet keine kritischen Befunde.

| Prüfung | Moderate | High | Critical | Gesamt |
|---|---:|---:|---:|---:|
| `npm audit --omit=dev` | 0 | 4 | 0 | 4 |
| `npm audit` einschließlich Entwicklungswerkzeugen | 20 | 4 | 0 | 24 |

Die vier produktiven Meldungen gehören zur Prisma-CLI-Kette
(`deepmerge-ts`, `mysql2`, `@prisma/config`, `prisma`). Die CLI wird im
API-Image für Migrationen benötigt und ist daher eine produktive Abhängigkeit.
Die Anwendung verwendet den PostgreSQL-Adapter, keine MySQL-Verbindung.
Prisma-Konfiguration wird aus der eigenen Projektdatei geladen. Diese
Einordnung begrenzt die betroffenen Einsatzwege, beseitigt die Befunde aber
nicht. Die frühere pauschale Aussage „kein Befund betrifft das ausgelieferte
Image“ ist deshalb zu eng und wird durch diese Bewertung ersetzt.

Die 20 moderaten Meldungen im gesamten Baum gehen auf `sprintf-js` und davon
abhängige Entwicklungs-/Testwerkzeuge zurück. Der Audit-Bericht bietet
inkompatible Paketänderungen an, darunter Prisma 6 statt 7 und eine ältere
ts-jest-Version. Sie wurden nicht mit `--force` übernommen. Bei einem
geeigneten kompatiblen Upstream-Fix ist der Lockfile-Stand erneut zu prüfen.

Build, Lint sowie Unit- und API-Integrationstests wurden nach den kompatiblen
Abhängigkeitskorrekturen ausgeführt. Der produktive Audit bleibt in der CI
sichtbar und nicht blockierend; die genannten Meldungen bleiben offen.

## Nachtrag 2026-10-15: Prisma-Unterabhängigkeiten korrigiert

Die vier hohen produktiven Meldungen werden durch zwei temporäre Overrides
im Root-`package.json` behoben; Prisma, Client und PostgreSQL-Adapter bleiben
auf 7.10.0. `npm audit fix --force` wird nicht verwendet, weil der angebotene
Wechsel auf Prisma 6 nicht zur bestehenden Prisma-7-Konfiguration passt.

| Unterabhängigkeit | Vorher | Korrigierter Stand | Meldung |
|---|---|---|---|
| `deepmerge-ts` über `@prisma/config` | 7.1.5 | 8.0.2 | [Rekursive Objektgraphen](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) |
| `mysql2` über `prisma` | 3.15.3 | 3.24.6 | [Auth-Downgrade](https://github.com/advisories/GHSA-3f6p-5ww8-9rcr), [Dekompressionsbombe](https://github.com/advisories/GHSA-rgwj-5xj2-c3m3) |

Die Overrides betreffen ausschließlich diese beiden Paketnamen, die im
aktuellen Baum nur zur Prisma-CLI gehören. Die gewählten Versionen und ihre
Integritätswerte stehen im Lockfile. Beim nächsten Prisma-Update prüfen,
ob die Overrides entfallen können; sie sollen keine dauerhafte Abweichung
von den Upstream-Abhängigkeiten werden.

`deepmerge-ts` 8 verändert unter anderem das Zusammenführen von Map-Werten
und das Verhalten von `deepmergeInto`. Prisma verwendet hier `deepmerge`
zum Laden der eigenen Konfiguration mit gewöhnlichen Objekten; die
Anwendung verwendet keine eigenen Aufrufe dieser Bibliothek. Deshalb
gehören das tatsächliche Laden von `prisma.config.ts`, Client-Generierung
und Migrationen ausdrücklich zur Kompatibilitätsprüfung.

Geprüft am 2026-10-15:

- Frische Installation mit `npm ci --ignore-scripts` in einer separaten
  Kopie der Workspace-Manifeste und des Lockfiles; beide korrigierten
  Versionen werden auch aus dem Prisma-Kontext aufgelöst.
- `npm audit --omit=dev --audit-level=high`: **0 Schwachstellen**, Exit 0,
  sowohl im Projekt als auch nach der frischen Installation.
- Vollständiger Audit: **20 moderate, 0 hohe, 0 kritische Befunde**; die
  verbleibenden Entwicklungs-/Testwerkzeuge bleiben im Backlog.
- Prisma-Konfiguration laden, Schema validieren und Client generieren:
  erfolgreich; 45 Migrationen auf einer isolierten PostgreSQL-Datenbank
  angewendet, anschließend kein Schema-Drift.
- 228 Unit-Tests sowie Produktions-Build von API und Web erfolgreich.

Die bestehenden npm-11-Workspace-Lockfiles wurden beim bloßen Hinzufügen
der Overrides nicht zuverlässig neu aufgelöst. Deshalb stammen die neuen
Paketmetadaten aus einer separaten Prisma-Auflösung mit Overrides; die
anschließende frische Workspace-Installation prüft die Reproduzierbarkeit.
Der bestehende CI-Audit wird weder ausgeblendet noch abgeschwächt.

## Wartungspaket 2026-10-15 (v1.67.0)

Die im Backlog geprüften kompatiblen Updates sind im Lockfile und in den
Versionsbereichen der Workspace-Manifeste übernommen:

| Paketgruppe | Neuer Stand |
|---|---|
| NestJS Common/Core/Platform Express/Testing | 12.1.3 |
| NestJS Config / JWT / Throttler | 12.0.1 / 12.0.3 / 6.7.1 |
| NestJS CLI / Schematics / TypeScript | 12.0.8 / 12.0.7 / 6.0.3 |
| React / React DOM / gemeinsame React-Typen | 19.3.1 / 19.3.1 / 19.3.0 |
| MUI Material / Icons | 9.5.0 |
| TanStack React Query / XYFlow | 5.104.3 / 12.12.0 |
| Vite / React-Plugin / Playwright | 8.3.4 / 6.1.2 / 1.64.1 |
| pg / net-snmp | 8.23.1 / 3.29.2 |
| Supertest / Supertest-Typen / ts-jest | 7.3.1 / 7.2.1 / 29.4.15 |
| Node-Typen / typescript-eslint | 24.19.2 / 8.71.2 |
| Prettier / Globals | 3.9.10 / 17.13.0 |

`@types/bcryptjs` ist entfernt; bcryptjs 3 enthält eigene Typen. Die
TypeScript-Version ist auf die unterstützte 6.0-Reihe begrenzt, weil der
Lint-Parser noch <6.1 verlangt. Dafür können CLI/Schematics jetzt ebenfalls
auf NestJS 12 wechseln. Die Laufzeit bleibt Node 24 LTS (mindestens 24.15.0).

Die gemeinsame React-Typbasis im Root verhindert, dass hoisted MUI-Pakete
die React-18-Typen der Prisma-Studio-Abhängigkeiten verwenden. Der verbliebene
globale `JSX`-Typverweis wurde auf einen ausdrücklichen Typimport aus React
umgestellt. Vites bestehendes React-Deduplizieren bleibt erhalten.

CI, Release-Prüfung und beide Node-Dockerfiles verwenden npm 12.2.0. Das
lokale globale npm wird nicht verändert. Mit npm 12 werden auch die
Prisma-Overrides korrekt erkannt. Die Installationsskript-Freigaben wurden
mit dem tatsächlichen Paketbaum abgeglichen; die veraltete esbuild-Freigabe
entfällt. Kein pauschales Freigeben fremder Installationsskripte.

Die CI verwendet `actions/upload-artifact@v7` mit Archivmodus für mehrere
Berichtsdateien. Die Container-Station-Vorlage verweist auf 1.67.0; die
Release-Validierung vergleicht API-/Web-Image-Tags und APP_VERSION mit der
Projektversion. Ein altes Image-Tag fällt dadurch schon vor dem Release auf.

Docker-Builds verwenden `--pull` beziehungsweise `pull: true`. Geprüfte
Basisstände: Node 24.22.0, nginx 1.31.7, PostgreSQL 16.15. Der Updater behält
Docker 27.5.1 und aktualisiert Alpine-Pakete in derselben Reihe: Alpine
3.21.8, Python 3.12.15, GitHub-CLI 2.63.0. Diese Stände ersetzen keine
Sicherheitsbewertung aller Betriebssystempakete oder den Test auf dem NAS.

Der vollständige Audit bleibt bei 20 moderaten Entwicklungsbefunden,
ohne hohe oder kritische Befunde; der produktive Audit ist frei von
Meldungen. Für [sprintf-js](https://github.com/advisories/GHSA-hp3w-g68c-fv3c)
gibt es keinen veröffentlichten Fix. ESLint 10, TypeScript 7, Prisma 8 und
die erforderlichen Produktions-/QNAP-Prüfungen sind im Backlog begründet.

Die abschlie?ende Browserpr?fung deckte au?erdem konkurrierende erste
Katalogabrufe auf: Ein von Prisma emuliertes leeres Upsert konnte in
Zuordnungskonflikte oder Transaktions-Timeouts laufen. Die Initialisierung
verwendet jetzt createMany mit skipDuplicates und liest den eindeutigen
Datensatz danach. Acht parallele Abrufe eines neuen Mandanten sind durch
einen API-Regressionstest abgesichert. Der produktive Audit blockiert in
der CI wieder neue hohe oder kritische Befunde.

Abschlussnachweise für v1.67.0:

- 228 Unit-Tests, 115 API-Integrationstests und 37 Browserabläufe erfolgreich.
- Lint für API, Prisma-Konfiguration, API-Tests und Web erfolgreich;
  API- und Web-Produktionsbuild erfolgreich.
- Alle 45 Migrationen auf PostgreSQL 16.15 angewendet; abschließender
  Schema-Abgleich ohne Abweichung.
- Alle drei Images mit neu bezogenen Basen lokal für AMD64 gebaut. Das
  API-Image startet mit Node 24.22.0 und npm 12.2.0 und meldet unter
  `/api/health` Status `ok`, Datenbank `up`, Version `1.67.0`.
- Neun Updater-Tests im tatsächlichen Linux-/Python-3.12.15-Image erfolgreich.
  Zwei dieser Dateirechte-Tests scheitern unter Windows an dessen anderen
  Schreibschutzregeln; die ausgelieferte Linux-Laufzeit ist geprüft.
- Workflow-YAML, alle drei Compose-Vorlagen und Release-Metadaten validiert;
  die Versionsprüfung weist absichtlich veraltete Container-Station-Image-Tags
  und APP_VERSION zurück.
- Produktiver Audit: 0 Befunde. Gesamter Audit: 20 moderate Befunde über
  `sprintf-js`, keine hohen oder kritischen Befunde.

Produktive Container und die bestehende lokale PostgreSQL-16.14-Datenbank
wurden nicht umgestellt. ARM64, QNAP-Kernel und das tatsächlich ausgerollte
Produktionssystem bleiben die im Backlog benannten externen Nachweise.

## Erneute Prüfung für v1.69.0 (2026-10-15)

- `npm audit --omit=dev --json`: 0 Befunde.
- Vollständiger Audit: weiterhin 20 moderate Entwicklungsbefunde, keine hohen
  oder kritischen Befunde.
- `npm outdated --json`: keine neueren Pakete innerhalb der freigegebenen
  Versionsbereiche (`current` entspricht überall `wanted`).
- Die Registry bestätigt weiter die Kompatibilitätsgrenzen:
  `eslint-plugin-jsx-a11y` unterstützt ESLint bis einschließlich 9;
  `typescript-eslint` verlangt TypeScript `<6.1.0`. Die angebotene Prisma-8-
  Version ist weiterhin ein Release Candidate. Diese Hauptversionswechsel
  bleiben zurückgestellt. Node-Typen bleiben zur Node-24-Laufzeit passend.
- Es wurden bei dieser Prüfung keine Pakete geändert und keine Overrides
  entfernt. Die nächste Prüfung ist bei einem Paketupdate oder einer neuen
  kompatiblen Upstream-Veröffentlichung nötig.
