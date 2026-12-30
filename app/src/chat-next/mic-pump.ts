import { LOCAL_RATE, resample, resamplerFor } from "./local-audio"

/** A PCM microphone source. The owner chooses rate and keeps the playback context, if any. */
export class MicPump {
  private source?: MediaStreamAudioSourceNode
  private processor?: ScriptProcessorNode
  private readonly context: AudioContext
  private readonly rate: number
  private readonly samples: (part: Float32Array) => void
  constructor(context: AudioContext, rate: number, samples: (part: Float32Array) => void) {
    this.context = context
    this.rate = rate || LOCAL_RATE
    this.samples = samples
  }
  connect(stream: MediaStream) {
    this.disconnect()
    const converter = resamplerFor(this.context.sampleRate)
    converter.ratio = this.context.sampleRate / this.rate
    this.source = this.context.createMediaStreamSource(stream)
    this.processor = this.context.createScriptProcessor(4096, 1, 1)
    this.processor.onaudioprocess = (event) =>
      this.samples(resample(event.inputBuffer.getChannelData(0), converter))
    this.source.connect(this.processor)
    this.processor.connect(this.context.destination)
  }
  disconnect() {
    if (this.processor) this.processor.onaudioprocess = null
    this.processor?.disconnect()
    this.source?.disconnect()
    this.processor = undefined
    this.source = undefined
  }
}
export function pcmRms(
  samples: ArrayLike<number>,
  normalize: (value: number) => number = (value) => value,
) {
  let energy = 0
  for (let i = 0; i < samples.length; i++) {
    const sample = normalize(samples[i])
    energy += sample * sample
  }
  return Math.sqrt(energy / Math.max(1, samples.length))
}
export const meterLevel = (rms: number) => Math.min(1, rms * 6)
