import { BackButton } from "@/components/back-button"
import { BoardNameForm } from "@/components/community-settings"
import { Screen } from "@/components/settings-chrome"
import { useCommunity } from "@/lib/community"
import { useNav } from "@/lib/nav"

/**
 * Settings > Community > Edit name, on a phone: the screen the name row pushes, where a text value
 * drills in below the app's one breakpoint. From 1024px the same form is the card beside the page
 * (`CommunitySettings`), so this screen is only ever reached below it.
 */
export function CommunityNamePage() {
  const { me, setMe } = useCommunity()
  const { up } = useNav()
  const close = () => up("/settings/community")
  return (
    <Screen title="Edit name" leading={<BackButton label="Back" onClick={close} />}>
      {me?.joined ? (
        <BoardNameForm
          login={me.login}
          surface="screen"
          onSaved={(next) => {
            setMe(next)
            close()
          }}
          onCancel={close}
        />
      ) : null}
    </Screen>
  )
}
