# Dependency-Audit & akzeptierte Ausnahmen

## Sicherheitsprüfung PHP und Node.js vom 2026-10-22 – v1.77.1

### Ergebnis und nachgewiesene Ausgangslage

- Die veröffentlichten API-Images von **1.77.0** enthalten auf AMD64 und
  ARM64 **Node.js 24.22.0**. Nachgewiesen über die Konfigurationen der
  unveränderlichen Registry-Manifeste, nicht nur über den beweglichen
  Docker-Basistag. Damit ist ein Laufzeitupdate erforderlich.
- Der eigene Anwendungsstack verwendet **kein PHP**: API mit Node/NestJS,
  statisches Web-Frontend mit nginx, Updater mit Python/Docker-CLI. Es gibt
  weder PHP-FPM noch eine FastCGI-Konfiguration oder Composer-Abhängigkeiten.
  Der Testinhalt `<?php … ?>` im Sicherungstest ist eine absichtlich ungültige
  Bilddatei. `api_jsonrpc.php` ist ein externer Zabbix-Endpunkt, keine lokal
  ausgeführte PHP-Datei.
- Die bisherige lokale Windows-Laufzeit **24.16.0** wurde mit ausdrücklicher
  Freigabe auf **24.22.1** aktualisiert. Installer-Prüfsumme und gültige
  OpenJS-Authenticode-Signatur wurden vor der Installation geprüft;
  anschließend Installer-Ergebnis 0 und tatsächliche Node-Version bestätigt.
- Der vollständige npm-Audit meldet **0 Befunde**. Dies ersetzt keine
  Laufzeitprüfung: Die aktuellen Node-Schwachstellen liegen auch in
  eingebauten Komponenten und werden nicht durch ein npm-Lockfile behoben.

### Relevante Herstellerkorrekturen

Die [Node-Sicherheitsmeldung vom 21.10.2026](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases)
und die [Release-Notizen zu 24.22.1](https://nodejs.org/en/blog/release/v24.22.1)
nennen für die verwendete 24er-Reihe insbesondere:

| Bereich | Kennungen | Einordnung für die Netzwerkverwaltung |
| --- | --- | --- |
| Brotli-Speicherfehler | CVE-2026-111497 | Laufzeitkorrektur erforderlich; kein Nachweis einer konkreten Ausnutzung in der Anwendung. |
| DNS-Eingabeprüfung | CVE-2026-105482 | Eingebaute DNS-Komponente wird korrigiert. Der Monitoring-Code verwendet direkt `lookup`; daraus folgt keine Entwarnung für alle Abhängigkeiten. |
| TLS-Hostnamenprüfung | CVE-2026-105483, CVE-2026-106069, CVE-2026-106072 | Ausgehende HTTPS-Verbindungen, unter anderem Monitoring und Update-Quellen, machen korrekte Zertifikatsprüfung relevant. Diese bleibt aktiv. |
| HTTP-Keep-alive | CVE-2026-105481 | Korrektur des eingebauten HTTP-Clients übernehmen. |
| Zufallszahl-Caches in Snapshots/SEA | CVE-2026-106074 | Das Projekt erzeugt keine eigenen Node-Startup-Snapshots oder SEA-Anwendungen; die Korrektur wird mitgeliefert. |
| Permission-Model/realpath | CVE-2026-106073 | Das experimentelle Node-Permission-Model wird im Projekt nicht als Schutzgrenze verwendet; die Korrektur wird mitgeliefert. |

Node 24.22.1 enthält außerdem aktualisierte Zertifikate sowie OpenSSL
3.5.9, c-ares 1.34.9 und Undici 7.30.1. Diese Versionen sind auch im neu
gebauten API-Testimage tatsächlich geprüft, einschließlich fehlender
PHP-Laufzeit. Die Änderung wechselt keine Node-Hauptversion.

Die [PHP-Sicherheitsmeldung](https://www.php.net/archive/2026.php#2026-10-21-5)
behandelt CVE-2026-109618 und CVE-2026-109619. Korrigiert sind PHP 8.2.35,
8.3.36, 8.4.27 und 8.5.12. Da PHP nicht Bestandteil dieser Anwendung ist,
ist hier kein PHP-Paket zu ersetzen. Andere PHP-Anwendungen, NAS-Webdienste
oder angebundene Monitoring-Server gehören nicht zu diesem Nachweis und
müssen durch deren Betreiber mit den jeweiligen Herstellerupdates geprüft
werden. Ein neues Netzwerkverwaltungs-Image aktualisiert diese Dienste nicht.

### Umsetzung

- API-Build, API-Laufzeit und Web-Build verwenden `node:24.22.1-alpine`.
  Alpine-Pakete werden beim Build innerhalb der Basisreihe aktualisiert.
- `.nvmrc` und beide GitHub-Workflows legen 24.22.1 fest; `engines.node`
  begrenzt die geprüfte Reihe auf `>=24.22.1 <25`. Installationsanleitung
  und README nennen dieselbe Sicherheitsuntergrenze.
- Eine gemeinsame Prüfung läuft vor der Paketinstallation, in CI und
  Release-Prüfung sowie beim API-Containerstart vor Datenbankmigrationen.
  Vorabversionen und andere, hier ungeprüfte Node-Hauptversionen werden
  zurückgewiesen. Zehn Prozessprüfungen sichern die Versionsgrenzen ab.
- CI prüft die Node-Laufzeit im gebauten API-Image. Der Release-Workflow
  führt die Prüfung zusätzlich in den veröffentlichten AMD64- und
  ARM64-API-Images aus, bevor er das Installationspaket veröffentlicht.
- Projektversion **1.77.1** mit konsistentem Lockfile, Anzeigeversion,
  Container-Station-Vorlage und Release-Notizen vorbereitet. Bestehende
  Versionstags und Images werden nicht überschrieben.

### Lokale Nachweise

- Node 24.22.1 unter Windows: 309 Unit-Tests und 153 API-Integrationstests
  einschließlich Typprüfung erfolgreich; Lint für API und Web erfolgreich.
- Zehn Grenzprüfungen der Sicherheitsuntergrenze erfolgreich, einschließlich
  der Zurückweisung von 24.22.0 und einer 24.22.1-Vorabversion.
- API-Image mit neuer Basis gebaut; `npm ci` führt die Sicherheitsprüfung
  sowohl im Build- als auch im Laufzeitimage erfolgreich aus.
- Eigener API-Testcontainer startet mit der neuen Laufzeit, wendet die
  vorhandenen Migrationen an und liefert auf `/api/health` Status `ok`,
  Datenbank `up` und Version `1.77.1`. Ausschließlich isolierte Testdatenbank
  und Testgeheimnisse verwendet; die bestehende Entwicklungsdatenbank wurde
  nicht aktualisiert.
- Release-Metadaten sind konsistent. Die ergänzenden Browser- und
  Plattformprüfungen laufen auf demselben Stand in den automatisierten
  Prüfwegen; ihre Ergebnisse sind im jeweiligen CI-/Release-Lauf dokumentiert.

## Releaseprüfung 1.76.0 vom 2026-10-21

Die Paket-, Lockfile-, UI- und Container-Station-Versionen sind für 1.76.0
abgeglichen. Die erneute Registry-Prüfung meldete einen neuen hohen Befund
für `follow-redirects` 1.16.0 über Axios im Web-Workspace. Die kompatible
Korrektur 1.16.1 ist ohne Override oder erzwungene Peer-Auflösung übernommen;
die tatsächlich aufgelöste Version steht im Lockfile. Der vollständige Audit
meldet danach wieder **0 Befunde**.

Quellen: [Array-Header bei Weiterleitungen](https://github.com/advisories/GHSA-q3jh-wrc6-jgq8)
und [Maskierung sensibler Headernamen](https://github.com/advisories/GHSA-8r9p-f939-6h3c).
Beide Hinweise nennen 1.16.1 als korrigierte Version. Die folgenden Abschnitte
dokumentieren die vorangehende Kompatibilitäts- und Testwerkzeugprüfung.

## Aktuelle Prüfung vom 2026-10-20 (auf Basis von v1.75.1)

Die zurückgestellten Paketupdates wurden erneut mit der npm-Registry und
den Herstellerangaben abgeglichen. Kompatible Updates sind lokal übernommen;
eine neue Projektversion, Commit und Veröffentlichung sind davon getrennte
Schritte. Historische Prüfstände stehen weiter unten.

**Aktueller Fortsetzungsstand:** ESLint 10 und Vitest/SWC sind inzwischen
als reguläre Werkzeuge eingeführt. Jest/ts-jest und die alte sprintf-js-Kette
sind entfernt. Sowohl produktiver als auch vollständiger Projekt-Audit
melden **0 Befunde**. Der erste Update-Schritt und der isolierte Pilot sind
unten als zeitlich vorangehende Prüfstände dokumentiert; maßgeblich ist der
Abschnitt „Reguläre Vitest-Umstellung“.

| Paketgruppe | Vorher | Übernommen |
|---|---|---|
| Prisma CLI / Client / PostgreSQL-Adapter | 7.10.0 | 7.10.1 |
| NestJS Common / Core / Platform Express / Testing | 12.1.3 | 12.2.0 |
| Nest-CLI / Schematics | 12.0.8 / 12.0.7 | 12.0.9 / 12.0.9 |
| TanStack React Query / Query Core | 5.104.3 | 5.104.5 |
| typescript-eslint und zugehörige Pakete | 8.71.2 | 8.72.0 |
| ESLint / @eslint/js | 9.39.5 / 9.39.5 | 10.13.0 / 10.0.1 |
| JSX-Barrierefreiheitsplugin | eslint-plugin-jsx-a11y 6.10.2 | eslint-plugin-jsx-a11y-x 0.2.0 mit ergänzter Autofokus-Regel |
| YAML-Peer für Vite (Web-Entwicklung) | indirekter, unpassender Fallback auf 1.10.3 | ausdrücklich yaml 2.9.1 |
| Testwerkzeuge | Jest 30.5.2 / ts-jest 29.4.15 | Vitest / Coverage V8 5.0.5, SWC 1.16.18, unplugin-swc 2.0.0 |

### Prisma: Sicherheits-Overrides entfallen

[Prisma 7.10.1](https://github.com/prisma/orm/releases/tag/7.10.1) korrigiert
unter anderem den Umgang mit wiederverwendeten Optionen verschachtelter
Transaktionen und aktualisiert betroffene Unterabhängigkeiten.
`@prisma/config` bringt jetzt `deepmerge-ts` 8.0.2 mit, die CLI `mysql2`
3.24.4. Damit sind beide bisherigen Overrides entfernt. Die direkte
Upstream-Bindung an mysql2 3.24.4 ersetzt den bisherigen Override auf 3.24.6;
auch dieser Upstream-Stand ist laut erneutem produktivem Audit ohne Befund.
Die Anwendung verwendet weiterhin den PostgreSQL-Adapter.

Die versionsgenauen Skriptfreigaben für `prisma` und `@prisma/engines` sind
auf 7.10.1 angepasst. Vorher wurden die npm-Tarballs über ihre SHA512-
Integritätswerte geprüft und die Pre-/Postinstall-Einstiege einschließlich
der aufgerufenen Skripte mit 7.10.0 verglichen: bytegleich. SSH-/CPU-Skripte
bleiben gesperrt. Installation mit npm 12.2.0 und `--strict-peer-deps`, ohne
`--force` oder `--legacy-peer-deps`. Die globale npm-Installation bleibt
unverändert.

### Entscheidungen zu den Hauptversionssprüngen

| Kandidat | Prüfung am 20.10.2026 | Entscheidung |
|---|---|---|
| ESLint 10.13.0 / @eslint/js 10.0.1 | Der alte A11y-Plugin-Peer blockiert 10; der geprüfte Fork unterstützt 10 | Lokal eingeführt; alle 31 Regeln und konservative Autofokus-Prüfung erhalten, siehe Umsetzungsnachweis unten |
| TypeScript 7.0.2 | typescript-eslint 8.72.0 / typescript-estree verlangen `>=4.8.4 <6.1.0`; die frühere ts-jest-Grenze entfällt mit der Vitest-Umstellung | TypeScript 6.0.3 behalten |
| Prisma 8.0.0-rc.23 | npm-Tag `latest` der CLI zeigt weiter auf eine Vorabversion; Client/Adapter sind stabil auf 7.10.1 | CLI, Client und Adapter zusammen auf 7.10.1 halten |
| Jest / ts-jest / sprintf-js | Kein korrigierter sprintf-js-Release; vollständiger Vitest-Pilot erfolgreich | Regulär durch Vitest/SWC ersetzt; die alte Kette entfällt |
| Node-Typen 26.6.5 | Projekt und Images verwenden Node 24 | @types/node 24.19.2 behalten |

Quellen: [Plugin-Peer-Anforderungen](https://registry.npmjs.org/eslint-plugin-jsx-a11y/6.10.2),
[TypeScript-Unterstützung](https://typescript-eslint.io/users/dependency-versions/),
[typescript-eslint 8.72.0](https://registry.npmjs.org/typescript-eslint/8.72.0),
[ts-jest 29.4.15](https://registry.npmjs.org/ts-jest/29.4.15),
[Prisma-CLI 7.10.1](https://registry.npmjs.org/prisma/7.10.1),
[Prisma-Konfiguration](https://registry.npmjs.org/@prisma/config/7.10.1),
[offener sprintf-js-Befund](https://github.com/advisories/GHSA-hp3w-g68c-fv3c).
Die Peer-Grenzen stammen aus den tatsächlich veröffentlichten Paketen;
ein `latest`-Tag allein ist keine Freigabe für eine stabile Hauptversion.

### Prüfstand des ersten Wartungsschritts vor der Vitest-Umstellung

- Produktiver Audit nach Entfernen der Overrides: **0 Befunde**.
- Vollständiger Audit: **20 moderate Entwicklungsbefunde**, keine hohen oder
  kritischen Befunde. Die Kette läuft über Jest/Babel, load-nyc-config,
  js-yaml und argparse zu sprintf-js. Kein kompatibler Upstream-Fix.
- Workspace-Paketbaum ohne npm-Problemmeldungen. Bei allen Paketen innerhalb
  der freigegebenen Bereiche entspricht `current` jetzt `wanted`.
- Client-Generierung, Migrationen und Schemaabgleich ohne Abweichung.
- API-/Web-Build und Lint einschließlich API-Tests und Prisma erfolgreich;
  zusätzliche TypeScript-Prüfung der vollständigen API ohne Fehler.
- 309 Unit-Tests und 153 API-Integrationstests erfolgreich.
- Alle 57 Browserabläufe erfolgreich, darunter Kontosicherheit, Freigaben,
  Integrationen, Uploads, Geräteanlage und Ansichten in mehreren Breiten.
- API- und Web-Produktionsimages mit `--pull` frisch unter Linux/AMD64 gebaut.
  Der API-Laufzeitbaum wird dabei mit `npm ci --omit=dev` neu installiert;
  Prisma CLI/Client melden 7.10.1 unter Node 24.22.0.
- Produktionsstart mit nginx und einer separaten, leeren Testdatenbank:
  Migrationen erfolgreich, Oberfläche erreichbar, `/api/health` über nginx
  meldet `status: ok` und `db: up`. Kein Server-Release veröffentlicht.
- Die drei eigenen Testcontainer, ihr Datenbankvolume, das Testnetz und die
  beiden eigens gebauten Testimages sind nach den Prüfungen entfernt.

HTTPS, globale Werkzeuge sowie laufende NAS- und Entwicklungscontainer
sind nicht Bestandteil dieses Paketupdates. ARM64 und NAS-Kompatibilität
werden durch einen lokalen AMD64-Build nicht nachgewiesen.

## Alternativenprüfung vom 2026-10-20

Ziel ist gleichwertige Absicherung der vorhandenen Anwendung. Ein ähnlicher
Funktionsumfang oder ein moderner Versionsstand allein genügt nicht. Für diese
erste Prüfung wurden keine Projektpakete zusätzlich ausgetauscht und keine
Anwendungs- oder Testquellen geändert. Die folgende Bewertung dokumentiert
den damaligen Entscheidungsstand. Die anschließend beauftragte Umsetzung
von ESLint 10 und der Vitest-Pilot sind weiter unten gesondert nachgewiesen.

### Ergebnis und Empfehlung

| Bereich | Alternative, geprüfter Veröffentlichungsstand | Funktionsumfang und Grenze | Empfehlung für dieses Projekt |
|---|---|---|---|
| JSX-Barrierefreiheit / ESLint 10 | eslint-plugin-jsx-a11y-x 0.2.0 mit ESLint 10.13.0 | Alle 31 bisher aktivierten Regeln samt Preset-Optionen vorhanden; dynamischer Autofokus wird aber anders bewertet | Bester kurzfristiger Kandidat; erst mit ergänzter Autofokus-Prüfung und bereinigten neuen Lint-Meldungen übernehmen |
| Gesamter Linter / TypeScript 7 | Oxlint 1.89.0 + oxlint-tsgolint 7.0.2004 | JSX-a11y, React und typgestützte Regeln einschließlich no-floating-promises vorhanden; laut Hersteller 59 von 61 typgestützten typescript-eslint-Regeln | Für einen späteren TS-7-Pilot geeignet; vollständige Regel-/Optionszuordnung und Kommentar-Migration erforderlich |
| Linter und Formatierung | Biome 2.5.15 | A11y-, Hooks- und Formatierungsregeln; noFloatingPromises ist in der aktuellen Dokumentation noch als experimentelle nursery-Regel ausgewiesen | Zurzeit kein belegter gleichwertiger Ersatz unserer typgestützten Backend-Prüfung; kein zusätzlicher Formatter nur für dieses Updateproblem |
| Jest / ts-jest | Vitest 5.0.5 mit unplugin-swc 2.0.0 und @swc/core 1.16.18 | Assertions, Mocks, Timer, Snapshots, Coverage, Unit- und API-Tests; SWC für Nest-Decorators/Metadaten vorsehen | Sinnvoller eigener Pilot, anschließend komplette Testsuite und Audit vergleichen |
| Nur ts-jest ersetzen | @swc/jest 0.2.39 mit @swc/core 1.16.18 | Jest-Tests und Mock-API bleiben, Decorator-Metadaten konfigurierbar; SWC führt keine Typprüfung aus | Kleinerer Umbau, beseitigt aber die bestehende Jest-/Babel-Kette zu sprintf-js nicht allein |
| Prisma | Drizzle ORM 0.45.4 / Kit 0.31.11, TypeORM 1.1.2 oder Kysely 0.29.7 | PostgreSQL, Transaktionen und Migrationen möglich; Kysely ist ein Query Builder und kein gleichwertiger ORM-Client | Gegenwärtig nicht wechseln: hoher fachlicher Migrationsaufwand ohne notwendigen Nutzen für das behobene Sicherheitsproblem |
| Anderer A11y-Plugin-Ansatz | eslint-plugin-a11y 1.4.0 | React-/Vue-/JSX-Prüfungen und zusätzliche Laufzeitprüfung; andere Regelstruktur | Nachrangig gegenüber dem gezielt verglichenen Fork; Gleichwertigkeit der 31 Projektregeln nicht nachgewiesen |

Die Bewertungen zum Umstellungsaufwand sind Schlussfolgerungen aus den
Herstellerangaben und der tatsächlichen Projektkonfiguration, keine pauschale
Aussage über die Qualität der jeweiligen Werkzeuge.

### Isolierter Nachweis: ESLint 10 und jsx-a11y-x

ESLint 10.13.0, @eslint/js 10.0.1 und der Fork wurden in einem separaten
temporären Paket mit strikter Peer-Prüfung und deaktivierten Installations-
skripten installiert. Dessen eigener Audit meldet 0 Befunde. Das ist kein
erneuter Audit des gesamten Projekts und ändert die 20 Jest-Befunde nicht.

- Original- und Fork-Preset aktivieren dieselben 31 A11y-Regeln mit denselben
  Optionen; keine dieser Implementierungen fehlt im Fork.
- Vergleich an 14 kleinen JSX-Beispielen: 11 gleiche Ergebnisse. Bei Bildern,
  Beschriftungen, ARIA, Rollen, Tastaturbedienung, Tab-Reihenfolge und Links
  melden die geprüften Beispiele dieselben Regelverletzungen.
- Drei Unterschiede betreffen Autofokus: Der Fork meldet `autoFocus={false}`
  nicht, was für sich plausibel ist. Er meldet in den geprüften Fällen aber
  auch `autoFocus={!enabled}` und `autoFocus={preset === CUSTOM}` nicht.
  Daraus folgt ausdrücklich **keine vollständige funktionale Gleichwertigkeit**.
- Lauf über 387 API-/Web-Dateien einschließlich API-Tests und Prisma-Konfiguration
  mit der bisherigen Regelauswahl: 0 Fehler, 3 Warnungen zu nun ungenutzten
  Autofokus-Ausnahmen in DeviceFormDialog, PatchPanelFormFields und PortRenameDialog.
- Zusätzlicher Lauf mit beiden auf @eslint/js 10 umgestellten Recommended-
  Presets: 6 Fehler (`no-useless-assignment`) und dieselben 3 Warnungen.
  Betroffen sind AuditInterceptor (2), DocumentationService (2), HealthService
  (1) und AddPlanItemForm (1). Die Meldungen wurden für diese Analyse nicht behoben.
- Für den Vergleich blieb das Regelpräfix `jsx-a11y` als Alias erhalten, damit
  vorhandene Ausnahmen tatsächlich bewertet werden. Bei einer Einführung
  müssen Präfixe, Ausnahmen und die ergänzte Autofokus-Prüfung zusammenpassen.

Einführungsvorschlag: Fork übernehmen, dynamische Autofokus-Attribute weiterhin
konservativ prüfen und die drei bewussten Dialogausnahmen erhalten; danach die
sechs neuen Zuweisungsbefunde bereinigen, die Regel aktiv lassen und den
vollständigen Lint-/Build-/Browserlauf wiederholen. Die fehlende ESLint-10-
Freigabe des alten Plugins muss dann nicht erzwungen werden.

### Testwerkzeuge: funktionsgleicher Ersatz mit eigenem Pilot

Nest dokumentiert sowohl Jest mit SWC als auch Vitest mit SWC. Im Projekt
werden `jest.mock`, `jest.requireActual`, Spies, Fake Timer und `jest.*`-Typen
verwendet. Bei Vitest sind Modul-Mocks und deren Hoisting, `vi.importActual`,
Typimporte, Hook-Reihenfolge und Datenbank-Testreihenfolge bewusst anzupassen.
Die 309 Unit- und 153 API-Tests müssen dabei erhalten bleiben. Playwright mit
den 57 Browserabläufen bleibt ein eigenständiger Testweg.

SWC muss die für Nest und DTOs benötigten Decorator-Metadaten erzeugen;
separate TypeScript-Prüfung weiterführen. Ein reiner Austausch von ts-jest
gegen SWC lässt Jest/Babel im Paketbaum. Eine vollständige Vitest-Umstellung
kann diese konkrete alte Abhängigkeitskette ablösen, ist aber erst nach neuem
Lockfile-/Audit-Abgleich als Behebung der 20 Meldungen nachgewiesen.
Vitest/SWC wurde hier anhand von Dokumentation und Peer-Anforderungen bewertet,
nicht als bereits erfolgreich migrierte Testsuite ausgegeben.

### Datenbankschicht: kein Update als Paketwechsel tarnen

73 produktive Quelldateien verwenden PrismaService oder @prisma/client direkt.
Darunter liegen Mandantenabgrenzung, globale Geheimnis-Ausblendung, der
Transaktionskontext für Freigaben, verschachtelte Schreibvorgänge, Fehlercodes,
Backups und SQL-Sperren. Bei Drizzle oder TypeORM wären diese Verhaltensweisen,
Typen und der Migrations-/Restore-Pfad nachzubauen und vollständig zu prüfen.
Kysely bietet typisierte SQL-Abfragen, jedoch keine identische Prisma-API.
Die stabile Prisma-7-Reihe ist nach dem Patch produktiv ohne Audit-Befund;
ein ORM-Wechsel ist daher keine Empfehlung für diese Wartungsaufgabe.

### Reihenfolge und Freigabekriterien

1. ESLint-10-Wechsel mit gezieltem A11y-Ersatz vorbereiten; Autofokus-Lücke,
   neue Recommended-Regeln und kommentierte Ausnahmen absichern.
2. Vitest/SWC separat erproben: repräsentative reine Unit-Tests, Modul-Mocks,
   Nest-DI/DTOs und DB-Transaktionen, danach alle 462 API-/Unit-Tests und Audit.
3. TypeScript 7 erst mit belegter Compiler-, Linter- und Test-Kompatibilität
   einführen. Oxlint ist ein möglicher Weg, aber kein zusätzlicher Pflichtumbau.
4. Prisma 7.10.1 beibehalten; kein paralleler ORM-Wechsel.

Quellen (am 20.10.2026 abgerufen):

- [jsx-a11y-x: Migration und Konfiguration](https://github.com/es-tooling/eslint-plugin-jsx-a11y-x)
  und [veröffentlichtes Paket](https://registry.npmjs.org/eslint-plugin-jsx-a11y-x/0.2.0).
- [Oxlint: typgestützte Regeln und TS-7-Anforderungen](https://oxc.rs/docs/guide/usage/linter/type-aware.html),
  [Regelverzeichnis](https://oxc.rs/docs/guide/usage/linter/rules.html).
- [Biome: Regelzuordnungen](https://biomejs.dev/linter/javascript/sources/) und
  [Status von noFloatingPromises](https://biomejs.dev/linter/rules/no-floating-promises/javascript/).
- [NestJS: Jest/SWC und Vitest/SWC](https://docs.nestjs.com/recipes/swc),
  [Vitest: Unterschiede zu Jest](https://vitest.dev/guide/migration/jest),
  [SWC für Jest](https://swc.rs/docs/usage/jest).
- [Drizzle: Transaktionen](https://orm.drizzle.team/docs/transactions) und
  [Migrationen](https://orm.drizzle.team/docs/migrations),
  [Kysely: Relationen](https://www.kysely.dev/docs/recipes/relations),
  [NestJS: Datenbankintegration](https://docs.nestjs.com/techniques/database).

## Umsetzung nach der Alternativenprüfung (2026-10-20)

### ESLint 10 mit erhaltener Barrierefreiheitsprüfung

ESLint 10.13.0 und @eslint/js 10.0.1 sind im Projekt installiert. Der
ESLint-10-kompatible Fork `eslint-plugin-jsx-a11y-x` 0.2.0 ersetzt das alte
Plugin. `scripts/eslint/a11y.mjs` bindet ihn unter dem zulässigen bisherigen
Namespace `jsx-a11y` ein. Dadurch bleiben die vorhandenen begründeten
Ausnahmen im Quellcode wirksam; Regeln werden nicht pauschal abgeschaltet.

Alle 31 Recommended-Regeln bleiben aktiv. Die lokale `no-autofocus`-Regel
erkennt zusätzlich wie bisher jedes `autoFocus`-Attribut, insbesondere
dynamische Ausdrücke bei MUI-Komponenten. Bewusste Dialogausnahmen benötigen
weiter ihren begründeten Kommentar. `npm run test:lint-rules` sichert diese
Fälle sowie Beispiele für Alt-Texte, Beschriftungen, ARIA, Rollen,
Tastaturbedienung und Links ab. Beide Tests sind in CI und Release-Prüfung
eingebunden. Die Plugin-Aliasbildung folgt der
[ESLint-Plugin-Konfiguration](https://eslint.org/docs/latest/use/configure/plugins).

Die sechs neuen `no-useless-assignment`-Befunde sind durch Entfernen jeweils
überschriebener Anfangswerte behoben. Alle Kontrollpfade setzen die Werte
weiter vor ihrer Verwendung. Die Regel bleibt aktiv. API- und Web-Lint
laufen ohne Fehler und Warnungen.

Die neue Paketauflösung machte außerdem einen optionalen Peer-Konflikt
sichtbar: Vite verlangt YAML `^2.4.2`, fand aber die YAML-1-Version eines
älteren Werkzeugs. `apps/web` nennt nun YAML 2.9.1 ausdrücklich als
Entwicklungsabhängigkeit. Die andere Version wird nicht per Override
erzwungen. `npm ls --all` bestätigt den konfliktfreien Baum.

### Vitest/SWC: vollständiger Pilot, regulärer Testweg bleibt Jest

Der Pilot liegt getrennt unter `tmp/vitest-pilot`. Verwendet werden Vitest
5.0.5, @vitest/coverage-v8 5.0.5, unplugin-swc 2.0.0 und @swc/core 1.16.18.
Die Installation erfolgte mit strikten Peers und deaktivierten
Installationsskripten. Projekt-Testdateien, Jest-Konfiguration und normale
Testbefehle bleiben unverändert. Es wird kein schnellerer Testlauf behauptet:
Messungen unter unterschiedlicher paralleler Systemlast sind nicht vergleichbar.

Die Kopie enthält API-Quellen, Prisma-Schema/Migrationen sowie alle 41
Testdateien. Keine produktive `.env`, Uploads oder Nutzerdaten werden kopiert.
Eine eigene PostgreSQL-Testdatenbank trennt sie vom regulären Testlauf.
Vitest läuft unter Node mit `globals: true`, `environment: 'node'`,
`clearMocks: true`, `fileParallelism: false`, `maxWorkers: 1` und
`sequence.hooks: 'list'`. Die Unit-Auswahl lautet `src/**/*.spec.ts`, die
API-Auswahl `test/**/*.e2e-spec.ts`. Keine Tests sind übersprungen oder entfernt.

SWC nutzt den TypeScript-Parser mit `decorators: true` und
`transform: { legacyDecorator: true, decoratorMetadata: true }`, Ziel
`es2021` und ESM-Ausgabe. Weil SWC keine Typprüfung ausführt, läuft zusätzlich
`tsc --noEmit` über sämtliche API-, Prisma- und Testquellen mit den Typen
`node` und `vitest/globals`.

Erforderliche Anpassungen ausschließlich in der Pilotkopie:

- `jest.*` durch `vi.*` ersetzen; Mock-/Spy-Typen ausdrücklich aus Vitest
  beziehen. Die bestehenden Timer- und Assertion-Prüfungen bleiben erhalten.
- Den SSO-Modul-Mock mit `vi.hoisted` initialisieren. Beim SNMP-Modul-Mock
  `jest.requireActual` durch eine asynchrone Factory mit `vi.importActual`
  ersetzen.
- Den HTTP-Mock im Monitoring-Test als hoisted `vi.mock('node:http', …)` mit
  derselben Mock-Funktion für Default- und Namespace-Export aufbauen. Ein
  Spy auf den Default-Export allein ersetzt unter ESM den Namespace-Aufruf
  nicht. Der Test prüft weiterhin Zielbindung, verbotene Redirects und
  Fehlertexte ohne Token; echte HTTP-Aufrufe werden im Mock abgefangen.
- Keine Assertions abschwächen, keine Zeitlimits erhöhen und keine Nest-
  oder DTO-Metadaten abschalten.

Ergebnis: **309/309 Unit-Tests**, **153/153 API-Integrationstests** und die
gesonderte Typprüfung erfolgreich. Damit sind unter anderem Nest-DI,
DTO-Validierung, Rollen/Mandanten, Freigabe-Transaktionen, Modul-Mocks und
Timer durch die vorhandenen Testfälle abgedeckt. Das ist ein erfolgreicher
Pilot unter Windows/Node 24, noch keine reguläre Migration oder Linux-/ARM64-
Freigabe. Coverage ist als Werkzeug enthalten; eine gleichwertige Coverage-
Konfiguration oder prozentuale Abdeckung wurde hier nicht nachgewiesen.

Der Audit des kleinen Vitest-Pakets meldet 0 Befunde. Zusätzlich wurde eine
Kopie **aller Workspace-Manifeste** mit dem aktuellen Lockfile angelegt,
Jest, ts-jest und @types/jest daraus entfernt und Vitest/SWC hinzugefügt.
`npm install --package-lock-only --ignore-scripts --strict-peer-deps` löst
diesen vollständigen Kandidaten mit **0 Befunden** auf. Das belegt das
Entfallen der betroffenen Kette für diesen Kandidaten, verändert aber nicht
den wirklichen Projektbaum: Dort bleiben vorerst **20 moderate
Entwicklungsbefunde**, der produktive Audit bleibt bei **0**.

Nächster sinnvoller Schritt: Konfiguration und die genannten Testanpassungen
gemeinsam in den regulären Testweg übernehmen, CI unter Linux prüfen,
Typprüfung ausdrücklich beibehalten, anschließend Jest entfernen und den
tatsächlichen Workspace-Audit erneut bestätigen. TypeScript 7 bleibt auch
danach durch die Linter-Peer-Grenze blockiert. Prisma bleibt auf 7.10.1.

### Abschlussnachweise des lokalen Umsetzungsstands

- Frische Installation aller Workspace-Manifeste mit dem finalen Lockfile,
  npm 12.2.0, `npm ci --ignore-scripts --strict-peer-deps`: erfolgreich.
- Regulärer API-/Web-Produktionsbuild erfolgreich; API-/Web-Lint ohne Fehler
  oder Warnungen. Die zwei A11y-Regressionstests bestehen.
- Regulärer Jest-Testweg: 309 Unit- und 153 API-Tests erfolgreich.
- Browserprüfung: alle 57 Abläufe erfolgreich, ohne Wiederholungen oder
  übersprungene Tests. Geräteanlage, Rack-Kontext, Touch-Auswahl, Kontoschutz,
  Darkmodus und verschiedene Bildschirmbreiten sind darunter.
- Migrationen auf der separaten Testdatenbank und Schemaabgleich erfolgreich.
  CI-/Release-YAML und bestehende Release-Metadaten validiert.
- Der eigens angelegte PostgreSQL-Testcontainer einschließlich seines
  anonymen Volumes ist nach den Tests entfernt. Kein Commit, Push,
  Image-Release oder Update auf dem NAS ist Bestandteil dieses lokalen Stands.

## Reguläre Vitest-Umstellung (Fortsetzung am 2026-10-20)

Der erfolgreiche Pilot ist jetzt in den tatsächlichen Testweg übernommen.
Jest, ts-jest und @types/jest sind aus dem API-Manifest entfernt. Der reale
Lockfile-Baum enthält auch `sprintf-js` nicht mehr. **Produktiver und
vollständiger Projekt-Audit: jeweils 0 Befunde, Exit 0.** Der bisherige
Ausnahmestand mit 20 moderaten Entwicklungsbefunden ist damit erledigt.

### Konfiguration und erhaltene Prüfungen

- `apps/api/vitest.config.mjs` startet ausschließlich die 34 Unit-Testdateien.
  `vitest.e2e.config.mjs` übernimmt die gemeinsamen Einstellungen und ersetzt
  die Dateiauswahl durch die sieben API-Testdateien. Die alten Jest-
  Konfigurationen und der erforderliche experimentelle Node-Aufruf entfallen.
- Beide regulären Testbefehle starten zuerst `npm run typecheck` im API-
  Workspace. `tsconfig.json` enthält ausdrücklich Node-/Vitest-Typen und
  sämtliche API-, Prisma- sowie Unit-/API-Testquellen. Der Produktionsbuild
  schließt Testdateien weiter aus. SWC erhält Legacy-Decorators und
  `decoratorMetadata`; es ersetzt keine Typprüfung.
- Die zehn Testdateien mit Jest-Aufrufen verwenden nun `vi`. SSO-Hoisting,
  asynchrone SNMP-Modul-Mocks und der gemeinsame Default-/Namespace-HTTP-Mock
  übernehmen die geprüften Pilotanpassungen. Assertions, Timer und Fälle
  bleiben erhalten. Keine Tests sind entfernt, übersprungen oder exklusiv
  ausgewählt. Die übrigen Testdateien benötigen keine Quelltextänderung.
- Die bisherigen Standardgrenzen von fünf Sekunden für Tests und Hooks
  bleiben erhalten; vorhandene ausdrückliche Ausnahmen für aufwendige
  API-Fixtures bleiben im jeweiligen Test. Testdateien laufen nacheinander,
  Hook-Reihenfolge ist `list`, Mocks werden zwischen Tests geleert.
- Vite 8.3.4 und YAML 2.9.1 sind zusätzlich im Root als gemeinsam benötigte
  Web-/Testwerkzeuge angegeben. Das behebt die tatsächlich aufgetretene
  Workspace-Auflösung: Ein hoisted `@vitest/mocker` konnte ein nur im API-
  Workspace liegendes Vite nicht laden. `npm ls --all` ist fehlerfrei.
- Das Postinstall-Skript von @swc/core 1.16.18 bleibt ausdrücklich gesperrt.
  Sein dynamischer WASM-Nachinstallationspfad ist nicht erforderlich: Die
  passenden nativen Pakete kommen aus dem Lockfile. Die tatsächliche
  Kompilierung wurde unter Windows und Linux/AMD64 geprüft. Kein pauschales
  Freigeben neuer Installationsskripte, kein ungeprüfter WASM-Nachdownload.
- V8-Coverage ist mit @vitest/coverage-v8 5.0.5 verfügbar und im vollständigen
  Unit-Lauf geprüft. Aufruf: `npm run test:unit --workspace apps/api -- --coverage`.
  Der Bericht umfasst ausdrücklich die produktiven `src/**/*.ts` und
  schließt Testdateien aus. Eine prozentuale Gleichheit zu einem früheren
  Jest-Bericht wird nicht behauptet; ein solcher Vergleich liegt nicht vor.

### CI und Release-Prüfung

CI verwendet die normalen Vitest-Befehle einschließlich vorgeschalteter
Typprüfung. Die Release-Prüfung führt nun zusätzlich Unit-Tests und API-/Web-
Lint aus. Beide Workflows prüfen den vollständigen Audit mit
`npm audit --audit-level=moderate`; der bestehende produktive Audit bleibt
in der CI ebenfalls erhalten. Neue Entwicklungsbefunde werden damit nicht
mehr als dauerhafte Ausnahme mitgeführt. Workflow-YAML und bestehende
Release-Metadaten sind lokal validiert. Ein GitHub-Workflow wurde für diesen
noch uncommitteten Stand nicht gestartet.

### Nachweise

- Windows/Node 24.16.0: 309 Unit- und 153 API-Tests mit separater Typprüfung
  erfolgreich; Unit-Coverage sowie API-/Web-Produktionsbuild erfolgreich.
- Linux/AMD64 mit Node 24.22.0 und npm 12.2.0: frisches
  `npm ci --strict-peer-deps`, Prisma-Generierung und Migrationen auf einer
  eigenen PostgreSQL-Datenbank; 309 Unit- und 153 API-Tests, Typprüfung,
  API-/Web-Lint, beide A11y-Regressionstests, Unit-Coverage, vollständiger
  Audit und Produktionsbuild erfolgreich. Die Unit-Tests laufen dabei auch
  ohne Datenbank-URL oder Anmeldeschlüssel in der Umgebung.
- Der Linux-Lauf verwendet die tatsächliche Projektkonfiguration und
  Quellen, keine erneut angepasste Pilotkopie. Keine Tests gelockert und
  keine Peer-Fehler ignoriert. ARM64 und das NAS sind damit nicht zusätzlich
  geprüft; Installation und Release bleiben getrennte Schritte.
- Abschließende Browserprüfung mit dem nach der Umstellung gebauten Stand:
  **57/57 erfolgreich**, ohne Wiederholungen oder übersprungene Abläufe.
  Im Produktionsbuild liegen keine Testdateien. Die eigenen Testcontainer,
  ihr Datenbankvolume, das Testnetz und das temporäre Linux-Testimage sind
  nach Abschluss entfernt. Kein Commit, Push oder Release veröffentlicht.

Die frühere Empfehlung „Vitest als eigenen Schritt übernehmen“ ist hiermit
umgesetzt. TypeScript 7 bleibt durch die Peer-Grenze von typescript-eslint
blockiert, Prisma bleibt auf der stabilen Version 7.10.1.

## Historische Prüfstände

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

Historischer Prüfstand: 2026-10-15 (v1.69.0). Die folgenden Abschnitte
dokumentieren frühere Paketstände; maßgeblich ist die aktuelle Prüfung oben.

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
