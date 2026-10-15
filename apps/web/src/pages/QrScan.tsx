import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import ReplayIcon from '@mui/icons-material/Replay';
import SearchIcon from '@mui/icons-material/Search';
import jsQR from 'jsqr';
import { PageHeader } from '../components/PageHeader';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/**
 * QR-Scan für Tablet/Handy: liest die in der App gedruckten QR-Etiketten
 * (absolute URLs auf Detailseiten) über die Gerätekamera und springt direkt
 * zum Objekt. Fremde QR-Inhalte werden angezeigt und können in die Suche
 * übernommen werden.
 *
 * Hinweis: getUserMedia setzt einen Secure Context voraus (HTTPS oder
 * localhost) – ohne HTTPS zeigt die Seite einen entsprechenden Hinweis.
 */
export function QrScan() {
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const cameraSupported = !!navigator.mediaDevices?.getUserMedia;
  const base = useQuery({ queryKey: ['label-base'], queryFn: async () => (await api.get<{ url: string }>('/search/label-base')).data });

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  // Gescannten Inhalt auswerten: eigene Etiketten-URLs -> direkt navigieren.
  const handleResult = useCallback(
    (text: string) => {
      stopStream();
      const origin = window.location.origin;
      const isOwnAbsoluteUrl = text.startsWith(`${origin}/`) || (!!base.data?.url && text.startsWith(base.data.url + '/'));
      const isSafeRelativePath = /^\/(?!\/)/.test(text) && !text.includes('\\');
      if (isOwnAbsoluteUrl || isSafeRelativePath) {
        try {
          const target = new URL(text, origin);
          if (target.origin === origin || target.origin === base.data?.url) {
            navigate(`${target.pathname}${target.search}${target.hash}`);
            return;
          }
        } catch {
          // Ungueltige oder fremde QR-Inhalte nur anzeigen, nie navigieren.
        }
      }
      setResult(text);
    },
    [navigate, stopStream, base.data],
  );

  const startScan = useCallback(async () => {
    setError(undefined);
    setResult(null);
    try {
      // Rückkamera bevorzugen (Tablet/Handy); am Desktop fällt der Browser
      // automatisch auf die vorhandene Kamera zurück.
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();
      setScanning(true);
    } catch (e) {
      if (e instanceof DOMException) {
        if (e.name === 'NotAllowedError' || e.name === 'SecurityError') {
          setError('Kamerazugriff wurde abgelehnt. Bitte in den Browser-Einstellungen erlauben.');
        } else if (e.name === 'NotFoundError') {
          setError('Es wurde keine Kamera gefunden.');
        } else if (e.name === 'NotReadableError') {
          setError('Die Kamera wird bereits von einer anderen Anwendung verwendet.');
        } else {
          setError('Kamera konnte nicht gestartet werden.');
        }
      } else {
        setError('Kamera konnte nicht gestartet werden.');
      }
    }
  }, []);

  // Scan-Schleife: Videobild regelmäßig auf ein Canvas zeichnen und mit jsQR dekodieren.
  useEffect(() => {
    if (!scanning) return undefined;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || !ctx || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height);
      if (code?.data) handleResult(code.data);
    }, 250);
    return () => window.clearInterval(timer);
  }, [scanning, handleResult]);

  // Kamera beim Verlassen der Seite freigeben.
  useEffect(() => stopStream, [stopStream]);

  return (
    <Box>
      <PageHeader
        title="QR-Scan"
        icon={<QrCodeScannerIcon />}
        subtitle="Gedruckte QR-Etiketten mit der Gerätekamera lesen und direkt zum Objekt springen"
      />

      <Card sx={{ maxWidth: 640 }}>
        <CardContent>
          {!cameraSupported ? (
            <Alert severity="warning">
              Der Kamerazugriff ist in diesem Kontext nicht verfügbar. QR-Scan setzt eine HTTPS-Verbindung voraus (siehe
              HTTPS-Option in der Installationsanleitung) – alternativ die Kamera-App des Geräts nutzen, die Etiketten
              enthalten normale Links.
            </Alert>
          ) : (
            <Stack spacing={2}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Ein in der App gedrucktes QR-Etikett (Gerät, Netzwerkgeräte, Datendose …) vor die Kamera halten – die
                passende Detailseite öffnet sich automatisch.
              </Typography>

              {error && (
                <Alert severity="error" role="alert" onClose={() => setError(undefined)}>
                  {error}
                </Alert>
              )}

              {result && (
                <Alert
                  severity="info"
                  role="status"
                  action={
                    <Button
                      size="small"
                      startIcon={<SearchIcon />}
                      onClick={() => navigate(`/search?q=${encodeURIComponent(result)}`)}
                    >
                      In Suche öffnen
                    </Button>
                  }
                >
                  Kein Etikett dieser Anwendung. Inhalt: <strong>{result}</strong>
                </Alert>
              )}

              <Box
                sx={{
                  position: 'relative',
                  borderRadius: 2,
                  overflow: 'hidden',
                  bgcolor: 'common.black',
                  aspectRatio: '4 / 3',
                  display: scanning ? 'block' : 'none',
                }}
              >
                {/* playsInline: iOS Safari darf das Video nicht in den Vollbildplayer reißen. */}
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  aria-label="Kamerabild"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                {/* Zielrahmen als Ausrichtungshilfe. */}
                <Box
                  sx={{
                    position: 'absolute',
                    inset: '15%',
                    border: '2px solid rgba(255,255,255,0.7)',
                    borderRadius: 2,
                    pointerEvents: 'none',
                  }}
                />
              </Box>

              {scanning ? (
                <Button color="inherit" onClick={stopStream}>
                  Scan beenden
                </Button>
              ) : (
                <Button
                  variant="contained"
                  startIcon={result || error ? <ReplayIcon /> : <QrCodeScannerIcon />}
                  onClick={startScan}
                >
                  {result || error ? 'Erneut scannen' : 'Scan starten'}
                </Button>
              )}
            </Stack>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}
