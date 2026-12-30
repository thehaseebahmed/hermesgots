/** The clock a list reads its dates by, moved each minute so Today rolls over at midnight. */
import { useEffect, useState } from "react"

export function useMinute() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
