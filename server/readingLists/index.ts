import type { ReadingList } from './types.js'
import { BEST_OF } from '../bestOf/index.js'
import { asReadingList } from '../bestOf/asReadingList.js'
import { hickmansAvengers } from './hickmansAvengers.js'
import { kingInBlack } from './kingInBlack.js'
import { infinityGauntlet } from './infinityGauntlet.js'
import { ageOfApocalypse } from './ageOfApocalypse.js'
import { houseOfM } from './houseOfM.js'
import { civilWar } from './civilWar.js'
import { annihilation } from './annihilation.js'
import { planetHulkWorldWarHulk } from './planetHulkWorldWarHulk.js'
import { secretInvasion } from './secretInvasion.js'
import { siege } from './siege.js'
import { avengersVsXMen } from './avengersVsXMen.js'
import { spiderVerse } from './spiderVerse.js'
import { houseOfXPowersOfX } from './houseOfXPowersOfX.js'
import { absoluteCarnage } from './absoluteCarnage.js'
import { crisisOnInfiniteEarths } from './crisisOnInfiniteEarths.js'
import { deathOfSuperman } from './deathOfSuperman.js'
import { knightfall } from './knightfall.js'
import { identityCrisis } from './identityCrisis.js'
import { infiniteCrisis } from './infiniteCrisis.js'
import { finalCrisis } from './finalCrisis.js'
import { blackestNight } from './blackestNight.js'
import { flashpoint } from './flashpoint.js'
import { foreverEvil } from './foreverEvil.js'
import { darkNightsMetal } from './darkNightsMetal.js'
import { queenInBlack } from './queenInBlack.js'
import { batmanBadSeeds } from './batmanBadSeeds.js'

/**
 * Every reading list the app knows, and after them every character's best stories, which
 * sit on the same shelf and are read and followed the same way (see asReadingList). A new
 * list is a new module beside this one, added here - see .claude/skills/reading-list for
 * how one is written, and .claude/skills/best-of for a best-of.
 */
export const READING_LISTS: ReadingList[] = [
  hickmansAvengers,
  kingInBlack,
  infinityGauntlet,
  ageOfApocalypse,
  houseOfM,
  civilWar,
  annihilation,
  planetHulkWorldWarHulk,
  secretInvasion,
  siege,
  avengersVsXMen,
  spiderVerse,
  houseOfXPowersOfX,
  absoluteCarnage,
  crisisOnInfiniteEarths,
  deathOfSuperman,
  knightfall,
  identityCrisis,
  infiniteCrisis,
  finalCrisis,
  blackestNight,
  flashpoint,
  foreverEvil,
  darkNightsMetal,
  queenInBlack,
  batmanBadSeeds,
  ...BEST_OF.map(asReadingList),
]
