import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import "@/index.css"
import { SharePage } from "./share-page"

// The page follows the reader's own mode; it has no setting of its own and no inline script.
const dark = matchMedia("(prefers-color-scheme: dark)")
const follow = () => document.documentElement.classList.toggle("dark", dark.matches)
follow()
dark.addEventListener("change", follow)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SharePage />
  </StrictMode>,
)
