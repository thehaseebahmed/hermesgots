/**
 * Encodes a `Blob` as a base64 `data:` URL using chunked `String.fromCharCode` so large blobs
 * never hit `Function.prototype.apply` / spread argument limits.
 */
export async function dataUrlOf(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  const mime = blob.type || "application/octet-stream"
  return `data:${mime};base64,${btoa(binary)}`
}
