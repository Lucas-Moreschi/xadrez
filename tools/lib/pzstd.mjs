// Os arquivos do banco do Lichess são zstd em blocos independentes ("pzstd"): cada bloco vem precedido
// de um cabeçalho de 12 bytes dizendo o tamanho dele. Aqui o arquivo é lido da internet e descompactado
// bloco a bloco, sem nunca ir para o disco.
import { zstdDecompressSync } from 'node:zlib';

const SKIPPABLE_MAGIC = 0x184d2a50;

/**
 * Linhas de texto de um arquivo .zst remoto.
 * `state.bytes` vai sendo atualizado com o total de bytes compactados já lidos; para parar, dê `break` no laço.
 */
export async function* remoteLines(url, state = { bytes: 0 }) {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} em ${url}`);
  const reader = response.body.getReader();
  let chunks = [];
  let buffered = 0;
  let ended = false;

  // junta os pedaços recebidos até ter `size` bytes
  const take = async (size) => {
    while (buffered < size && !ended) {
      const { value, done } = await reader.read();
      if (done) ended = true;
      else {
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        buffered += value.byteLength;
        state.bytes += value.byteLength;
      }
    }
    if (buffered < size) return null;
    const all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
    const head = all.subarray(0, size);
    const rest = all.subarray(size);
    chunks = rest.length ? [rest] : [];
    buffered = rest.length;
    return head;
  };

  let tail = '';
  try {
    for (;;) {
      const header = await take(12);
      if (!header) break;
      if (header.readUInt32LE(0) !== SKIPPABLE_MAGIC) throw new Error('formato inesperado: bloco sem cabeçalho de tamanho');
      const frame = await take(header.readUInt32LE(8));
      if (!frame) break; // arquivo cortado no meio de um bloco
      const text = tail + zstdDecompressSync(frame).toString('utf8');
      const lines = text.split('\n');
      tail = lines.pop() ?? '';
      for (const line of lines) yield line;
    }
    if (tail) yield tail;
  } finally {
    controller.abort();
  }
}
