// Revert shared action definitions to a reviewed Early Test snapshot; never delete Dev-only actions.
// A snapshot passed from another workspace is caller-supplied, not proof of provenance or integrity.
const { devIntegrationId, stagingIntegrationId, sourceVerified } = data.input;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-zA-Z0-9_-]{1,100}$/;
const fields = ['slug', 'label', 'type', 'description', 'placeholder', 'required', 'order', 'options', 'allowMultiSelect', 'allowMultiFile', 'maxLength', 'contextActionId', 'jsonSchema'];
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const headers = { Authorization: `Bearer ${data.auth.apiKey}`, 'Content-Type': 'application/json' };
function assertUuid(value, label) { if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${label} must be a UUID`); }
function sameId(a, b) { return a.toLowerCase() === b.toLowerCase(); }
assertUuid(devIntegrationId, 'Dev integration ID');
assertUuid(stagingIntegrationId, 'Early Test integration ID');
assertUuid(data.auth.devIntegrationId, 'Configured Dev integration ID');
assertUuid(data.auth.etsIntegrationId, 'Configured Early Test integration ID');
assertUuid(data.auth.productionIntegrationId, 'Configured Production integration ID');
if (new Set([data.auth.devIntegrationId, data.auth.etsIntegrationId, data.auth.productionIntegrationId].map(id => id.toLowerCase())).size !== 3) throw new Error('Configured Dev, Early Test, and Production integration IDs must be distinct');
if (!sameId(stagingIntegrationId, data.auth.etsIntegrationId)) throw new Error('Early Test ID does not match the configured Early Test binding');
// Configuration binds writes to an ID; an administrator must verify that the binding really is Dev.
if (!sameId(devIntegrationId, data.auth.devIntegrationId)) throw new Error('Dev ID does not match the configured Dev binding');
if (sameId(devIntegrationId, stagingIntegrationId)) throw new Error('Dev and Early Test integration IDs must differ');
if (sourceVerified !== true) throw new Error('Independently verify and attest the complete source before revert');
function parse(value, label) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { throw new Error(`${label} must be valid JSON`); }
}
function validate(list, label, source, needsMarker) {
  if (!Array.isArray(list) || list.length > 250 || (source && !list.length)) throw new Error(`${label} must be ${source ? 'a non-empty ' : 'an '}array of at most 250 actions`);
  const slugs = new Set(), ids = new Set();
  for (const a of list) {
    if (!a || typeof a !== 'object' || !UUID.test(a.id || '') || !SLUG.test(a.slug || '') || typeof a.name !== 'string' || !a.name.trim() || typeof a.description !== 'string' || typeof a.code !== 'string' || a.code.length > 150000 || typeof a.requiresConfirmation !== 'boolean' || !Array.isArray(a.inputFields) || a.inputFields.length > 250) throw new Error(`${label} contains an incomplete action`);
    const allowedActionKeys = ['id','slug','name','description','code','requiresConfirmation','inputFields','order','createdAt','updatedAt','integrationId','transferComplete','transferDigest','inputFieldsTruncated'];
    if (Object.keys(a).some(k => !allowedActionKeys.includes(k) && a[k] != null)) throw new Error(`${label} action ${a.slug} contains unsupported action properties`);
    if (a.inputFieldsTruncated === true || (needsMarker && a.transferComplete !== true)) throw new Error(`${label} action ${a.slug} is not confirmed complete`);
    if (slugs.has(a.slug) || ids.has(a.id.toLowerCase())) throw new Error(`${label} contains duplicate action identity`);
    slugs.add(a.slug); ids.add(a.id.toLowerCase());
    const fieldSlugs = new Set();
    for (const f of a.inputFields) {
      const allowedFieldKeys = [...fields, 'id', 'createdAt', 'updatedAt', 'actionId'];
      if (f && Object.keys(f).some(k => !allowedFieldKeys.includes(k) && f[k] != null)) throw new Error(`${label} action ${a.slug} contains unsupported input-field properties`);
      if (f && Array.isArray(f.options) && f.options.some(o => !o || typeof o !== 'object' || Object.keys(o).some(k => !['label','value','id','createdAt','updatedAt'].includes(k) && o[k] != null))) throw new Error(`${label} action ${a.slug} contains unsupported option properties`);
      if (!f || typeof f !== 'object' || typeof f.slug !== 'string' || !SLUG.test(f.slug) || typeof f.label !== 'string' || !f.label || typeof f.type !== 'string' || !f.type || typeof f.required !== 'boolean') throw new Error(`${label} action ${a.slug} contains an incomplete input field`);
      if (fieldSlugs.has(f.slug)) throw new Error(`${label} action ${a.slug} has duplicate input field slugs`);
      fieldSlugs.add(f.slug);
      if (source && f.contextActionId) throw new Error(`${label} action ${a.slug} has a contextActionId whose Dev mapping is unverified`);
      if (f.options != null && (!Array.isArray(f.options) || f.options.length > 250)) throw new Error(`${label} action ${a.slug} has incomplete options`);
    }
  }
  return list;
}
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function comparableField(f) {
  const result = {};
  for (const key of fields) result[key] = f[key] == null ? null : (key === 'options' ? f[key].map(o => ({label:o.label, value:o.value})) : f[key]);
  return result;
}
function comparable(a) { return { slug: a.slug, name: a.name, description: a.description, code: a.code, requiresConfirmation: a.requiresConfirmation, inputFields: a.inputFields.map(comparableField) }; }
function digestAction(a) {
  const keys = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
  const normalized = {name:a.name, slug:a.slug, description:a.description, code:a.code, requiresConfirmation:a.requiresConfirmation, inputFields:a.inputFields.map(f => Object.fromEntries(keys.map(k => [k, f[k] == null ? null : (k === 'options' ? f[k].map(o => ({label:o.label, value:o.value})) : f[k])])))};
  const str = unescape(encodeURIComponent(stable(normalized)));
  const bytes = Array.from(str, ch => ch.charCodeAt(0));
  const length = bytes.length;
  bytes.push(128); while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(length / 0x20000000), lo = (length * 8) >>> 0;
  for (let i=3;i>=0;i--) bytes.push((hi >>> (i*8)) & 255);
  for (let i=3;i>=0;i--) bytes.push((lo >>> (i*8)) & 255);
  const k = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (x,n) => (x >>> n) | (x << (32-n));
  for (let off=0; off<bytes.length; off+=64) {
    const w = [];
    for (let i=0;i<16;i++) w[i] = (bytes[off+4*i]<<24) | (bytes[off+4*i+1]<<16) | (bytes[off+4*i+2]<<8) | bytes[off+4*i+3];
    for (let i=16;i<64;i++) { const a=w[i-15], b=w[i-2]; w[i]=(w[i-16] + (rotr(a,7)^rotr(a,18)^(a>>>3)) + w[i-7] + (rotr(b,17)^rotr(b,19)^(b>>>10)))|0; }
    let [a,b,c,d,e,f,g,j]=h;
    for (let i=0;i<64;i++) { const t1=(j+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^((~e)&g))+k[i]+w[i])|0; const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))|0; j=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0; }
    h=h.map((x,i)=>(x+[a,b,c,d,e,f,g,j][i])|0);
  }
  return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');
}
function snapshot(list) { return stable(list.map(a => ({ id: a.id, ...comparable(a) })).sort((a, b) => a.slug.localeCompare(b.slug))); }
function payload(a) { return { name: a.name, description: a.description, code: a.code, inputFields: a.inputFields.map(f => Object.fromEntries(fields.filter(k => Object.prototype.hasOwnProperty.call(f, k)).map(k => [k, k === 'options' && Array.isArray(f[k]) ? f[k].map(o => ({label:o.label, value:o.value})) : f[k]]))), requiresConfirmation: a.requiresConfirmation }; }
async function read(id, label) {
  const response = await ld.request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(id)}`, method: 'GET', headers });
  if (!response || response.status !== 200 || !response.json || !response.json.integration || typeof response.json.integration.id !== 'string' || !sameId(response.json.integration.id, id) || !Array.isArray(response.json.integration.actions)) throw new Error(`Cannot read and identify ${label} integration (HTTP ${response?.status ?? 'unknown'})`);
  if (response.json.integration.actionsTruncated === true || (response.json.integration.actionCount != null && response.json.integration.actionCount !== response.json.integration.actions.length)) throw new Error(`${label} integration action list is incomplete`);
  return response.json.integration;
}
let source = parse(data.input.sourceIntegration, 'sourceIntegration');
let sourceMode = 'caller-supplied snapshot';
if (source == null) {
  if (data.input.allowSameKeySourceRead !== true) throw new Error('Supply sourceIntegration, or explicitly enable same-key source read');
  // Optional legacy fallback; this succeeds only where the Dev key can read the specified source.
  source = await read(stagingIntegrationId, 'Early Test source');
  sourceMode = 'explicit same-key read';
} else {
  if (!source || typeof source !== 'object' || typeof source.id !== 'string' || !sameId(source.id, stagingIntegrationId)) throw new Error('Source snapshot ID does not match Early Test integration ID');
  if (source.actionsTruncated !== false || !Number.isInteger(source.actionCount) || !Array.isArray(source.actions) || source.actionCount !== source.actions.length) throw new Error('Source snapshot must contain an untruncated complete action list and matching count');
}
const sourceActions = validate(source.actions, 'Early Test source', true, sourceMode === 'caller-supplied snapshot');
const sourceDigests = parse(data.input.sourceDigests, 'sourceDigests');
if (!sourceDigests || typeof sourceDigests !== 'object' || Array.isArray(sourceDigests)) throw new Error('Provide independently copied reader digests keyed by source action slug');
for (const action of sourceActions) if (typeof sourceDigests[action.slug] !== 'string' || sourceDigests[action.slug] !== digestAction(action)) throw new Error(`Source digest mismatch for ${action.slug}; no writes made`);
const expected = validate(parse(data.input.expectedDevActions, 'expectedDevActions'), 'Reviewed Dev snapshot', false, true);
const destination = await read(devIntegrationId, 'Dev destination');
const before = validate(destination.actions, 'Dev destination', false, false);
if (snapshot(before) !== snapshot(expected)) throw new Error('Dev differs from the reviewed snapshot; re-read and confirm before revert. No writes made.');
const bySlug = new Map(before.map(a => [a.slug, a]));
for (const action of sourceActions) {
  const existing = bySlug.get(action.slug);
  if (existing && existing.inputFields.some(f => f.contextActionId)) throw new Error(`Dev action ${action.slug} has an unverified contextActionId mapping; no writes made`);
}
const sourceSlugs = new Set(sourceActions.map(a => a.slug));
const retainedDevOnly = before.filter(a => !sourceSlugs.has(a.slug)).map(a => a.slug);
const journal = [];
let uncertain = null;
let failure = null;
for (const action of sourceActions) {
  const existing = bySlug.get(action.slug);
  if (existing && stable(comparable(existing)) === stable(comparable(action))) { journal.push({ slug: action.slug, actionId: existing.id, result: 'unchanged' }); continue; }
  const operation = existing ? 'update' : 'create';
  uncertain = { slug: action.slug, actionId: existing?.id ?? null, operation };
  let failureDetail = 'request did not return a response';
  try {
    const suffix = existing ? encodeURIComponent(existing.id) : 'create';
    const response = await ld.request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(devIntegrationId)}/actions/${suffix}`, method: existing ? 'PUT' : 'POST', headers, body: JSON.stringify(payload(action)) });
    failureDetail = `HTTP ${Number.isInteger(response?.status) ? response.status : 'unknown'}`;
    if (!response || !(existing ? [200, 204] : [200, 201]).includes(response.status)) throw new Error('Unverified write response');
    const created = !existing && response.json && response.json.action;
    if (!existing && (!created || !UUID.test(created.id || '') || created.slug !== action.slug)) {
      failureDetail = 'unverified ID or different generated slug';
      if (created && typeof created.id === 'string') uncertain.actionId = created.id;
      if (created && typeof created.slug === 'string') uncertain.actualSlug = created.slug;
      throw new Error('Create returned an unverified ID or different generated slug; no cleanup was attempted');
    }
    journal.push({ slug: action.slug, actionId: existing ? existing.id : created.id, result: existing ? 'updated' : 'created' });
    uncertain = null;
  } catch (error) {
    // Transport failures and even non-success HTTP responses cannot prove the server made no change.
    failure = `${operation} of ${action.slug} did not complete with a verified response (${failureDetail})`;
    break;
  }
}
let verification;
try {
  const after = validate((await read(devIntegrationId, 'Post-revert Dev')).actions, 'Post-revert Dev', false, false);
  const afterBySlug = new Map(after.map(a => [a.slug, a]));
  verification = {
    mismatches: sourceActions.filter(a => !afterBySlug.has(a.slug) || stable(comparable(a)) !== stable(comparable(afterBySlug.get(a.slug)))).map(a => a.slug),
    missingPreviouslyPresent: before.filter(a => !afterBySlug.has(a.slug)).map(a => a.slug),
    changedExistingIdentity: before.filter(a => afterBySlug.has(a.slug) && a.id !== afterBySlug.get(a.slug).id).map(a => a.slug),
    changedExistingOrder: before.filter(a => afterBySlug.has(a.slug) && (a.order ?? null) !== (afterBySlug.get(a.slug).order ?? null)).map(a => a.slug),
    changedCreatedIdentity: journal.filter(j => j.result === 'created' && afterBySlug.has(j.slug) && afterBySlug.get(j.slug).id !== j.actionId).map(j => j.slug),
    changedDevOnly: before.filter(a => !sourceSlugs.has(a.slug) && afterBySlug.has(a.slug) && (a.id !== afterBySlug.get(a.slug).id || stable(comparable(a)) !== stable(comparable(afterBySlug.get(a.slug))))).map(a => a.slug),
    unexpected: after.filter(a => !bySlug.has(a.slug) && !sourceSlugs.has(a.slug)).map(a => a.slug),
  };
} catch (_) { verification = { readbackFailed: true }; }
const verified = !verification.readbackFailed && !verification.mismatches.length && !verification.missingPreviouslyPresent.length && !verification.changedExistingIdentity.length && !verification.changedExistingOrder.length && !verification.changedCreatedIdentity.length && !verification.changedDevOnly.length && !verification.unexpected.length;
return {
  success: !failure && verified, source: 'Early Test Series', destination: 'Dev', devIntegrationId, stagingIntegrationId, sourceMode,
  journal, changes: journal.filter(x => x.result !== 'unchanged').map(x => ({type:x.result, slug:x.slug, actionId:x.actionId})),
  changeCount: journal.filter(x => x.result !== 'unchanged').length,
  unattempted: sourceActions.filter(a => !journal.some(j => j.slug === a.slug) && a.slug !== uncertain?.slug).map(a => a.slug),
  uncertain, failure, verification, retainedDevOnly,
  warnings: !failure && verified ? [] : ['Revert is incomplete or unverified; inspect Dev before retrying.'],
  preRevertDev: { integration: { id: destination.id, name: destination.name, description: destination.description }, actions: before },
  rollbackInstruction: 'Review preRevertDev and current Dev state; obtain separate approval for any restoration, including any deletion. No automatic rollback or deletion is performed.',
  note: 'Readback does not establish source provenance, true workspace identity, helper consistency, or end-to-end release success. If a write is uncertain or verification fails, inspect the target before retrying.',
};
