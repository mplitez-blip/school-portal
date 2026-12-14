interface WebWorkerEnv {
  API: {
    fetch: (request: Request) => Promise<Response>;
  };
  ASSETS: {
    fetch: (request: Request) => Promise<Response>;
  };
}

export default {
  async fetch(request: Request, env: WebWorkerEnv): Promise<Response> {
    const url = new URL(request.url);

    // Serve favicon dynamically derived from the uploaded school logo (falls back to default SVG)
    if (
      (url.pathname === '/favicon' || url.pathname === '/favicon.ico') &&
      (request.method === 'GET' || request.method === 'HEAD')
    ) {
      const upstream = await env.API.fetch(
        new Request(`https://school-portal-api.internal/api/logo${url.search}`, {
          method: request.method,
        })
      );

      if (upstream.ok) {
        const headers = new Headers(upstream.headers);
        headers.delete('set-cookie');
        headers.set(
          'Cache-Control',
          url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=300, must-revalidate'
        );
        return new Response(request.method === 'HEAD' ? null : upstream.body, {
          status: upstream.status,
          statusText: upstream.statusText,
          headers,
        });
      }

      const fallbackUrl = new URL('/favicon.svg', request.url);
      return env.ASSETS.fetch(new Request(fallbackUrl.toString(), { method: request.method }));
    }

    // Clean vanity download links on the main portal domain: /download/<title-slug>
    if (url.pathname.startsWith('/download/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const slug = url.pathname.slice('/download/'.length).replace(/\/+$/, '');
      if (!slug) {
        return new Response('Missing file slug.', { status: 404 });
      }

      const upstream = await env.API.fetch(
        new Request(`https://school-portal-api.internal/download/${encodeURIComponent(decodeURIComponent(slug))}`, {
          method: request.method,
        })
      );

      const headers = new Headers(upstream.headers);
      headers.delete('set-cookie');
      return new Response(request.method === 'HEAD' ? null : upstream.body, {
        status: upstream.status,
        statusText: upstream.statusText,
        headers,
      });
    }

    return env.ASSETS.fetch(request);
  },
};
