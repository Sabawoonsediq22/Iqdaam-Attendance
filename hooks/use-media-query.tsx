"use client"

import * as React from "react"

/**
 * Subscribes to a CSS media query. Uses useSyncExternalStore so the first
 * client render already matches the real viewport (no false → true flash when
 * a dialog opens on mount).
 */
export function useMediaQuery(query: string) {
  const subscribe = React.useCallback(
    (onStoreChange: () => void) => {
      const result = matchMedia(query)
      result.addEventListener("change", onStoreChange)
      return () => result.removeEventListener("change", onStoreChange)
    },
    [query]
  )

  const getSnapshot = React.useCallback(() => matchMedia(query).matches, [query])

  return React.useSyncExternalStore(subscribe, getSnapshot, () => false)
}