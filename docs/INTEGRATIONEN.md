# MFA, SSO und externe Abgleiche

## Authenticator und Wiederherstellung

Unter Einstellungen → Mein Konto → MFA das aktuelle Passwort eingeben,
QR-Code mit einer Authenticator-App einlesen und den sechsstelligen Code
bestätigen. Danach die einmaligen Wiederherstellungscodes herunterladen und
aufbewahren. Das Login verlangt bei aktivierter MFA Passwort und Code.
Ein erfolgreich verwendeter Code lässt sich nicht erneut verwenden.
Deaktivierung benötigt Passwort und einen gültigen Code; bestehende
Refresh-Sitzungen werden dabei widerrufen.

`NV_SECRET_KEY` verschlüsselt MFA- und SNMP-Geheimnisse und gehört in die
geschützte Systemsicherung. Ein Verlust des Schlüssels verhindert die
Entschlüsselung vorhandener Geheimnisse.

## Unternehmenslogin

OpenID Connect ist optional. Der Betrieb setzt in `.env`:

| Variable | Inhalt |
|---|---|
| `OIDC_ISSUER` | HTTPS-Issuer des vorhandenen Anbieters |
| `OIDC_CLIENT_ID` | Registrierte Client-ID |
| `OIDC_CLIENT_SECRET` | Falls vom Anbieter benötigt: Client-Geheimnis |
| `OIDC_REDIRECT_URI` | `https://<Web-Adresse>/api/auth/sso/callback` |
| `OIDC_MFA_ACR` | Bestätigter ACR-Wert des Anbieters für MFA-Konten |
| `WEB_ORIGIN` | Web-Adresse; ohne Angabe wird die Callback-Origin verwendet |

Dieselben Variablen sind im Produktions-Compose durchgereicht. Im
Container-Station-Beispiel werden sie direkt am API-Dienst eingetragen.
Die Redirect-Adresse beim Anbieter exakt registrieren. Anmeldung benutzt
PKCE, Nonce, einmaligen State und eine Browserzuordnung. Es entstehen keine
Konten durch eine bloß übereinstimmende E-Mail-Adresse.

Ein Administrator ordnet unter Einstellungen → Integrationen die beim
Anbieter bestätigte Subject-ID einem vorhandenen Konto zu. Rollen und
Mandanten bleiben in der Netzwerkverwaltung. Ein Konto mit lokaler MFA
benötigt auch beim SSO-Login den konfigurierten MFA-Nachweis; andernfalls
Passwort und Authenticator benutzen. Ohne Konfiguration erscheint kein
Unternehmenslogin. Ein realer Anbietertest benötigt dessen konkrete Angaben.

## Monitoring, DHCP und DNS

Unter Einstellungen → Integrationen eine Quelle anlegen und deren
Datenhoheit ausdrücklich festlegen: Gerätename, IP-Adresse oder nur lesen.
Quellen lassen sich später bearbeiten und löschen. Der gemeinsame Adapter
verarbeitet bereits zugeordnete Geräte über einen authentifizierten
JSON-Abgleich. Vorhandene Systeme liefern dazu ihre Daten in diesem Format:

```json
[
  {
    "deviceId": 12,
    "expectedUpdatedAt": "2026-10-09T10:00:00.000Z",
    "ipAddress": "192.168.1.20"
  }
]
```

IDs und Versionen liefert `GET /api/devices` im aktiven Mandanten.
Mit einer angemeldeten Administrator-Sitzung und `X-Tenant-Id`:

- `POST /api/resources/integrations/<Quellen-ID>/preview` mit `{ "rows": [...] }`:
  Änderungen und Konflikte prüfen; keine Bestandsänderung.
- `POST /api/resources/integrations/<Quellen-ID>/apply` mit demselben Inhalt:
  Version, Mandant, Feldhoheit und IP-Konflikte erneut prüfen und den gesamten
  Abgleich atomar übernehmen.

Bis zu 500 Geräte pro Abgleich; ein Gerät darf nur einmal vorkommen.
Unbekannte Felder, fremde Geräte, veraltete Versionen und belegte oder
reservierte IPs brechen den Vorgang ab. Vorschau und Ausführung benutzen
dieselben Abgleichregeln. Ein Anbieteradapter übersetzt das jeweilige
Monitoring-/DHCP-/DNS-Format in dieses Format. Automatischer Abruf und
anbieterbezogene Zugangsdaten werden erst mit einem konkret benannten
System eingerichtet; die Anwendung speichert dafür keine erfundenen
Zugangsdaten und aktiviert keinen ungeprüften Hintergrundabgleich.
