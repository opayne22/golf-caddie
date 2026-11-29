// Walk-your-putt: counts steps with the phone's motion sensor and turns them into feet.
// The step detector is a pure function you feed samples to, so it can be tested with made-up walking data.

export const DEFAULT_STRIDE_FT = 2.5; // a normal walking step for most adults; calibrate for accuracy

/**
 * Step detector. Feed it acceleration samples (m/s², including gravity) with a time in ms.
 * It removes gravity with a slow average, smooths the signal, and counts a step at each clear peak
 * (at least `minGapMs` apart, and only after the signal has dipped back down in between).
 */
export function createStepDetector({ threshold = 1.0, minGapMs = 300, onStep = () => {} } = {}) {
  let gravity = null, smooth = 0, armed = true, lastStep = -Infinity, steps = 0, lastT = null;
  return {
    feed(t, ax, ay, az) {
      const mag = Math.hypot(ax, ay, az);
      if (gravity == null) gravity = mag;
      const dt = lastT == null ? 16 : Math.min(200, Math.max(1, t - lastT));
      lastT = t;
      gravity += (mag - gravity) * Math.min(1, dt / 1000);  // ~1 s average
      smooth += (mag - gravity - smooth) * Math.min(1, dt / 60); // ~60 ms smoothing
      if (armed && smooth > threshold && t - lastStep >= minGapMs) {
        steps++; lastStep = t; armed = false; onStep(steps);
      } else if (!armed && smooth < threshold * 0.3) {
        armed = true;
      }
      return steps;
    },
    get steps() { return steps; },
    reset() { steps = 0; armed = true; lastStep = -Infinity; },
  };
}

/** Feet from steps, with an honest ± (about 5% of the distance, at least half a foot). */
export function stepsToFeet(steps, strideFt = DEFAULT_STRIDE_FT) {
  const ft = steps * strideFt;
  return { ft, plusMinus: Math.max(0.5, ft * 0.05) };
}

/** Stride from a calibration walk: you walked `steps` steps along a line you know is `feet` long. */
export function strideFromCalibration(steps, feet) {
  if (!(steps >= 4) || !(feet >= 5)) return null;
  const s = feet / steps;
  return s >= 1 && s <= 4.5 ? s : null; // outside this range something went wrong (missed or extra steps)
}

/**
 * Live motion sensor. Asks iPhone for "Motion & Orientation" permission (must be called from a tap).
 * Resolves to a stop() function, or rejects with a plain-words reason.
 */
export async function startMotion(onSample) {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') throw new Error('This device has no motion sensor. Count your steps by hand instead.');
  if (typeof DeviceMotionEvent.requestPermission === 'function') {
    let res;
    try { res = await DeviceMotionEvent.requestPermission(); } catch { res = 'denied'; }
    if (res !== 'granted') throw new Error('Motion access is off. Allow it when asked, or count your steps by hand.');
  }
  let got = false;
  const handler = (e) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    got = true;
    onSample(e.timeStamp || performance.now(), a.x, a.y, a.z);
  };
  window.addEventListener('devicemotion', handler);
  // Desktop browsers have the event but never fire it: tell the person after a moment.
  await new Promise((r) => setTimeout(r, 1200));
  if (!got) { window.removeEventListener('devicemotion', handler); throw new Error('No motion readings from this device. Count your steps by hand instead.'); }
  return () => window.removeEventListener('devicemotion', handler);
}
