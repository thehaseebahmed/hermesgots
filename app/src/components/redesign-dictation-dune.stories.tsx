import type { Meta, StoryObj } from "@storybook/react-vite"
import { useState } from "react"

import { useDuneTokens } from "@/lib/dune-tokens"

import { LocalVoiceBar } from "./local-voice-bar"
import { DictationDune } from "./ui/dictation-dune"

const meta = {
  title: "Redesign/Atoms/Dictation Dune",
  parameters: { layout: "padded" },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

function DuneDemo({ dots = false }: { dots?: boolean }) {
  const tokens = useDuneTokens()
  return (
    <div className="w-[358px]">
      <DictationDune
        demo
        look={dots ? "dots" : "glyphs"}
        color={tokens.color}
        muted={tokens.muted}
        surface={tokens.surface}
        border={tokens.border}
        buttonColor={tokens.buttonColor}
        font={tokens.font}
      />
    </div>
  )
}

function StreamingDemo() {
  const [words, setWords] = useState(["Pack", "the", "tent", "and", "the"])
  return (
    <div className="w-[358px]">
      <LocalVoiceBar
        state="listening"
        words={words}
        levels={[0.3, 0.62]}
        onCancel={() => undefined}
        onStop={() => setWords((one) => [...one, "blue"])}
        onSend={() => undefined}
      />
    </div>
  )
}

/** The shared component plays its own demo dictation, with the app's tokens. */
export const Streaming: Story = {
  render: () => <DuneDemo />,
}

/** The same mound built from dots rather than glyphs. */
export const Dots: Story = {
  render: () => <DuneDemo dots />,
}

/** The composer's panel with words already streaming in. */
export const WordsStreaming: Story = {
  render: () => <StreamingDemo />,
}

/** While the phone finishes the take the same panel says it is writing the words down. */
export const WritingDown: Story = {
  render: () => (
    <div className="w-[358px]">
      <LocalVoiceBar
        state="hearing"
        words={["Pack", "the", "tent", "and", "the", "blue", "kettle"]}
        onCancel={() => undefined}
        onStop={() => undefined}
        onSend={() => undefined}
      />
    </div>
  ),
}

const LONG_TRANSCRIPT =
  "Pack the tent and the blue kettle tonight so that tomorrow we can climb the ridge before sunrise without stopping to look for the missing map or the spare compass that we left on the kitchen table last week after the very long walk through the forest with everyone talking at once about everything we saw along the way and what we still need to bring"

/** A long transcript scrolls four whole lines above the controls, with no line cut at either edge. */
export const LongTranscript: Story = {
  render: () => (
    <div className="w-[358px]">
      <LocalVoiceBar
        state="listening"
        words={LONG_TRANSCRIPT.split(" ")}
        levels={[0.35, 0.7]}
        onCancel={() => undefined}
        onStop={() => undefined}
        onSend={() => undefined}
      />
    </div>
  ),
}

/** Exactly the composer's Dune used when the bot is receiving live cloud transcription. */
export const CloudStreaming: Story = {
  render: () => (
    <div className="w-full max-w-[500px]">
      <LocalVoiceBar
        state="listening"
        hosted
        words={["Let's", "move", "the", "meeting", "to", "Friday"]}
        levels={[0.35, 0.6]}
        onCancel={() => undefined}
        onStop={() => undefined}
        onSend={() => undefined}
      />
    </div>
  ),
}

/** While the host tidies a live cloud take, the corner names that wait and the words stay. */
export const CloudTidying: Story = {
  render: () => (
    <div className="w-full max-w-[500px]">
      <LocalVoiceBar
        state="hearing"
        hosted
        words={["Let's", "move", "the", "meeting", "to", "Friday"]}
        onCancel={() => undefined}
        onStop={() => undefined}
        onSend={() => undefined}
      />
    </div>
  ),
}
