export type InstagramClickPlacement = 'profile_section' | 'footer' | 'social_rail' | 'widget';

export function notifyInstagramClick(placement: InstagramClickPlacement): void {
  if (typeof window === 'undefined') return;

  // Respect the visitor's explicit analytics choice. The Instagram link itself
  // always works; declining consent only suppresses the internal click alert.
  try {
    if (window.localStorage.getItem('cookieConsent') !== 'accepted') return;
  } catch {
    return;
  }

  const payload = JSON.stringify({
    placement,
    pathname: window.location.pathname,
  });

  if (typeof navigator.sendBeacon === 'function') {
    const queued = navigator.sendBeacon(
      '/api/notify-instagram-click',
      new Blob([payload], { type: 'application/json' }),
    );
    if (queued) return;
  }

  void fetch('/api/notify-instagram-click', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
    keepalive: true,
  }).catch(() => {
    // Analytics must never interrupt the outbound Instagram link.
  });
}
