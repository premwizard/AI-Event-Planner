// Puts the demo data back to its starting state, dated from today, while the demo runs:
//   npm run demo:reset
import { emptyDatabase } from "./database.mjs";
import { createLogins, seed } from "./seed.mjs";
import { readDemoSettings } from "./settings.mjs";

const settings = readDemoSettings();
// Checked first, so the data is not emptied when nothing is there to fill it again.
await createLogins(settings);
await fetch(`${settings.apiUrl}/ready`);
emptyDatabase(settings);
await seed(settings);
console.log("Demo data reset");
