export type SpecificationVideoSource =
  | { type: 'embed'; url: string; provider: 'youtube' | 'vimeo' }
  | { type: 'mp4'; url: string };

export function getSpecificationVideoSource(value?: string | null): SpecificationVideoSource | null {
  if (!value?.trim()) return null;

  try {
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;

    const host = url.hostname.toLowerCase();
    const isCompareMagHost = host === 'comparemag.com' || host === 'www.comparemag.com';
    if (
      isCompareMagHost &&
      url.pathname.startsWith('/api/product-images/') &&
      url.pathname.toLowerCase().endsWith('.mp4')
    ) {
      return { type: 'mp4', url: url.toString() };
    }

    const normalizedHost = host.replace(/^www\./, '');
    let id: string | undefined;

    if (normalizedHost === 'youtu.be') {
      id = url.pathname.split('/').filter(Boolean)[0];
    } else if (normalizedHost === 'youtube.com' || normalizedHost === 'youtube-nocookie.com' || normalizedHost === 'm.youtube.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      id = parts[0] === 'watch' ? url.searchParams.get('v') ?? undefined
        : ['embed', 'shorts', 'live'].includes(parts[0]) ? parts[1] : undefined;
    } else if (normalizedHost === 'vimeo.com' || normalizedHost === 'player.vimeo.com') {
      const parts = url.pathname.split('/').filter(Boolean);
      const idIndex = parts.findIndex((part) => /^\d+$/.test(part));
      id = idIndex >= 0 ? parts[idIndex] : undefined;
      const privacyHash = url.searchParams.get('h') || (idIndex >= 0 ? parts[idIndex + 1] : undefined);
      if (id) return {
        type: 'embed',
        provider: 'vimeo',
        url: `https://player.vimeo.com/video/${id}${privacyHash ? `?h=${encodeURIComponent(privacyHash)}` : ''}`,
      };
    }

    return id && /^[\w-]{11}$/.test(id)
      ? { type: 'embed', provider: 'youtube', url: `https://www.youtube-nocookie.com/embed/${id}` }
      : null;
  } catch {
    return null;
  }
}
