/**
 * Opens the system's file picker for one file and hands back what was picked. The input is made
 * here, outside React's tree, and stays in the document until the pick ends: the tap that opens
 * the picker may also open a place's start page, which redraws the box the picker was opened from,
 * and a `change` on an input React has taken out never arrives. Call it inside the tap, since a
 * browser opens a file picker only there.
 */
export function pickFile(onPick: (file: File) => void, accept?: string) {
  const input = document.createElement("input")
  input.type = "file"
  input.hidden = true
  if (accept) input.accept = accept
  const done = () => input.remove()
  input.addEventListener(
    "change",
    () => {
      const file = input.files?.[0]
      done()
      if (file) onPick(file)
    },
    { once: true },
  )
  input.addEventListener("cancel", done, { once: true })
  document.body.append(input)
  input.click()
}
