export interface HostedSession {
  url: string;
  sessionId: string;
}

export async function resolveMakeSession(
  request: () => Promise<Response>,
  recover: () => Promise<HostedSession | null>,
): Promise<HostedSession> {
  let status: number | undefined;
  try {
    const response = await request();
    status = response.status;
    if (response.ok) {
      const data = await response.json();
      const url = data?.payment_page_url ?? data?.url;
      const sessionId = data?.session_id ?? data?.sessionId;
      if (data?.success !== false && typeof url === 'string' && typeof sessionId === 'string' && sessionId) {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' && ['checkout.stripe.com', 'buy.stripe.com'].includes(parsed.host)) {
          return { url, sessionId };
        }
      }
    }
  } catch {
    // Make can acknowledge with plain text, or disconnect after the store has linked the session.
  }
  const linked = await recover();
  if (linked) return linked;
  throw new Error(`Make checkout did not return a usable session (HTTP ${status ?? 'unavailable'})`);
}
