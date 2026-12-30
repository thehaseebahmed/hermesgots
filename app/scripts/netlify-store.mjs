/**
 * A Netlify blob store held in memory: one document per key with its own etag, a conditional write
 * that is refused (`modified: false`) as Blobs refuses it, the keys under a prefix, a delete. The
 * document store, the registry, the community and the share functions all talk to this shape, so
 * this is the store the tests that drive them are given.
 */
export function memoryStore() {
  const data = new Map()
  const etags = new Map()
  let next = 0
  // A document a test put straight into `data` has no etag yet; it reads as `e`.
  const etagOf = (key) => etags.get(key) ?? "e"
  return {
    data,
    async getWithMetadata(key) {
      return data.has(key) ? { data: structuredClone(data.get(key)), etag: etagOf(key) } : null
    },
    async setJSON(key, value, options = {}) {
      if (options.onlyIfNew && data.has(key)) return { modified: false }
      if (options.onlyIfMatch !== undefined && etagOf(key) !== options.onlyIfMatch)
        return { modified: false }
      const etag = `e${++next}`
      data.set(key, structuredClone(value))
      etags.set(key, etag)
      return { modified: true, etag }
    },
    async delete(key) {
      data.delete(key)
      etags.delete(key)
    },
    // With `directories`, a key one level deeper than the prefix is answered as its folder, as
    // Blobs answers it.
    async list({ prefix, directories = false }) {
      const keys = [...data.keys()].filter((key) => key.startsWith(prefix))
      if (!directories) return { blobs: keys.map((key) => ({ key })) }
      const folders = new Set()
      const blobs = []
      for (const key of keys) {
        const slash = key.indexOf("/", prefix.length)
        if (slash < 0) blobs.push({ key })
        else folders.add(key.slice(0, slash))
      }
      return { blobs, directories: [...folders] }
    },
  }
}
