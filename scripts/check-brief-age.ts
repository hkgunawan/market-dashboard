// Fails when the brief on the site is too old, so brief.yml raises its alert.
//
// write-brief.ts exits 0 when it keeps the last good brief, because one bad day is
// normal. But then many bad days in a row look the same as success: 32 of the
// first 80 daily runs published nothing new, and all 80 were green.
//
//   npm run brief:age
import briefFile from "../src/data/brief.json";
import { briefAgeDays } from "../src/lib/brief";

const MAX_AGE_DAYS = 3;

const age = briefAgeDays(briefFile.brief, new Date());
const state = Number.isFinite(age) ? `${age.toFixed(1)} days old` : "missing";

if (age > MAX_AGE_DAYS) {
  console.error(`The brief is ${state}; the limit is ${MAX_AGE_DAYS} days.`);
  console.error('The log of "Generate the brief" says why each try failed.');
  process.exit(1);
}
console.log(`The brief is ${state}; the limit is ${MAX_AGE_DAYS} days.`);
