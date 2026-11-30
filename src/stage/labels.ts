/**
 * What the key caps say. The game reads physical key positions, so on an
 * AZERTY or Dvorak keyboard the key in the Q spot still answers the Q window.
 * Its cap should print what is written on that key, though. The browser's
 * layout map says, where there is one; otherwise we learn each key's letter
 * the first time it is pressed, and the stage redraws that cap.
 */
import { KEY_BY_CODE, KEYS, keyLabel } from "../core/Model.ts"

const learned = new Map<string, string>()

/** The label for this key's cap, in the player's own layout as far as we know it. */
export const capLabel = (id: string): string => learned.get(id) ?? keyLabel(id)

/** The key at `code` types `key`. Ignores anything that isn't one plain character. */
export const learn = (code: string, key: string) => {
  const def = KEY_BY_CODE[code]
  if (!def || def.id === " " || def.id === "esc") return
  // Dead keys, "Process" from an input method, and the like.
  if ([...key].length !== 1 || key.trim() === "") return
  learned.set(def.id, key.toUpperCase())
}

interface LayoutKeyboard {
  readonly getLayoutMap?: () => Promise<ReadonlyMap<string, string>>
}

/** Ask the browser for the whole layout at once. Only some browsers can say. */
export const readLayout = () => {
  try {
    const keyboard = (navigator as { keyboard?: LayoutKeyboard }).keyboard
    if (!keyboard?.getLayoutMap) return
    void keyboard.getLayoutMap().then((map) => {
      for (const key of KEYS) {
        const letter = map.get(key.code)
        if (letter) learn(key.code, letter)
      }
    }, () => {})
  } catch {
    // Not allowed here, say in a cross-origin frame. Pressing keys still teaches us.
  }
}
