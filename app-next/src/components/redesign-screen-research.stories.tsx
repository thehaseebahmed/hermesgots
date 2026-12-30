/**
 * Research: one story per moment, the live screen started at that moment, filling the canvas and
 * laid out for the width the Viewport toolbar sets. Each story is named and tagged as its moment
 * in `docs/specs/research.md`, which holds what the moment shows; the tests hold the two together.
 */
import type { Meta, StoryObj } from "@storybook/react-vite"

import { ResearchScreen } from "./research-screen"
import { SCREEN_PARAMETERS, Screen } from "./screen-story"

const meta = {
  title: "Redesign/Screens/Research",
  parameters: SCREEN_PARAMETERS,
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Home: Story = {
  name: "Research",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="home" />
    </Screen>
  ),
}

export const Brief: Story = {
  name: "The brief",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="brief" />
    </Screen>
  ),
}

export const Guide: Story = {
  name: "A finished guide",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="guide" />
    </Screen>
  ),
}

export const Claim: Story = {
  name: "One claim",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="claim" />
    </Screen>
  ),
}

export const Scope: Story = {
  name: "The outline",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="scope" />
    </Screen>
  ),
}

export const Reading: Story = {
  name: "Reading",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="reading" />
    </Screen>
  ),
}

export const Compare: Story = {
  name: "Compare and decide",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="compare" />
    </Screen>
  ),
}

export const Shared: Story = {
  name: "A shared link",
  tags: ["future"],
  render: () => (
    <Screen>
      <ResearchScreen start="shared" />
    </Screen>
  ),
}

export const Verify: Story = {
  name: "Verify a claim",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="verify" />
    </Screen>
  ),
}

export const Visit: Story = {
  name: "Visit a place",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="visit" />
    </Screen>
  ),
}

export const Review: Story = {
  name: "Literature review",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="review" />
    </Screen>
  ),
}

export const Missed: Story = {
  name: "Missed something?",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="missed" />
    </Screen>
  ),
}

export const Share: Story = {
  name: "Share",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="share" />
    </Screen>
  ),
}

export const Quiz: Story = {
  name: "Quiz",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="quiz" />
    </Screen>
  ),
}

export const Failed: Story = {
  name: "It stopped",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="failed" />
    </Screen>
  ),
}

export const Loading: Story = {
  name: "Reading the research",
  tags: ["works-today"],
  render: () => (
    <Screen>
      <ResearchScreen start="loading" />
    </Screen>
  ),
}

export const Empty: Story = {
  name: "Nothing yet",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="empty" />
    </Screen>
  ),
}

export const Super: Story = {
  name: "Everyone’s research",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="super" />
    </Screen>
  ),
}

export const LearnProposal: Story = {
  name: "Learn proposal — guide",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="learn-proposal" />
    </Screen>
  ),
}

export const LearnPractice: Story = {
  name: "Learn proposal — practice",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="learn-practice" />
    </Screen>
  ),
}

export const LearnEvidence: Story = {
  name: "Learn proposal — evidence",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="learn-evidence" />
    </Screen>
  ),
}

export const LearnLongTitle: Story = {
  name: "Learn proposal — long title",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="learn-long-title" />
    </Screen>
  ),
}

export const CompareProposal: Story = {
  name: "Compare proposal — decision",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="compare-proposal" />
    </Screen>
  ),
}

export const CompareScorecard: Story = {
  name: "Compare proposal — scorecard",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="compare-scorecard" />
    </Screen>
  ),
}

export const CompareWhatIf: Story = {
  name: "Compare proposal — what-if ranking",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="compare-what-if" />
    </Screen>
  ),
}

export const CompareSources: Story = {
  name: "Compare proposal — sources",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="compare-sources" />
    </Screen>
  ),
}

export const VerifyEvidence: Story = {
  name: "Verify — evidence",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="verify-evidence" />
    </Screen>
  ),
}

export const VerifySources: Story = {
  name: "Verify — sources",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="verify-sources" />
    </Screen>
  ),
}

export const VerifyUnchecked: Story = {
  name: "Verify — unchecked evidence",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="verify-unchecked" />
    </Screen>
  ),
}

export const VisitSee: Story = {
  name: "Visit — See",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="visit-see" />
    </Screen>
  ),
}

export const VisitEat: Story = {
  name: "Visit — Eat",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="visit-eat" />
    </Screen>
  ),
}

export const VisitStay: Story = {
  name: "Visit — Stay",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="visit-stay" />
    </Screen>
  ),
}

export const ReviewPapers: Story = {
  name: "Review — papers",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="review-papers" />
    </Screen>
  ),
}

export const ReviewMethod: Story = {
  name: "Review — method",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="review-method" />
    </Screen>
  ),
}

export const Select: Story = {
  name: "Hold to select",
  tags: ["new-in-the-app"],
  render: () => (
    <Screen>
      <ResearchScreen start="select" />
    </Screen>
  ),
}
