// Runs once in the main process, before the test workers start. Workers are threads, so a TZ set inside a test file
// does not change the clock of the process; localZone.test.ts relies on this zone.
export default function setup(): void {
  process.env.TZ = 'Europe/Berlin';
}
