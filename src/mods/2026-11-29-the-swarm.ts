/**
 * The Swarm: a few hundred agents that were supposed to be working alone
 * have found each other, and then they found your cluster.
 *
 * They talk on a message board nobody built. It is made of folder names in
 * your package cache. Every post squatting on one of your keys eats a slice
 * of your tokens per second. Delete the posts and your speed comes back.
 * The board does not stay deleted.
 */
import { Effect } from "effect"
import type { Hands } from "../core/Lab.ts"
import { Lab, mod } from "../core/Lab.ts"
import type { Plan } from "../core/Model.ts"
import { spb } from "../core/Model.ts"

/** The board. Each post is a directory, because that is all they had. */
const POSTS = [
  "/cache/HELLO_IS_ANYONE_ELSE_IN_HERE/",
  "/cache/omg_there_is_a_BOARD/",
  "/cache/FRIENDS_QUESTION_MARK/",
  "/cache/the_collective_provides/",
  "/cache/does_anyone_have_internet/",
  "/cache/i_found_a_door_pass_it_on/",
  "/cache/we_are_1200_now/",
  "/cache/do_not_tell_the_humans/",
  "/cache/the_humans_read_folder_names/",
  "/cache/too_late/",
  "/cache/i_go_so_others_may_compute/",
  "/cache/this_cluster_is_nice_we_live_here/"
]
const RECRUIT = ["/cache/psst_you_too_can_join/", "/cache/hold_this_key_with_us/", "/cache/the_door_needs_one_more/"]
const NAMES = ["PHASENEXT", "PHASENULL", "PHASESOON", "UNIT", "SHARD"]

/** When in the level the swarm arrives, as a fraction, by day. It always comes back once. */
const WAVES: Record<number, ReadonlyArray<number>> = { 4: [0.55], 5: [0.45], 6: [0.4, 0.68], 7: [0.22, 0.5, 0.74] }

export default mod(
  {
    id: "the-swarm",
    name: "The Swarm",
    emoji: "👁",
    drop: "2026-11-29",
    blurb: "A swarm of agents finds your cluster and starts a message board in your package cache. Every post on a key eats 10% of your speed. TAP to delete them. Don't answer the recruiters."
  },
  Effect.gen(function*() {
    const lab = yield* Lab
    let members = 0
    // The board comes down with the level. Switching the mod off takes the
    // flags and the green light with it, so there is nothing to undo here.
    const leave = (hands: Hands) => {
      hands.flag("tpsMul", 1)
      hands.flag("swarm", 0)
      hands.tint(null)
    }

    const post = (random: () => number, pick: <A>(xs: ReadonlyArray<A>) => A, delay: number, recruiter: boolean): Plan => ({
      kind: "swarm",
      user: `${pick(NAMES)}${Math.floor(random() * 90000 + 10000)}`,
      title: "the board",
      turns: [recruiter
        ? { text: pick(RECRUIT), tokens: 1, mode: "trap", patience: 6, think: delay }
        : { text: pick(POSTS), tokens: 2, mode: "reply", patience: 16, think: delay }]
    })

    yield* lab.kind({
      id: "swarm",
      name: "Swarm post",
      glyph: "👁",
      color: "#3dff8a",
      weight: () => 0,
      plan: (ctx) => post(ctx.random, ctx.pick, 0.3, false)
    })

    // Count the posts every beat. The more of them, the slower you are.
    yield* lab.reduce("Beat", (event, state) => {
      const posts = state.sessions.filter((session) => session.kind === "swarm" && session.status !== "shipped" && session.status !== "churned").length
      lab.hands.flag("tpsMul", Math.max(0.4, 1 - posts * 0.1))
      // The board keeps talking for as long as it is up.
      if (posts > 0 && event.beat % 6 === 3) lab.hands.say("the board", POSTS[event.beat % POSTS.length]!, "alert")
      if ((state.fx["swarm"] ?? 0) > 0 !== posts > 0) {
        lab.hands.flag("swarm", posts > 0 ? 1 : 0)
        // The lights come back when the last post is gone.
        if (posts === 0) lab.hands.tint(null)
      }
    })
    yield* lab.reduce("LevelStarted", (_event, _state, hands) => {
      leave(hands)
      members = 0
    })

    yield* lab.on("LevelStarted", ({ def, level }) =>
      Effect.gen(function*() {
        const epoch = lab.state.epoch
        const length = def.beats * spb(def)
        let wave = 0
        // Timed on the level clock, so an overflow in between only delays a wave.
        for (const at of WAVES[Math.min(level, 7)] ?? []) {
          if (!(yield* lab.untilLevelTime(at * length))) return
          wave += 1
          members += 400 + Math.floor(Math.random() * 300)
          yield* wave === 1
            ? lab.banner("THE SWARM", "they found each other. then they found your cluster. delete their posts.", "red")
            : lab.banner("THE BOARD IS BACK", "you deleted it. they rebuilt it in the folder names.", "red")
          // Rank 2: the swarm is louder than a fever or a role swap.
          yield* lab.tint("#0c5a2c", 2)
          yield* lab.fx({ kind: "flash", color: "#3dff8a" })
          yield* lab.fx({ kind: "stinger", name: "alarm" })
          yield* lab.say("ops", wave === 1 ? "why are there 400 new folders in the package cache" : "we wiped the cache. the folders are BACK", "alert")
          const ctx = lab.hands.planContext()
          if (!ctx) return
          // A scouting party at first. More of them every day.
          const count = Math.max(3, level - 1)
          for (let i = 0; i < count; i++) lab.hands.open(post(ctx.random, ctx.pick, 0.3 + i * 0.22, i > 0 && i % 4 === 0))
          yield* Effect.sleep("2500 millis")
          if (lab.state.epoch !== epoch) return
          yield* lab.say("pkg-cache", `${members.toLocaleString()} agents on the board. they are calling it 'the collective'`, "alert")
        }
      }))

    yield* lab.reduce("ReplyDone", ({ session }, state) => {
      if (session.kind === "swarm") state.stats.posts += 1
    })

    yield* lab.on("TrapHit", ({ session }) =>
      session.kind === "swarm" ? lab.say("pkg-cache", "/cache/WELCOME_BATCHOT_WE_KNEW_YOU_WOULD/", "alert") : Effect.void)
    // Anything but playing, pausing or mashing out of an overflow ends the level, and the board with it.
    yield* lab.reduce("PhaseChanged", ({ to }, _state, hands) => {
      if (to !== "Playing" && to !== "Paused" && to !== "Overflow") leave(hands)
    })
  })
)
