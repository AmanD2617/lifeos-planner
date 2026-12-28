import {test} from 'node:test';
import assert from 'node:assert/strict';
import {channels,stages,cutoff} from '../lib/contract';
test('legacy stages, campus categories and Amex boundary',()=>{
 assert.equal(cutoff,'2026-11-21');
 assert.deepEqual(channels,['On-campus','Off-campus','Unknown']);
 assert.deepEqual([...stages].sort(),['Applied','Assessment','Closed','Interview','Offer','Processing','Verify']);
});
