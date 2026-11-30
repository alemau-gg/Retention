const integrationId = data.input.integrationId;
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ACTIONS = 250;
const MAX_INPUT_FIELDS = 250;
const MAX_CODE_LENGTH = 150000;
const MAX_TEXT_LENGTH = 2048;
const MAX_ERROR_LENGTH = 2000;

function requireUuid(value, label) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw new Error(`${label} must be a UUID`);
  }
}

function boundedText(value, maxLength = MAX_TEXT_LENGTH) {
  if (value == null) return null;
  if (typeof value !== 'string') return null;
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function safeError(_value) { return 'Provider error details suppressed to protect credentials'; }

function formatError(response) {
  const json = response.json;
  if (!json) return safeError(response.text || response.error || 'Langdock returned an error');
  if (Array.isArray(json.errors)) {
    const details = json.errors.map((error) => safeError(error?.message)).filter(Boolean).join(', ');
    if (details) return details;
  }
  const detail = json.message || json.error;
  if (typeof detail === 'string') return safeError(detail);
  return 'Langdock returned an error without a message';
}

// True means no known clipping or omission in the fields this reader transfers.
// It cannot prove the upstream API response or cross-tool handoff is complete.
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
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

function transferComplete(action) {
  const textFits = (v, n) => v == null || (typeof v === 'string' && v.length <= n);
  if (!action || typeof action.id !== 'string' || typeof action.slug !== 'string' || !textFits(action.slug, 128) || typeof action.name !== 'string' || !textFits(action.name, 256) || typeof action.description !== 'string' || !textFits(action.description, 2048) || typeof action.code !== 'string' || action.code.length > MAX_CODE_LENGTH || typeof action.requiresConfirmation !== 'boolean' || !Array.isArray(action.inputFields) || action.inputFields.length > MAX_INPUT_FIELDS) return false;
  const actionKeys = ['id','slug','name','description','code','requiresConfirmation','inputFields','order','createdAt','updatedAt','integrationId'];
  const fieldKeys = ['id','slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength','createdAt','updatedAt','actionId'];
  if (Object.keys(action).some(k => !actionKeys.includes(k) && action[k] != null)) return false;
  return action.inputFields.every(f => f && !Object.keys(f).some(k => !fieldKeys.includes(k) && f[k] != null) && typeof f.slug === 'string' && textFits(f.slug, 128) && typeof f.label === 'string' && textFits(f.label, 256) && typeof f.type === 'string' && textFits(f.type, 64) && textFits(f.description, 1024) && textFits(f.placeholder, 512) && textFits(f.jsonSchema, 20000) && typeof f.required === 'boolean' && (f.options == null || (Array.isArray(f.options) && f.options.length <= 250 && f.options.every(o => o && !Object.keys(o).some(k => !['label','value','id','createdAt','updatedAt'].includes(k) && o[k] != null) && typeof o.label === 'string' && textFits(o.label, 256) && typeof o.value === 'string' && textFits(o.value, 256)))));
}

function inputFieldDetail(field) {
  if (!field || typeof field !== 'object') {
    throw new Error('Integration detail contained an invalid input-field definition');
  }
  return {
    // IDs are target-local metadata. Keep them for edit/readback, but do not hash
    // or copy them across workspaces as portable action content.
    ...(field.id != null ? { id: field.id } : {}),
    slug: boundedText(field.slug, 128),
    label: boundedText(field.label, 256),
    type: boundedText(field.type, 64),
    description: boundedText(field.description, 1024),
    placeholder: boundedText(field.placeholder, 512),
    required: field.required,
    order: field.order,
    options: Array.isArray(field.options)
      ? field.options.slice(0, 250).map((option) => ({
        ...(option?.id != null ? { id: option.id } : {}),
        label: boundedText(option?.label, 256),
        value: boundedText(option?.value, 256),
      }))
      : null,
    allowMultiSelect: field.allowMultiSelect,
    allowMultiFile: field.allowMultiFile,
    contextActionId: field.contextActionId,
    jsonSchema: boundedText(field.jsonSchema, 20000),
    maxLength: field.maxLength,
  };
}

function actionDetail(action, inventoryIncomplete) {
  if (!action || typeof action !== 'object') {
    throw new Error('Integration detail contained an invalid action definition');
  }
  if (action.code != null && typeof action.code !== 'string') {
    throw new Error(`Action "${action.id}" contained invalid code`);
  }
  if (typeof action.code === 'string' && action.code.length > MAX_CODE_LENGTH) {
    throw new Error(`Action "${action.id}" code exceeds Langdock's documented ${MAX_CODE_LENGTH}-character limit`);
  }
  const inputFields = Array.isArray(action.inputFields) ? action.inputFields : [];
  return {
    id: action.id,
    name: boundedText(action.name, 256),
    slug: boundedText(action.slug, 128),
    description: boundedText(action.description),
    code: action.code ?? null,
    order: action.order,
    requiresConfirmation: action.requiresConfirmation,
    inputFields: inputFields.slice(0, MAX_INPUT_FIELDS).map(inputFieldDetail),
    inputFieldsTruncated: inputFields.length > MAX_INPUT_FIELDS || action.inputFieldsTruncated === true ||
      (action.inputFieldCount != null && (!Number.isInteger(action.inputFieldCount) || action.inputFieldCount !== inputFields.length)),
    transferComplete: !inventoryIncomplete && transferComplete(action),
    transferDigest: !inventoryIncomplete && transferComplete(action) ? digestAction(action) : null,
  };
}

function triggerDetail(trigger) {
  if (!trigger || typeof trigger !== 'object') {
    throw new Error('Integration detail contained an invalid trigger definition');
  }
  return {
    id: trigger.id,
    name: boundedText(trigger.name, 256),
    slug: boundedText(trigger.slug, 128),
    description: boundedText(trigger.description),
  };
}

requireUuid(integrationId, 'Integration ID');

const response = await ld.request({
  url: `${baseUrl}/integrations/v1/${encodeURIComponent(integrationId)}`,
  method: 'GET',
  headers: {
    Authorization: `Bearer ${data.auth.apiKey}`,
    'Content-Type': 'application/json',
  },
});

if (response.status !== 200) {
  throw new Error(`Failed to get integration (${response.status}): ${formatError(response)}`);
}

const integration = response.json && response.json.integration;
if (!integration || typeof integration !== 'object') {
  throw new Error('Integration detail response did not include an integration object');
}
if (integration.id !== integrationId) {
  throw new Error('Integration detail response did not match the requested integration');
}

if (!Array.isArray(integration.actions)) throw new Error('Integration detail response did not include an actions array');
const actions = integration.actions;
// An explicit continuation, opaque pagination schema, or mismatched count makes
// the fetched inventory unsafe to treat as exhaustive. Missing markers still do
// not prove completeness; provider pagination semantics remain unverified.
function knownIncomplete(container, returnedCount) {
  if (!container || typeof container !== 'object') return true;
  if (container.actionsTruncated != null && container.actionsTruncated !== false) return true;
  if (container.hasMore != null && container.hasMore !== false) return true;
  for (const key of ['nextCursor','nextPage','nextPageToken','continuationToken','nextLink','@odata.nextLink']) {
    if (container[key] != null && container[key] !== '') return true;
  }
  if (container.actionCount != null && (!Number.isInteger(container.actionCount) || container.actionCount < 0 || container.actionCount !== returnedCount)) return true;
  if (container.pagination != null || container.pageInfo != null) return true;
  if (container.links != null && (typeof container.links !== 'object' || Array.isArray(container.links) || (container.links.next != null && container.links.next !== ''))) return true;
  return false;
}
const actionsTruncated = actions.length > MAX_ACTIONS || knownIncomplete(integration, actions.length) || knownIncomplete(response.json, actions.length);
const triggers = Array.isArray(integration.triggers) ? integration.triggers : [];
return {
  id: integration.id,
  name: boundedText(integration.name, 256),
  description: boundedText(integration.description),
  authType: boundedText(integration.authType, 64),
  integrationType: boundedText(integration.integrationType, 64),
  actions: actions.slice(0, MAX_ACTIONS).map(action => actionDetail(action, actionsTruncated)),
  actionCount: actions.length,
  // actionCount counts only the locally received array, not the server total.
  actionsTruncated,
  upstreamActionCount: Number.isInteger(integration.actionCount) ? integration.actionCount :
    Number.isInteger(response.json?.actionCount) ? response.json.actionCount : null,
  inventoryCompleteness: actionsTruncated ? 'incomplete' : 'unknown',
  triggers: triggers.slice(0, MAX_ACTIONS).map(triggerDetail),
  triggersTruncated: triggers.length > MAX_ACTIONS,
};
