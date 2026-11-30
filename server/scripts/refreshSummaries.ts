/**
 * Re-read every matched comic's summary from Comic Vine, and rewrite the ComicInfo.xml of
 * each comic whose summary changes. Run once, inside the container, against the library it
 * serves:
 *
 *   docker compose exec comix node build/server/scripts/refreshSummaries.js --dry-run
 *   docker compose exec comix node build/server/scripts/refreshSummaries.js
 *
 * `--dry-run` asks Comic Vine and reports what would change, saving nothing.
 */
import { loadConfig } from '../config.js'
import { openDb } from '../db.js'
import { createComicVine } from '../lib/comicvine.js'
import { getComicVineKey } from '../models/settings.js'
import { refreshSummaries } from '../services/refreshSummaries.js'

const dryRun = process.argv.includes('--dry-run')
const config = loadConfig()
const db = openDb(config.dbPath)
if (!getComicVineKey(db)) {
  console.error('No Comic Vine key is saved; set one in Settings first.')
  process.exit(1)
}

const cv = createComicVine({ apiKey: () => getComicVineKey(db) })
const SAMPLES = 5
const result = await refreshSummaries({ db, config }, cv, {
  write: !dryRun,
  onChange: (change, done) => {
    if (dryRun && done <= SAMPLES) {
      console.log(`\n--- ${change.filePath}\nBEFORE: ${change.before}\nAFTER:\n${change.after}`)
    } else if (!dryRun && done % 50 === 0) {
      console.log(`${done} rewritten…`)
    }
  },
})

console.log(`\n${dryRun ? 'Dry run - nothing saved.' : 'Done.'}`)
console.log(`Checked ${result.checked}; ${result.changed.length} ${dryRun ? 'would change' : 'changed'}; `
  + `${result.missing} not returned by Comic Vine; ${result.empty} with no description there (kept).`)
if (result.filesFailed.length > 0) {
  console.log(`${result.filesFailed.length} files could not be rewritten (summary saved, file still old):`)
  for (const path of result.filesFailed) console.log(`  ${path}`)
}
db.close()
