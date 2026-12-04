// Tests for media workflow recovery semantics (client-side fix).
// Pure logic only — no network, no rendering.
// Run: node --experimental-strip-types --test src/media/workflow.test.ts
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advance, mediaRecoveryHint, MediaError, type Work} from './workflow.ts';

const work:Work={uid:'u1',purpose:'feed',uri:'file://x.jpg',prepareId:'op-prepare',finalizeId:'op-finalize',discardId:'op-discard'};
const finalized={uploadId:'up-1',asset:{url:'https://res.cloudinary.com/x',publicId:'x',bytes:100,width:10,height:10,format:'jpg'}};

const prepared={uploadId:'up-1',purpose:'feed' as const,maxBytes:10485760,expiresAt:Date.now()+3600000,upload:{url:'https://res.cloudinary.com/x/upload',apiKey:'k',params:{},signature:'s'}};

test('advance: media-upload-not-ready on finalize is terminal and NOT auto-retried as a fresh upload',async()=>{
 // The finalize (confirmation) step raises media-upload-not-ready; advance must
 // NOT swallow it and upload again — it throws so the UI can show recovery.
 const deps={request:async(id:string)=>{if(id===work.prepareId)return prepared;if(id===work.finalizeId)throw new MediaError('media-upload-not-ready','inspect');throw new Error('unexpected');},save:async()=>{},upload:async()=>{throw new Error('upload must not be called');},check:()=>{},stage:()=>{}};
 await assert.rejects(advance(work,deps),(e:Error)=>e instanceof MediaError&&e.code==='media-upload-not-ready');
});

test('advance: media-upload-not-found triggers upload + retry of the SAME finalize operationId',async()=>{
 let uploadCalls=0;let finalizeCalls=0;
 const seenFinalizeIds:string[]=[];
 const deps={request:async(id:string)=>{
   if(id===work.prepareId)return prepared;
   if(id===work.finalizeId){finalizeCalls++;seenFinalizeIds.push(id);if(finalizeCalls===1)throw new MediaError('media-upload-not-found','inspect');return finalized;}
   throw new Error('unexpected');
  },save:async()=>{},upload:async()=>{uploadCalls++;},check:()=>{},stage:()=>{}};
 const out=await advance(work,deps);
 assert.equal(uploadCalls,1);
 assert.deepEqual(seenFinalizeIds,[work.finalizeId,work.finalizeId]);
 assert.equal(out.done?.uploadId,'up-1');
});

test('advance: prepared session is saved before finalize (retry keeps the same prepare)',async()=>{
 const saved:Work[]=[];
 const deps={request:async(id:string)=>{if(id===work.prepareId)return prepared;if(id===work.finalizeId)return finalized;throw new Error('unexpected');},save:async(w:Work)=>{saved.push(w);},upload:async()=>{},check:()=>{},stage:()=>{}};
 const out=await advance(work,deps);
 assert.equal(saved[0].prepared?.uploadId,'up-1');
 assert.equal(out.prepareId,work.prepareId); // operation identity preserved
 assert.equal(out.finalizeId,work.finalizeId);
});

test('mediaRecoveryHint: distinguishes upload vs confirmation vs discard, and aborted',()=>{
 const uploadHint=mediaRecoveryHint('upload');
 const confirmHint=mediaRecoveryHint('inspect');
 const discardHint=mediaRecoveryHint('discard');
 const aborted=mediaRecoveryHint('upload',true);
 assert.notEqual(uploadHint,confirmHint);
 assert.notEqual(confirmHint,discardHint);
 assert.notEqual(aborted,uploadHint);
 // no secrets leaked: no token/media-url-like content
 for(const h of [uploadHint,confirmHint,discardHint,aborted,mediaRecoveryHint('prepare')]){
  assert.ok(!/https?:\/\//.test(h),`hint leaks URL: ${h}`);
  assert.ok(!/token|secret|api_key/i.test(h),`hint leaks secret: ${h}`);
 }
});

test('mediaRecoveryHint: no-stage default still offers a recovery path',()=>{
 assert.match(mediaRecoveryHint(),/Retry|Remove/);
});
