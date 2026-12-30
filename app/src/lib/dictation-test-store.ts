/** The samples made on this device for Developer's Dictation test. They never leave it. */
import { LOCAL_RATE, wavBytes } from "@/chat-next/local-audio"
import { db } from "@/lib/db"
import type { OwnSample } from "@/lib/dictation-test"

/** The longest sound a sample holds: longer than any take worth comparing word by word. */
export const MAX_SAMPLE_MS = 120_000

export const ownSamples = () => db.dictationSamples.orderBy("createdAt").reverse().toArray()

/** Keeps a sample, with its sound where it came with some. */
export async function keepSample(sample: OwnSample, sound?: Float32Array) {
  await db.transaction("rw", [db.dictationSamples, db.dictationAudio], async () => {
    await db.dictationSamples.put(sample)
    if (sound) await db.dictationAudio.put({ sampleId: sample.id, wav: wavBytes(sound) })
  })
}

export async function dropSample(id: string) {
  await db.transaction("rw", [db.dictationSamples, db.dictationAudio], async () => {
    await db.dictationSamples.delete(id)
    await db.dictationAudio.delete(id)
  })
}

export const lengthOf = (sound: Float32Array) => Math.round((sound.length / LOCAL_RATE) * 1000)

/** An audio file as the models hear it: 16 kHz, one channel, no longer than a sample may be. */
export async function readSound(file: Blob): Promise<Float32Array> {
  const reader = new OfflineAudioContext(1, 1, LOCAL_RATE)
  let audio: AudioBuffer
  try {
    audio = await reader.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error("Gots can’t read that file.")
  }
  if (audio.duration * 1000 > MAX_SAMPLE_MS) throw new Error("Pick a file under two minutes.")
  const mixed = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c += 1) {
    const channel = audio.getChannelData(c)
    for (let i = 0; i < mixed.length; i += 1) mixed[i] += channel[i] / audio.numberOfChannels
  }
  return mixed
}
