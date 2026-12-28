import { maxBodyBytes, snapshotSchema } from './validation';

export async function parseWrite(request: Request) {
  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return { error: 415 } as const;
  if (!request.body) return { error: 400 } as const;
  if (Number(request.headers.get('content-length')) > maxBodyBytes) {
    return { error: 413 } as const;
  }

  // Bound chunked requests too. Do not assume Content-Length is available.
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let length = 0;
  let json = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBodyBytes) {
        await reader.cancel();
        return { error: 413 } as const;
      }
      json += decoder.decode(value, { stream: true });
    }
    const parsed = snapshotSchema.safeParse(JSON.parse(json + decoder.decode()));
    if (parsed.success) return { snapshot: parsed.data } as const;
  } catch {
    // Invalid UTF-8, truncated input and malformed JSON are all bad requests.
  } finally {
    reader.releaseLock();
  }
  return { error: 400 } as const;
}
