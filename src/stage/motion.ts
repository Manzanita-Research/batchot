/**
 * Whether the player has asked their system for less motion. It follows the
 * setting live, so turning it on mid-game calms the stage on the next frame.
 */
const query = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null

export const motion = { reduced: query?.matches ?? false }

query?.addEventListener("change", (event) => {
  motion.reduced = event.matches
})
