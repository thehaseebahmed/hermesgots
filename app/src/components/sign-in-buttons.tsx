import { GitHubMark, GoogleMark } from "@/components/brand-marks"
import { signIn, type Provider } from "@/lib/account"

/**
 * What each provider's button says, in the words its own guidelines prescribe.
 *
 * Google's guidelines (developers.google.com/identity/branding-guidelines) fix the wording to
 * "Sign in with Google", "Sign up with Google" or "Continue with Google"; GitHub's brand toolkit has
 * no button of its own, so its mark takes the same treatment and the same label shape.
 */
const LABELS: Record<Provider, string> = {
  github: "Sign in with GitHub",
  google: "Sign in with Google",
}

/**
 * One button per provider the deploy has, one under the other: the sign-in the setup wizard's first
 * step and the Sync card both offer. A provider absent here is one Identity doesn't have enabled,
 * so nothing offers a sign-in that would be refused (`netlify/lib/accounts.ts`, and the dashboard
 * setting `docs/agents/sync.md` names).
 *
 * The pair is sized to its widest label rather than to the sheet — equal to each other, and stacked
 * at every width, since a mostly empty pill reads worse than a short one.
 *
 * Each button wears its provider's mark in the provider's own colours, on the fill Google's
 * guidelines name for the theme: white with a #747775 hairline and #1F1F1F ink in light, #131314
 * with #8E918F and #E3E3E3 in dark. The 20px mark, 12px leading pad and 10px gap are the
 * guidelines' own measurements, and the pill is one of the two shapes they allow. Height is 44px
 * rather than the guidelines' 40 so the target stays a finger wide, which they permit as long as
 * the mark keeps its proportion — it does, being drawn at 20px rather than scaled with the button.
 */
export function SignInButtons({ providers }: { providers: Provider[] }) {
  return (
    <div className="inline-grid grid-cols-1 gap-3">
      {providers.map((provider) => (
        <button
          key={provider}
          type="button"
          onClick={() => signIn(provider)}
          className="flex h-11 w-full items-center gap-2.5 rounded-full pl-3 pr-3 text-sm font-medium leading-5 whitespace-nowrap ring-1 ring-inset transition-colors bg-white text-[#1F1F1F] ring-[#747775] hover:bg-[#F8FAFD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:bg-[#131314] dark:text-[#E3E3E3] dark:ring-[#8E918F] dark:hover:bg-[#1F2020]"
        >
          {provider === "google" ? <GoogleMark /> : <GitHubMark />}
          {LABELS[provider]}
        </button>
      ))}
    </div>
  )
}
