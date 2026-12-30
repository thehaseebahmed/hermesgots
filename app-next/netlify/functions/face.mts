import { faceFromParams, renderCoinPng } from "../lib/coin-face.ts"

/**
 * A bot's coin face as a PNG, named by its six face query fields (`plugin/push.py` builds the
 * URL). No account or key is needed: the answer is the picture alone, and an immutable cache
 * lets every tray reuse it.
 */
export default async (req: Request) => {
  if (req.method !== "GET") return Response.json({ error: "Not found" }, { status: 404 })
  const face = faceFromParams(new URL(req.url).searchParams)
  if (!face) return Response.json({ error: "Not a face" }, { status: 400 })
  return new Response(new Uint8Array(renderCoinPng(face)), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
    },
  })
}
