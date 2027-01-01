import type { UserSignupEvent } from "@netlify/functions"

import { stampGithubIdOnSignup } from "../lib/identity-events.ts"

export default {
  userSignup(event: UserSignupEvent) {
    return stampGithubIdOnSignup(event.user)
  },
}
