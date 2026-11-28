# Home Screen setup: paste into index.html

## 1. Inside `<head>` (replace any existing viewport tag)

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1F5D3A">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<meta name="apple-mobile-web-app-title" content="Caddie">
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<link rel="icon" type="image/svg+xml" href="icons/icon.svg">
```

Status bar style `default` = dark text on a light bar, which fits the light paper theme.
Because of `viewport-fit=cover`, pad the top/bottom of the page with
`env(safe-area-inset-top)` / `env(safe-area-inset-bottom)` in CSS so nothing hides under the notch or home bar.

## 2. Just before `</body>`

```html
<script>
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW failed', err));
    });
  }
</script>
```

## Notes
- Service workers only run on `https://` or `localhost`. Over plain `http://<LAN-IP>` on the phone it won't register (the app still works, just not offline).
- After changing app files, bump `CACHE_VERSION` in `sw.js` (network-first means updates show anyway when online).
- Third-party calls (OpenStreetMap, Overpass, Open-Meteo, USGS, Esri, unpkg) are never cached.
