/**
 * v2 P7c-2 — a picked file as a multipart part. React Native's FormData takes {uri, name, type}; the web harness
 * (filePart.web.ts) turns the uri into a Blob instead. The server re-checks the real type from the bytes anyway.
 */
export async function filePart(uri: string, name: string, type: string): Promise<unknown> {
  return { uri, name, type };
}
