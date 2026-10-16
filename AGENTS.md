# Arbeitsablauf für dieses Projekt

## Commit, Push und installierbares Update

Wenn der Benutzer „Commit und Push“ beauftragt, gehört dazu auch die
Veröffentlichung eines über den Anwendungs-Updater installierbaren Releases.
Ein Push auf `main` allein schließt diesen Auftrag nicht ab.

1. Änderungen mit den passenden Prüfungen absichern. Bestehende Dateien oder
   unbeteiligte Änderungen des Benutzers nicht in den Commit aufnehmen.
2. Eine neue, noch nicht veröffentlichte Projektversion verwenden. Paketdateien,
   Lockfile, Anzeigeversion, Container-Station-Vorlage und Release-Notizen
   konsistent halten; `npm run release:validate` ausführen.
3. Commit und Push auf den vorgesehenen Branch durchführen. Für ein Release
   muss der geprüfte Stand auf `main` liegen.
4. Den dazugehörigen Versionstag `vX.Y.Z` erstellen und pushen. Bereits
   veröffentlichte Tags oder Images nicht überschreiben. Der bestehende
   Workflow `.github/workflows/release.yml` baut und veröffentlicht API-, Web-
   und Updater-Images für AMD64/ARM64 sowie das Release-Paket mit Image-Digests.
5. CI und Release-Workflow bis zum Ergebnis prüfen. Bei Fehlern die Ursache
   beheben; einen lediglich gestarteten Build nicht als verfügbares Update
   melden. Das veröffentlichte Release und seine benötigten Assets prüfen.
6. Im Abschluss Commit, Version und Release-Status nennen. Nicht mehr benötigte,
   selbst angelegte Testcontainer samt temporären Volumes entfernen.

Die Installation auf dem Server erfolgt durch den Benutzer über den Updater;
Commit und Push beauftragen keine selbstständige Installation auf dem NAS.
