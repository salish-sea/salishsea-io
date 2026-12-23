/**
 * Read every Facebook post still kept as sent again, and merge what the reader makes of it
 * now: run it on the Fly machine after a fix to the reader (docs/runbook/read-path-build.md).
 * It prints counts, never what members wrote.
 */
import { mergeKeptSends } from './facebook-sends.ts';
import { openStore } from './store/store.ts';

const store = openStore(process.env['STORE_PATH'] ?? '/data/store/salishsea.db');
console.log(await mergeKeptSends(store, process.env['FACEBOOK_SENDS_DIR'] ?? '/data/facebook-sends'));
store.close();
