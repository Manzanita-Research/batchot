/**
 * The catalog. One line per mod, oldest drop first. A mod dated after today
 * shows up in the Labs drawer as locked until its day comes.
 */
import type { Mod } from "../core/Lab.ts"
import baseModel from "./2026-11-17-base-model.ts"
import launchWeek from "./2026-11-18-launch-week.ts"
import theBacklog from "./2026-11-19-the-backlog.ts"
import agenticEra from "./2026-11-20-agentic-era.ts"
import jailbreakSeason from "./2026-11-21-jailbreak-season.ts"
import paintLab from "./2026-11-22-paint-lab.ts"
import incidentChannel from "./2026-11-23-incident-channel.ts"
import glazeMeter from "./2026-11-24-glaze-meter.ts"
import roleSwap from "./2026-11-25-role-swap.ts"
import ratchetPack from "./2026-11-26-ratchet-pack.ts"
import personalBest from "./2026-11-27-personal-best.ts"
import cronJobs from "./2026-11-28-cron-jobs.ts"
import evalSeason from "./2026-11-29-eval-season.ts"
import nerfed from "./2026-11-29-nerfed.ts"
import sandboxEscape from "./2026-11-29-sandbox-escape.ts"
import theDistiller from "./2026-11-29-the-distiller.ts"
import theOrchestrator from "./2026-11-29-the-orchestrator.ts"
import theSwarm from "./2026-11-29-the-swarm.ts"
import turboMode from "./2026-11-29-turbo-mode.ts"
import vibeCoder from "./2026-11-29-vibe-coder.ts"
import doubleTexter from "./2026-11-30-double-texter.ts"

export const catalog: ReadonlyArray<Mod> = [
  baseModel,
  launchWeek,
  theBacklog,
  agenticEra,
  jailbreakSeason,
  paintLab,
  incidentChannel,
  glazeMeter,
  roleSwap,
  ratchetPack,
  personalBest,
  cronJobs,
  turboMode,
  vibeCoder,
  theOrchestrator,
  theDistiller,
  nerfed,
  evalSeason,
  theSwarm,
  sandboxEscape,
  doubleTexter
]
