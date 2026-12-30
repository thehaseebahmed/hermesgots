/**
 * The samples Developer's Dictation test starts with: 36 lines of dictation with the words that should
 * be typed, 12 from each of three open sets by different authors, so no model is judged only on lines
 * its own author wrote (SpeakoFlow's author wrote the first set). In each set six lines need a fix and
 * six are already right. They were picked for variety and length, without looking at any model's
 * replies, and are copied unchanged.
 */
import type { SampleSet, TestSample } from "@/lib/dictation-test"

/** Who wrote each set, credited beside every sample as their licences ask. */
export const SAMPLE_SETS: Record<string, SampleSet> = {
  barali: {
    title: "Dictation Cleanup Dataset by Abhishek Barali",
    licence: "CC BY 4.0",
    url: "https://github.com/AbhishekBarali/dictation-cleanup-dataset",
  },
  vox: {
    title: "dictation-disfluency-english by addyo07",
    licence: "Apache 2.0",
    url: "https://huggingface.co/datasets/addyo07/dictation-disfluency-english",
  },
  handy: {
    title: "handy-dictation-editing by MagicNoThief",
    licence: "CC BY 4.0",
    url: "https://huggingface.co/datasets/MagicNoThief/handy-dictation-editing",
  },
}

export const BUILT_IN_SAMPLES: TestSample[] = [
  {
    id: "barali-hid-060",
    set: "barali",
    heard: "Lock the eval set so the agent cannot right to it.",
    wanted: "Lock the eval set so the agent cannot write to it.",
  },
  {
    id: "barali-hid-393",
    set: "barali",
    heard:
      "So, can you check whether the deposit cleared, it was four thousand, sorry, fourteen thousand, and tell me whether the second invoice is still showing unpaid on their side.",
    wanted:
      "So, can you check whether the deposit cleared, it was fourteen thousand, and tell me whether the second invoice is still showing unpaid on their side.",
  },
  {
    id: "barali-hid-204",
    set: "barali",
    heard:
      "Patient in bed four is asking for the discharge letter, actually no, patient in bed six is asking for the discharge letter and bed four wants the physio times.",
    wanted:
      "Patient in bed six is asking for the discharge letter and bed four wants the physio times.",
  },
  {
    id: "barali-hid-266",
    set: "barali",
    heard:
      "Skip bay is full again so nothing can go in until Monday morning and I need the crane back on site by W... W... Wednesday.",
    wanted:
      "Skip bay is full again so nothing can go in until Monday morning and I need the crane back on site by Wednesday.",
  },
  {
    id: "barali-hid-271",
    set: "barali",
    heard:
      "Invoice the Harper job at the rate we quoted in March and email it to their office manager, no, their accounts inbox.",
    wanted:
      "Invoice the Harper job at the rate we quoted in March and email it to their accounts inbox.",
  },
  {
    id: "barali-hid-239",
    set: "barali",
    heard:
      "I will be there at seven. I will be there at seven. I will be there at seven. I will be there at seven. I will be there at seven. Do not wait outside for me.",
    wanted: "I will be there at seven. Do not wait outside for me.",
  },
  {
    id: "barali-hid-319",
    set: "barali",
    heard:
      "So the label printer breaks when an address has a comma in it, and it breaks again when the notes column has a new line in it.",
    wanted:
      "So the label printer breaks when an address has a comma in it, and it breaks again when the notes column has a new line in it.",
  },
  {
    id: "barali-hid-009",
    set: "barali",
    heard: "He asked me to write a mail merge script, not to send anything to the client.",
    wanted: "He asked me to write a mail merge script, not to send anything to the client.",
  },
  {
    id: "barali-hid-361",
    set: "barali",
    heard:
      "Okay, tell me how long the refund takes once the ticket is closed, and whether the customer sees anything on their statement in the meantime.",
    wanted:
      "Okay, tell me how long the refund takes once the ticket is closed, and whether the customer sees anything on their statement in the meantime.",
  },
  {
    id: "barali-hid-216",
    set: "barali",
    heard:
      "The ceiling height in the studio is two point seven metres, and yes I mean two point seven, the drawing still says two point four and the drawing is out of date.",
    wanted:
      "The ceiling height in the studio is two point seven metres, and yes I mean two point seven, the drawing still says two point four and the drawing is out of date.",
  },
  {
    id: "barali-hid-038",
    set: "barali",
    heard: "Put it behind the flag, the one we added for the sidecar, and ship it dark.",
    wanted: "Put it behind the flag, the one we added for the sidecar, and ship it dark.",
  },
  {
    id: "barali-hid-100",
    set: "barali",
    heard:
      "It is fine. It is fine. It is fine. I have written it three times because nobody believed me the first two.",
    wanted:
      "It is fine. It is fine. It is fine. I have written it three times because nobody believed me the first two.",
  },
  {
    id: "vox-vxb_v2_00419",
    set: "vox",
    heard: "Yeah, Jonathan, you sa, you say it's near and dear to your heart.",
    wanted: "Yeah, Jonathan, you say it's near and dear to your heart.",
  },
  {
    id: "vox-vxb_v2_00680",
    set: "vox",
    heard: "That, I don't think, I don't think they have the right to do that.",
    wanted: "That, I don't think they have the right to do that.",
  },
  {
    id: "vox-vxb_v2_00648",
    set: "vox",
    heard: "We really, we deci, we didn't decide to get one until I started working at home.",
    wanted: "We really, we didn't decide to get one until I started working at home.",
  },
  {
    id: "vox-vxb_v2_00698",
    set: "vox",
    heard:
      "Is it possible, you know, for Windows machines to use the printer that I have set up on my ubuntu machine?",
    wanted:
      "Is it possible for Windows machines to use the printer that I have set up on my ubuntu machine?",
  },
  {
    id: "vox-vxb_v2_00330",
    set: "vox",
    heard: "The nice thing about autocrossing is you can, you can do both.",
    wanted: "The nice thing about autocrossing is you can do both.",
  },
  {
    id: "vox-vxb_v2_00409",
    set: "vox",
    heard:
      "Yeah, I guess so, but I just think they cost too much in the, in the first place, now a days.",
    wanted: "Yeah, I guess so, but I just think they cost too much in the first place, now a days.",
  },
  {
    id: "vox-vxb_v2_00265",
    set: "vox",
    heard: "Oh, yeah, can you get me a car from dinner to the hotel leaving at 21:45?",
    wanted: "Oh, yeah, can you get me a car from dinner to the hotel leaving at 21:45?",
  },
  {
    id: "vox-vxb_v2_00022",
    set: "vox",
    heard: "And that's pretty much the norm for me.",
    wanted: "And that's pretty much the norm for me.",
  },
  {
    id: "vox-vxb_v2_00099",
    set: "vox",
    heard: "Right now I've got it narrowed down to the top four teams.",
    wanted: "Right now I've got it narrowed down to the top four teams.",
  },
  {
    id: "vox-vxb_v2_00266",
    set: "vox",
    heard:
      "Yeah, I remember my grandparents and I used to always get out there on the road and pick up beer cans.",
    wanted:
      "Yeah, I remember my grandparents and I used to always get out there on the road and pick up beer cans.",
  },
  {
    id: "vox-vxb_v2_00702",
    set: "vox",
    heard: "Can you give me the departure time, travel time and a price?",
    wanted: "Can you give me the departure time, travel time and a price?",
  },
  {
    id: "vox-vxb_v2_00617",
    set: "vox",
    heard: "And we are really saving a lot of money.",
    wanted: "And we are really saving a lot of money.",
  },
  {
    id: "handy-h1116",
    set: "handy",
    heard:
      "the workshop runs on tuesday actually let me rephrase wednesday and i'll update the tracker",
    wanted: "The workshop runs on Wednesday and I'll update the tracker.",
  },
  {
    id: "handy-h197",
    set: "handy",
    heard: "oops sorry not five we need eight chairs",
    wanted: "We need eight chairs.",
  },
  {
    id: "handy-h2044",
    set: "handy",
    heard: "invite yuki to the review sorry lucas if that suits everyone",
    wanted: "Invite Lucas to the review if that suits everyone.",
  },
  {
    id: "handy-h1764",
    set: "handy",
    heard: "so the office kind of is in zurich before the end of the week",
    wanted: "The office is in Zurich before the end of the week.",
  },
  {
    id: "handy-h40",
    set: "handy",
    heard: "uh scratch the surface and you find the same you know problem",
    wanted: "Scratch the surface and you find the same problem.",
  },
  {
    id: "handy-h1235",
    set: "handy",
    heard: "no sorry not june we ship in february",
    wanted: "We ship in February.",
  },
  {
    id: "handy-h39",
    set: "handy",
    heard: "we should revert the launch to keep things moving",
    wanted: "We should revert the launch to keep things moving.",
  },
  {
    id: "handy-h554",
    set: "handy",
    heard: "the trial runs for two quarters so we have time to prepare",
    wanted: "The trial runs for two quarters so we have time to prepare.",
  },
  {
    id: "handy-h603",
    set: "handy",
    heard: "under the new policy, the deadline is in november once the tests pass",
    wanted: "Under the new policy, the deadline is in November once the tests pass.",
  },
  {
    id: "handy-h164",
    set: "handy",
    heard: "the budget okay so is between a hundred euros and twenty thousand",
    wanted: "The budget is between a hundred euros and twenty thousand.",
  },
  {
    id: "handy-h1406",
    set: "handy",
    heard: "um turn right so yeah at the lights and the office is on the left",
    wanted: "Turn right at the lights and the office is on the left.",
  },
  {
    id: "handy-h1617",
    set: "handy",
    heard:
      "in addition they perform analog and numerical experiments of uh rock deformation in large and small settings",
    wanted:
      "In addition, they perform analog and numerical experiments of rock deformation in large and small settings.",
  },
]
