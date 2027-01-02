/** Web (harness): fetch the picked uri into a Blob so the browser's FormData sends real bytes. */
export async function filePart(uri: string, name: string, type: string): Promise<unknown> {
  const blob = await (await fetch(uri)).blob();
  return new File([blob], name, { type });
}
