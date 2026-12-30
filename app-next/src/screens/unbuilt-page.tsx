/** Real routes still acknowledge destinations this build has not implemented. */
import { PageTitle } from "@/components/page-frame"
import { hubPlace, type HubPlaceId } from "@/components/places"

export function UnbuiltPage({ page }: { page: HubPlaceId }) {
  return <PageTitle title={hubPlace(page).name} sub="Not in this build yet." />
}
