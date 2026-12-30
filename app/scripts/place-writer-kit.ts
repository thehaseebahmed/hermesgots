import { click, find, until } from "./component-kit"

/** Open a place's start page from its resting row before testing the full box there: the hub's
 * `/new` page, or Lineup's page over its list. */
export async function openPlaceWriter() {
  await until(() => Boolean(find("[data-place-launcher]")), "compact place launcher")
  await click(find('[data-place-launcher] [data-slot="composer-field"]'))
  await until(
    () => Boolean(find("[data-start-coin]") || find('[role="dialog"][aria-label$="composer"]')),
    "place start page is open",
  )
}
