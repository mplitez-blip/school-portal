const DEFAULT_FAVICON_HREF = '/favicon.svg';
let activeRequestId = 0;

function getOrCreateLink(id: string, rel: string): HTMLLinkElement {
  let link = document.getElementById(id) as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.id = id;
    link.rel = rel;
    document.head.append(link);
  }
  return link;
}

function setIconHref(href: string, type?: string): void {
  const iconLink = getOrCreateLink('site-favicon', 'icon');
  iconLink.href = href;
  if (type) {
    iconLink.type = type;
  } else {
    iconLink.removeAttribute('type');
  }

  const appleLink = getOrCreateLink('site-apple-touch-icon', 'apple-touch-icon');
  appleLink.href = href;
}

/**
 * Derive a crisp square 64x64 favicon from the uploaded school logo (or restore default SVG).
 */
export function syncFaviconFromLogo(resolvedLogoUrl: string | null): void {
  activeRequestId += 1;
  const reqId = activeRequestId;

  if (!resolvedLogoUrl) {
    setIconHref(DEFAULT_FAVICON_HREF, 'image/svg+xml');
    return;
  }

  // Immediately point to the uploaded logo while generating a centered square PNG
  setIconHref(resolvedLogoUrl);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = () => {
    if (reqId !== activeRequestId) return;
    try {
      const size = 64;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx || img.naturalWidth <= 0 || img.naturalHeight <= 0) return;

      const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
      const drawW = img.naturalWidth * scale;
      const drawH = img.naturalHeight * scale;
      const dx = (size - drawW) / 2;
      const dy = (size - drawH) / 2;

      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, dx, dy, drawW, drawH);

      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl.startsWith('data:image/png')) {
        setIconHref(dataUrl, 'image/png');
      }
    } catch {
      // Keep direct resolvedLogoUrl fallback if canvas export is unavailable
    }
  };
  img.src = resolvedLogoUrl;
}
