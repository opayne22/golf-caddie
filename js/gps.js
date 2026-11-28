// Follows the phone's GPS. Reports { status, pos:[lat,lon], accM } to a callback.
// status: 'waiting' | 'ok' | 'denied' | 'unavailable'

let watchId = null;

export function startGps(onChange) {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    onChange({ status: 'unavailable', pos: null, accM: null });
    return;
  }
  if (watchId != null) return;
  onChange({ status: 'waiting', pos: null, accM: null });
  watchId = navigator.geolocation.watchPosition(
    (p) => onChange({ status: 'ok', pos: [p.coords.latitude, p.coords.longitude], accM: p.coords.accuracy, at: p.timestamp }),
    (err) => {
      // 1 = permission denied, 2 = no fix, 3 = timeout (keep waiting; the watch keeps trying)
      if (err.code === 1) { stopGps(); onChange({ status: 'denied', pos: null, accM: null }); }
      else if (err.code === 2) onChange({ status: 'unavailable', pos: null, accM: null });
    },
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 },
  );
}

export function stopGps() {
  if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

/** One-off location for "Courses near me". Resolves [lat, lon] or rejects with a plain-words message. */
export function locateOnce() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser can’t share your location.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve([p.coords.latitude, p.coords.longitude]),
      (err) => reject(new Error(err.code === 1
        ? 'Location is off for this app. Turn it on in Settings › Privacy › Location Services › Safari Websites.'
        : 'Couldn’t find your location. Try again, or search by name.')),
      { enableHighAccuracy: false, maximumAge: 60000, timeout: 15000 },
    );
  });
}
