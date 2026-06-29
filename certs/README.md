# TLS-Zertifikate (HTTPS, internes LAN)

Dieses Verzeichnis nimmt das selbstsignierte Server-Zertifikat fuer den
HTTPS-Betrieb der Oberflaeche auf. Es wird **nicht** mit ins Git eingecheckt
(siehe `.gitignore`) – nur diese Anleitung.

> HTTPS ist **opt-in**. Der Standard-Build laeuft weiter ueber HTTP auf `:80`.
> Aktivierung beschrieben in [`apps/web/nginx.https.conf`](../apps/web/nginx.https.conf).

## Zertifikat erzeugen

Auf einem Rechner mit `openssl` (NAS-Hostname und -IP anpassen):

```bash
openssl req -x509 -nodes -days 825 \
  -newkey rsa:2048 \
  -keyout server.key \
  -out server.crt \
  -subj "/CN=nas.local" \
  -addext "subjectAltName=DNS:nas.local,IP:192.168.0.10"
```

Ergebnis: `server.crt` und `server.key` in genau diesem Verzeichnis ablegen.
Gueltigkeit 825 Tage (Maximum, das aktuelle Browser fuer Server-Zertifikate
akzeptieren).

## Auf den Clients vertrauen

Damit der Browser keine Warnung zeigt, das Zertifikat (bzw. eine eigene CA) auf
den zugreifenden Rechnern als vertrauenswuerdig importieren:

- **Windows:** `server.crt` → Rechtsklick → *Zertifikat installieren* →
  *Lokaler Computer* → *Vertrauenswuerdige Stammzertifizierungsstellen*.
- **macOS:** in die Schluesselbund-Verwaltung importieren und auf *Immer
  vertrauen* setzen.

## Schutz

`server.key` ist ein Geheimnis – Dateirechte restriktiv halten und nicht
weitergeben. Bei Verlust/Kompromittierung neu erzeugen und auf den Clients
erneut verteilen.
