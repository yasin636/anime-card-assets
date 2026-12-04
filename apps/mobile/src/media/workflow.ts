export type Purpose='avatar'|'feed'|'chat';
export type Asset={url:string;publicId:string;bytes:number;width:number;height:number;format:string};
export type Prepared={uploadId:string;purpose:Purpose;maxBytes:number;expiresAt:number;upload:{url:string;apiKey:string;params:Record<string,string|number|boolean>;signature:string}};
export type Work={uid:string;purpose:Purpose;uri:string;prepareId:string;finalizeId:string;discardId:string;prepared?:Prepared;done?:{uploadId:string;asset:Asset}};
export class MediaError extends Error{code:string;stage?:'prepare'|'inspect'|'upload'|'discard';constructor(code:string,stage?:'prepare'|'inspect'|'upload'|'discard'){super(mediaMessage(code));this.code=code;this.stage=stage;}}
export function mediaMessage(code:string){const messages:Record<string,string>={'media-provider-signature':'Cloudinary upload signature মেলেনি। Folder role বদলাবে না; signing/configuration যাচাই দরকার।','media-provider-key':'Cloudinary API Key গ্রহণ হয়নি। Render-এর Cloud name/Key/Secret একই environment ও key-এর কি না যাচাই করো; এখানে secret পাঠাবে না।','media-provider-expired':'Cloudinary signed request-এর সময় শেষ। Pending photo Remove করে আবার বেছে নাও।','media-provider-folder':'Cloudinary folder access প্রত্যাখ্যান করেছে। upload folder-এর scoped permission সেট করা প্রয়োজন।','media-provider-auth':'Cloudinary authentication ব্যর্থ (401)। ভুল credential বা authorization হতে পারে; শুধু folder permission ধরে নিচ্ছি না।','media-provider-forbidden':'Cloudinary request নিষিদ্ধ করেছে (403)। Key role/folder access যাচাই দরকার; নির্দিষ্ট কারণ এখনো নিশ্চিত নয়।','media-provider-request':'Cloudinary upload parameters গ্রহণ হয়নি (400)। Role না বদলে error code-টি জানাও।','media-provider-rate-limit':'Cloudinary request limit হয়েছে। কিছুক্ষণ পরে একই কাজ Retry করো।','media-not-configured':'Render-এ Cloudinary settings এবং 6D backend deploy প্রয়োজন।','media-provider-permission':'Cloudinary key-এর upload folder permission যাচাই প্রয়োজন। Master Admin নিজে থেকে বেছে নিও না; error-টি জানাও।','media-provider-unavailable':'Cloudinary এখন পাওয়া যাচ্ছে না। একই upload Retry করো।','media-upload-not-found':'ফাইল Cloudinary-তে পাওয়া যায়নি। Retry করো।','media-upload-not-ready':'Upload-এর সময় শেষ বা এটি আর ব্যবহারযোগ্য নয়। Remove করে নতুন ছবি বেছে নাও।','media-daily-limit':'আজ ২০টি photo upload preparation-এর সীমা হয়েছে। UTC নতুন দিনে আবার চেষ্টা করো।','media-file-invalid':'ছবিটি অনুমোদিত size/format/dimensions-এর নয়। Remove করে ছোট ছবি নাও।','media-already-attached':'ছবিটি আগেই profile/post-এ যুক্ত হয়েছে। Refresh করো।','owner-test-only':'এই account upload test-এর অনুমোদিত নয়।','unauthenticated':'Account বদলেছে বা session শেষ। আবার login করো।','upload-failed':'Photo upload নিশ্চিত হয়নি। একই ছবি Retry করো; quota/reward দ্বিগুণ হবে না।','invalid-command':'Latest 6D backend Render-এ deploy প্রয়োজন।','not-found':'Latest 6D backend Render-এ deploy প্রয়োজন।','cancelled':'Upload থামানো হয়েছে। Pending রেখে দেওয়া হয়েছে; Retry বা Remove করো।'};return messages[code]||'Photo request নিশ্চিত হয়নি। Pending upload Retry করো।';}
export function providerError(status:number,body:unknown){
 const error=(body as {error?:{message?:unknown}}|null)?.error;const message=typeof error?.message==='string'?error.message.slice(0,2000).toLowerCase():'';
 if(/invalid signature|signature.*(invalid|mismatch)|signature verification/.test(message))return 'media-provider-signature';
 if(/unknown api.?key|invalid api.?key|api.?key.*(invalid|disabled|not found)/.test(message))return 'media-provider-key';
 if(/timestamp.*(stale|expired|invalid)|stale request/.test(message))return 'media-provider-expired';
 if((status===401||status===403)&&/folder/.test(message)&&/permission|denied|not allowed|not authorized/.test(message))return 'media-provider-folder';
 if(status===401)return 'media-provider-auth';
 if(status===403)return 'media-provider-forbidden';
 if(status===413)return 'media-file-invalid';
 if(status===429)return 'media-provider-rate-limit';
 if(status===400)return 'media-provider-request';
 return 'media-provider-unavailable';
}
// Secret-free recovery hint for a failed media step. Distinguishes upload vs
// confirmation vs discard so the user knows which action clears the pending
// state. Never includes tokens, media URLs or private content.
export function mediaRecoveryHint(stage?: 'prepare' | 'inspect' | 'upload' | 'discard', aborted = false): string {
  if (aborted) return 'Upload থেমেছে। Retry বা Remove করো।';
  switch (stage) {
    case 'prepare': return 'Retry বা নতুন ছবি নাও।';
    case 'inspect': return 'Confirmation Retry বা Remove করে নতুন ছবি নাও।';
    case 'upload': return 'Upload Retry বা Remove করো।';
    case 'discard': return 'Remove Retry করো।';
    default: return 'Retry বা Remove করো।';
  }
}

// Persist IDs before requests; inspect first on retry to recover an upload whose response was lost.
export async function advance(work:Work,deps:{request:(id:string,c:Record<string,unknown>)=>Promise<any>;save:(w:Work)=>Promise<void>;upload:(p:Prepared,uri:string)=>Promise<void>;check:()=>void;stage:(s:string)=>void}){
 let w={...work};deps.check();if(w.done)return w;
 if(!w.prepared){deps.stage('নিরাপদ upload অনুমতি নেওয়া হচ্ছে…');const p=await deps.request(w.prepareId,{type:'mediaPrepare',purpose:w.purpose});deps.check();w={...w,prepared:p};await deps.save(w);}
 const p=w.prepared!;deps.check();deps.stage('আগের upload-এর ফল যাচাই হচ্ছে…');let result;
 try{result=await deps.request(w.finalizeId,{type:'mediaFinalize',uploadId:p.uploadId});}catch(error){if(!(error instanceof MediaError)||error.code!=='media-upload-not-found')throw error;deps.check();deps.stage('ছবি upload হচ্ছে…');await deps.upload(p,w.uri);deps.check();deps.stage('Server ছবিটি যাচাই করছে…');result=await deps.request(w.finalizeId,{type:'mediaFinalize',uploadId:p.uploadId});}
 deps.check();if(result.uploadId!==p.uploadId||!result.asset?.url)throw new MediaError('upload-failed');w={...w,done:{uploadId:p.uploadId,asset:result.asset}};await deps.save(w);return w;
}
