# Audit, Integrationen, Aufgaben und Berechtigungen

Umsetzungspaket vom 19.10.2026. Die Funktionen werden erst mit der Veröffentlichung
und Installation eines neuen Releases auf dem Server verfügbar.

## Patchfeld-Historie

Einzelne Änderungen an Patchfeld-Ports stehen im Verlauf ihres Patchfelds.
Port-ID und Portnummer bleiben im Eintrag erhalten. Die Datenmigration kennzeichnet
alte Einträge nur dann als historische Portänderung, wenn deren Feldkombination
eindeutig ist. Sie erfindet keine Elternzuordnung: Bei gelöschten Ports oder
mehrdeutigen alten Datensätzen bleibt die damalige Information bestehen.

## Eigene Update-Quelle

Unter **Einstellungen → Updates → Update-Quelle ändern** kann ein Administrator
zwischen offizieller Quelle und eigenem GitHub-Repository wechseln. Registry
und Image-Namensraum müssen zu dessen Release gehören. **Quelle und Release
prüfen** prüft die Erreichbarkeit und das Release-Paket; Speichern verlangt
das aktuelle Kontopasswort. Nach jeder Änderung an den Eingaben ist eine neue
Prüfung nötig. Gleichzeitige Änderungen werden über einen Fingerabdruck erkannt.

Das eigene Repository muss den vorhandenen Releasevertrag erfüllen:
Versions-Tags, Deployment-Paket, Digest-Datei und API-, Web- sowie Updater-Image.
Herkunftsprüfungen beziehen sich auf das gewählte Repository. Die Digest-Prüfung
bleibt auch bei ausdrücklich abgeschalteten Attestierungen aktiv.

Der GitHub-Token wird mit dem vorhandenen `NV_SECRET_KEY` verschlüsselt in
`.update-source.json` im Installationsverzeichnis gespeichert. Er wird nie
zurückgeliefert. Datei und Verschlüsselungsschlüssel gehören zur
Installationssicherung; die Mandantensicherung enthält sie nicht. Leere
Tokenfelder behalten einen passenden hinterlegten Token; die Checkbox entfernt
ihn ausdrücklich. Für private Container muss die Docker-Anmeldung weiterhin
auf dem Server eingerichtet sein. Änderungen an der Quelle aktualisieren
zunächst die Quellkonfiguration; das nächste bestätigte Update übernimmt die
passenden Deployment-Einstellungen. Ein Container-Rollback verwendet die
vorherige Image-Quelle. Ein Datenbank-Restore bleibt ein eigener Betriebsschritt.

## Konfiguration per SSH

Auf der Netzwerkgeräteseite **Per SSH importieren** wählen. Ein Administrator
hinterlegt Benutzer, Port, Passwort oder privaten Schlüssel sowie den unabhängig
geprüften SHA256-Fingerabdruck des SSH-Hostschlüssels. Neue oder abweichende
Hostschlüssel werden abgewiesen. Leere Zugangsfelder behalten vorhandene
Zugangsdaten. Nur einen Gerätezugang mit Leserechten verwenden.

Der Befehl ist fest vorgegeben: `show running-config`, optional für passende
Ubiquiti-/UniFi-Legacy-Geräte `cat /tmp/running.cfg`. Es gibt keine frei
eingebbaren SSH-Befehle. Der Host stammt ausschließlich aus der Management-IPv4
des gewählten Netzwerkgeräts. Abrufe sind zeitlich und auf 1 MB begrenzt;
Seitenunterbrechungen oder nicht interpretierbare Ausgaben verhindern den Import.

Nach dem Abruf folgen die bestehende Vorschau, explizite Portzuordnung und
bestätigte Übernahme. Der verschlüsselte Abruf gehört zu Benutzer, Mandant und
Zielgerät und gilt höchstens sieben Tage. Er ist kein Bestandteil einer
Mandantensicherung. Das Löschen eines Netzwerkgeräts entfernt seinen SSH-Zugang
und seine Abrufe.

Cisco IOS/IOS-XE, Aruba AOS-S/AOS-CX, LANCOM LCOS SX und Sophos-Switch-CLI
verwenden die vorhandenen Parser. Ubiquiti wertet nur ausdrücklich vorhandene
PVID-, VLAN-Mitgliedschafts- und Egress-Tagging-Angaben aus. Gerätefamilien und
Firmwarestände unterscheiden sich; der konkrete Export muss dazu passen.
Sophos-XG/XGS-Firewalls werden weiterhin über `Entities.xml` importiert.

## Monitoring

Unter **Einstellungen → Integrationen → Monitoring verbinden** stehen vier
Leseadapter zur Verfügung:

| System | Basis-URL | Anmeldung / Daten |
|---|---|---|
| PRTG | Installationsbasis | API-Token, Geräte-Tabelle |
| Zabbix | Installationsbasis | API-Token, `host.get` samt Schnittstellen |
| Checkmk | vollständige REST-API-Basis einschließlich Site und API-Version | Automation-Benutzer und Secret, Hostkonfiguration |
| LibreNMS | Installationsbasis | API-Token, Geräte-Liste |

Die API-Version von Checkmk entsprechend der installierten Version angeben,
beispielsweise `/site/check_mk/api/v1/` oder `/site/check_mk/api/1.0/`.
HTTPS-Zertifikate werden geprüft. Eigene CA-Zertifikate können verschlüsselt
hinterlegt werden. HTTP muss ausdrücklich freigeschaltet werden; dabei werden
Zugangsdaten unverschlüsselt übertragen. Weiterleitungen und lokale
Loopback-/Link-Local-Ziele werden abgewiesen, die geprüfte IPv4 wird für den
Abruf festgehalten. Die Anwendung führt keine Änderungen im Monitoring-System aus.

**Hosts lesend abrufen** liefert höchstens 500 Hosts. Eindeutige IP-/Namensfunde
werden vorgeschlagen; mehrdeutige Funde müssen manuell zugeordnet oder ausgelassen
werden. Es werden keine Geräte automatisch angelegt. **Vorschau prüfen** zeigt
die tatsächlichen Änderungen. Erst **Geprüfte Zuordnung übernehmen** speichert
sie. Standardmäßig besitzt die Quelle keine schreibbaren Inventarfelder.
Optional kann sie Name und/oder IP-Adresse übernehmen; IP-Konflikte und veraltete
Vorschauen verhindern die Übernahme. Ein Abruf ist höchstens sieben Tage gültig.

Beobachtungen stehen mit Quelle und Abrufzeit an zugeordneten End- und
Netzwerkgeräten. Nach 24 Stunden erscheint ein Altershinweis. Ein aktivierter
Zabbix-Host oder eine Checkmk-Hostkonfiguration ist kein gemessener Linkstatus.
Der dokumentierte Lebenszyklus eines Geräts bleibt unverändert. Es gibt in
diesem Paket keine automatische periodische Synchronisation.

Quellmetadaten gehören zur Mandantensicherung; Tokens, CAs, Abrufe und
Beobachtungen nicht. Nach Wiederherstellung Zugang neu hinterlegen und Hosts
erneut prüfen/zuordnen. Das Löschen einer Quelle entfernt ihre Zugangsdaten
und Beobachtungen, lässt Inventarobjekte aber bestehen.

## DHCP und DNS

Unter **Einstellungen → Integrationen → DHCP und DNS – Dateien** eine Datei
bis 1 MB öffnen oder Text einfügen. Pro Import sind 1 bis 500 Einträge möglich.

| Format | Übernommene Angaben |
|---|---|
| CSV | `ipAddress,hostname,macAddress,description`; Windows-DHCP-Aliase `IPAddress,Name,ClientId,Description` |
| BIND | explizite IPv4-A-Einträge, absolute Namen oder relative Namen mit `$ORIGIN` |
| ISC DHCP | statische `host`-Blöcke mit genau einer `fixed-address` und `hardware ethernet` |

Includes und Generatoren werden nicht ausgeführt. IPv6, CNAME-Auflösung,
dynamische Leases, DHCP-Pools und Serveroptionen sind nicht Teil dieses Imports.
Client-IDs werden nur übernommen, wenn sie eine normale Ethernet-MAC darstellen.

Die Vorschau zeigt **Neu**, **Ändern**, **Beibehalten** oder **Konflikt**.
Vorhandene Reservierungen werden nur bei ausdrücklich gewählter Aktualisierung
geändert. Adressen vorhandener Geräte oder andere widersprüchliche Zuordnungen
blockieren die gesamte Übernahme. Es wird nichts automatisch gelöscht.
MAC-Adressen können auch im IPAM-Reservierungsdialog gepflegt werden.

Der Export berücksichtigt Reservierungen und dokumentierte End-/Netzwerk- und
Rackgeräte. Konfliktadressen sowie für das Ziel unvollständige Einträge werden
ausgelassen und gezählt. CSV schützt Tabellenzellen vor Formelausführung.
DNS-/DHCP-Ausgaben sind zu prüfende Konfigurationsausschnitte und werden nicht
auf einem Server installiert.

## Kommentare und Aufgaben

An Ports, Geräten und Patchplänen sowie weiteren unterstützten Detailobjekten
steht **Kommentare und Aufgaben**. Kommentare enthalten Autor und Zeitpunkt;
andere Autoren dürfen sie nur als Administrator verändern. Aufgaben haben
Titel, Beschreibung, Status, optionale zuständige Person und Fälligkeit.
Die Person benötigt Zugriff auf den Mandanten. Parallele Bearbeitungen werden
anhand der Version erkannt. Erledigte Aufgaben bleiben sichtbar.

Kommentare und Aufgaben werden mit dem Objekt gesichert. Bei Wiederherstellung
werden Kontoverweise entfernt; der Autorname bleibt als historische Information
erhalten. Aufgaben sind dann zunächst nicht zugewiesen. Selbstauskunft und
Kontenanonymisierung berücksichtigen die neuen Autoren- und Freigabedaten.

## Optionaler Freigabe-Workflow

**Einstellungen → Freigaben** aktiviert ihn durch einen Administrator mit
erneuter Passwortbestätigung **je Mandant**. Standard ist aus. Er gilt für alle
schreibenden Dokumentationsendpunkte, einschließlich Sammelaktionen, Importen,
Dateien, Kabelzuordnungen und Kommentare/Aufgaben. Ein direkter API-Aufruf
umgeht die Prüfung nicht.

Beim Speichern erscheint **Änderung zur Freigabe einreichen**. Die Änderung
wird zunächst nicht ausgeführt. Begründung angeben und unter **Freigaben**
prüfen lassen. Ein anderer Administrator genehmigt oder lehnt mit Begründung ab.
Eigene Anträge können nicht selbst genehmigt werden. Eine genehmigte Änderung
muss anschließend ausdrücklich ausgeführt werden. Dabei gelten die aktuellen
Berechtigungen des Ausführenden; Standortgrenzen werden erneut geprüft.

Inhalt, Dateien und Dokumentationsrevision müssen zur Genehmigung passen.
Andere übernommene Änderungen machen offene Genehmigungen konservativ veraltet.
Bei fachlichen oder technischen Konflikten bleibt die Datenbank unverändert.
Erfolgreich übernommene Anträge können nicht erneut ausgeführt werden.
Mehrere Änderungen an voneinander unabhängigen Objekten benötigen nach einer
zwischenzeitlichen Übernahme gegebenenfalls eine neue Vorschau und Freigabe.

Antragseingaben liegen verschlüsselt vor. Nach sieben Tagen ist eine Freigabe
nicht mehr nutzbar; der stündliche Bereinigungslauf entfernt die Eingaben.
Nach Ausführung, Ablehnung oder Rückzug werden sie sofort entfernt. In der Prüfansicht stehen
maskierte Daten und Dateimetadaten; bei einzelnen Objekten auch bisherige Werte.
Für Konfigurations-, SSH-, Monitoring- und Adressimporte werden die tatsächlich
geplanten Änderungen aus einer neu geprüften Vorschau hinterlegt.
Administratoren können offene Antragsdateien zur Prüfung herunterladen. Diese
werden als Download ausgeliefert und nicht im Anwendungskontext ausgeführt.
Rohkonfigurationen und Secrets werden dort nicht offengelegt. Offene Anträge
werden nicht in Mandantensicherungen übernommen. Umschalten des Features
invalidiert offene Anträge. Ohne unabhängigen Administrator kann der Workflow
nicht zur Selbstgenehmigung genutzt werden; die Administration kann ihn mit
Passwortbestätigung wieder deaktivieren.

Reine Lese-/Vorschauabrufe, technische Beobachtungen, persönliche Ansichten,
Kontosicherheit, Benutzer-/Mandantenverwaltung, Update-Betrieb und Wiederherstellen
in einen neuen Mandanten bleiben eigene administrative bzw. lesende Abläufe.
Das Feature ersetzt keinen Wartungszugang und führt keine Updates auf dem NAS aus.

## Neue Rollen

| Rolle | Lesen | Ändern |
|---|---|---|
| Standortverwaltung | gesamte Dokumentation der zugewiesenen Mandanten | technische Bearbeitung zugewiesener Standorte |
| Auditor | Dokumentation und Änderungshistorie zugewiesener Mandanten | eigene Kontoverwaltung |
| Nur Export | eigene Exportansicht und eigene Kontoverwaltung | keine Dokumentationsbearbeitung |

Standorte werden unter **Einstellungen → Benutzer** zugewiesen und müssen zu
den ebenfalls zugewiesenen Mandanten gehören. Bestehende und neue Seiten einer
Kabelverbindung müssen im verwalteten Bereich liegen. Unzugeordnete Objekte,
das Entfernen der Standortzuordnung, mandantenweite VLAN-/Subnetz-/Typverwaltung
und administrative Löschaktionen bleiben Administratoren vorbehalten.
Änderungen an Rollen, Standorten oder Mandantenberechtigungen beenden alte
Sitzungen. Die API erzwingt die Rechte unabhängig von der Navigation.

## Technische Referenzen und Betriebsprüfung

Parser- und Ablaufprüfungen verwenden lokale Testdaten und simulierte Antworten.
Die Verbindung zu den tatsächlich eingesetzten Modell-/Firmware- und
Monitoring-Versionen muss mit einem Lesekonto im eigenen Netz geprüft werden.

- [ssh2](https://github.com/mscdex/ssh2)
- [PRTG HTTP API](https://www.paessler.com/manuals/prtg/http-api)
- [Zabbix host.get](https://www.zabbix.com/documentation/7.0/en/manual/api/reference/host/get)
- [Checkmk REST API](https://docs.checkmk.com/latest/en/rest_api.html)
- [LibreNMS API](https://docs.librenms.org/API/)
- [BIND-Zonendateien](https://bind9.readthedocs.io/en/v9.18.42/chapter3.html)
- [ISC DHCP-Konfiguration](https://kb.isc.org/docs/isc-dhcp-41-manual-pages-dhcpdconf)
