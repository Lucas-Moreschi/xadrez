// Os arquivos da Cloudflare saem sempre inteiros, e o Safari do iPhone só toca áudio de quem entrega em pedaços.

/** O arquivo `response` cortado no pedaço que `range` pede ("bytes=0-1"). Pedido que não dá para entender leva o arquivo inteiro. */
export async function slice(response, range) {
  if (response.status !== 200) return response;
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (!asked || (!asked[1] && !asked[2])) return new Response(response.body, { status: 200, headers });
  const bytes = await response.arrayBuffer();
  const size = bytes.byteLength;
  // "-500" são os últimos 500 bytes
  const from = asked[1] ? Number(asked[1]) : Math.max(0, size - Number(asked[2]));
  const to = asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  if (from > to) {
    headers.set('Content-Range', `bytes */${size}`);
    headers.delete('Content-Length');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${from}-${to}/${size}`);
  headers.set('Content-Length', String(to - from + 1));
  return new Response(bytes.slice(from, to + 1), { status: 206, headers });
}
