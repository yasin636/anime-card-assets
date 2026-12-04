// Tests for the Feed/UI lock + media recovery fix (client-side).
// Pure logic only — no JSX rendering, no test runner dependency.
// Run: node --experimental-strip-types --test src/social/feedLocks.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readGuard, mutationGuard, feedDisplay, type FeedGuardInput, type FeedState} from './feedLocks.ts';

const base:FeedGuardInput={configured:true,ready:true,focused:true,foreground:true,economyBusy:false,economyPending:false,mediaBusy:false,mediaPending:false};

// Requirement 1: a pending or failed upload (mediaPending) must NOT block the
// Feed read. Only auth/config/focus guards the read.
test('readGuard: mediaPending/mediaBusy do not block the Feed read',()=>{
 assert.equal(readGuard({...base,mediaPending:true}),false);
 assert.equal(readGuard({...base,mediaBusy:true}),false);
 assert.equal(readGuard({...base,mediaPending:true,mediaBusy:true}),false);
 // economy pending must not block reads either
 assert.equal(readGuard({...base,economyPending:true,economyBusy:true}),false);
});

test('readGuard: config/auth/focus guards still block the read',()=>{
 assert.equal(readGuard({...base,configured:false}),true);
 assert.equal(readGuard({...base,ready:false}),true);
 assert.equal(readGuard({...base,focused:false}),true);
 assert.equal(readGuard({...base,foreground:false}),true);
});

// Requirement 1: the mutation/operation safety lock is NOT opened indiscriminately.
test('mutationGuard: blocks while an operation is in flight (mediaBusy / economy busy-pending)',()=>{
 assert.equal(mutationGuard({...base,mediaBusy:true}),true);
 assert.equal(mutationGuard({...base,economyBusy:true}),true);
 assert.equal(mutationGuard({...base,economyPending:true}),true);
});

test('mutationGuard: a stuck upload (mediaPending) is NOT a mutation block, so controls return',()=>{
 // After timeout/abort, busy resets but pending remains — the app must not lock.
 assert.equal(mutationGuard({...base,mediaPending:true}),false);
 assert.equal(mutationGuard({...base,mediaPending:true,mediaBusy:false}),false);
});

test('mutationGuard: still blocks when a read-guard condition fails',()=>{
 assert.equal(mutationGuard({...base,configured:false}),true);
 assert.equal(mutationGuard({...base,focused:false}),true);
});

// Requirement 2: distinct loading/empty/error/not-configured states; no
// infinite spinner. The Feed display depends only on config + feed state.
test('feedDisplay: maps feed state to distinct views',()=>{
 const idle=feedDisplay({configured:true,feedState:'idle'});
 assert.equal(idle,'loading');
 assert.equal(feedDisplay({configured:true,feedState:'loading'}),'loading');
 assert.equal(feedDisplay({configured:true,feedState:'loaded'}),'loaded');
 assert.equal(feedDisplay({configured:true,feedState:'error'}),'error');
 assert.equal(feedDisplay({configured:false,feedState:'idle'}),'not-configured');
 // not-configured wins over feed state so the user gets a clear reason, not a spinner
 assert.equal(feedDisplay({configured:false,feedState:'loading'}),'not-configured');
 assert.equal(feedDisplay({configured:false,feedState:'error'}),'not-configured');
});

test('feedDisplay: FeedState type accepts the four non-infinite states',()=>{
 const states:FeedState[]=['idle','loading','loaded','error'];
 for(const st of states){
  const v=feedDisplay({configured:true,feedState:st});
  assert.notEqual(v,undefined);
 }
});
