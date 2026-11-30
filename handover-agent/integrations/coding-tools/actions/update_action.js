const integrationId = data.input.integrationId;
const actionId = data.input.actionId;
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-zA-Z0-9_-]{1,100}$/;
const fieldKeys = ['slug','label','type','description','placeholder','required','order','options','allowMultiSelect','allowMultiFile','contextActionId','jsonSchema','maxLength'];
const fieldMetadata = ['id','createdAt','updatedAt','actionId'];
const optionMetadata = ['id','createdAt','updatedAt'];
const actionKeys = ['id','slug','name','description','code','inputFields','requiresConfirmation','order','createdAt','updatedAt','integrationId'];
const bindings = [data.auth.devIntegrationId, data.auth.etsIntegrationId, data.auth.productionIntegrationId];
if (typeof integrationId !== 'string' || !UUID.test(integrationId)) throw new Error('Integration ID must be a UUID');
if (bindings.some(id => typeof id !== 'string' || !UUID.test(id)) || new Set(bindings.map(id => id.toLowerCase())).size !== 3) throw new Error('Configured Dev, Early Test and Production integration IDs must be valid and distinct; no write was attempted');
if (integrationId.toLowerCase() !== data.auth.devIntegrationId.toLowerCase()) throw new Error('Integration ID must match the configured Dev integration binding; no write was attempted');
if (typeof actionId !== 'string' || !UUID.test(actionId)) throw new Error('Action ID must be a UUID');
const headers = { Authorization: `Bearer ${data.auth.apiKey}`, 'Content-Type': 'application/json' };
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function validateFields(fields) {
  if (!Array.isArray(fields) || fields.length > 250) return false;
  const slugs = new Set();
  for (const f of fields) {
    if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(f).some(k => ![...fieldKeys,...fieldMetadata].includes(k) && f[k] != null)) return false;
    if (typeof f.slug !== 'string' || !SLUG.test(f.slug) || slugs.has(f.slug) || typeof f.label !== 'string' || !f.label || typeof f.type !== 'string' || !f.type || typeof f.required !== 'boolean') return false;
    slugs.add(f.slug);
    if (f.description != null && typeof f.description !== 'string' || f.placeholder != null && typeof f.placeholder !== 'string' || f.jsonSchema != null && typeof f.jsonSchema !== 'string') return false;
    if (f.order != null && !Number.isInteger(f.order) || f.maxLength != null && !Number.isInteger(f.maxLength)) return false;
    if (f.allowMultiSelect != null && typeof f.allowMultiSelect !== 'boolean' || f.allowMultiFile != null && typeof f.allowMultiFile !== 'boolean') return false;
    if (f.contextActionId != null && (typeof f.contextActionId !== 'string' || !UUID.test(f.contextActionId))) return false;
    if (f.options != null && (!Array.isArray(f.options) || f.options.length > 250 || f.options.some(o => !o || typeof o !== 'object' || Array.isArray(o) || typeof o.label !== 'string' || typeof o.value !== 'string' || Object.keys(o).some(k => !['label','value',...optionMetadata].includes(k) && o[k] != null)))) return false;
  }
  return true;
}
function validateAction(a) {
  return !!a && typeof a === 'object' && !Array.isArray(a) &&
    !Object.keys(a).some(k => !actionKeys.includes(k) && a[k] != null) &&
    typeof a.id === 'string' && UUID.test(a.id) && typeof a.slug === 'string' && SLUG.test(a.slug) &&
    typeof a.name === 'string' && !!a.name && typeof a.description === 'string' &&
    typeof a.code === 'string' && a.code.length <= 150000 && typeof a.requiresConfirmation === 'boolean' && validateFields(a.inputFields);
}
// Preserve all writable field semantics. Missing optional properties and null are equivalent;
// required properties are validated separately and never defaulted to false/empty.
function comparableFields(fields) {
  return fields.map(f => Object.fromEntries(fieldKeys.map(k => [k, f[k] == null ? null : k === 'options' ? f[k].map(o => ({label:o.label,value:o.value})) : f[k]])));
}
function identityPreserved(expected, actual) {
  // When the API gave us field/option IDs, require their preservation. A newly supplied
  // field without an ID may receive one; its full writable schema is still compared.
  for (let i=0; i<expected.length; i++) {
    const e=expected[i], a=actual[i];
    if (!a || (e.id != null && e.id !== a.id)) return false;
    if (Array.isArray(e.options)) for (let j=0; j<e.options.length; j++) if (e.options[j].id != null && (!a.options || !a.options[j] || e.options[j].id !== a.options[j].id)) return false;
  }
  return true;
}
async function request(req) { try { return await ld.request(req); } catch (_error) { return null; } }
function readableIntegration(r) {
  const integration = r && r.status === 200 && r.json && r.json.integration;
  return integration && integration.id === integrationId && Array.isArray(integration.actions) && integration.actionsTruncated !== true && (integration.actionCount == null || integration.actionCount === integration.actions.length) ? integration : null;
}
const beforeResponse = await request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(integrationId)}`, method: 'GET', headers });
const before = readableIntegration(beforeResponse);
if (!before) throw new Error('Pre-update Dev read failed or was incomplete; nothing was changed. Provider details suppressed.');
const matches = before.actions.filter(a => a && a.id === actionId);
if (matches.length !== 1 || !validateAction(matches[0])) throw new Error('The Dev action was missing, ambiguous, incomplete, or contained unsupported properties; nothing was changed.');
const previousAction = matches[0];
const previousPayload = { name: previousAction.name, description: previousAction.description, code: previousAction.code, inputFields: previousAction.inputFields, requiresConfirmation: previousAction.requiresConfirmation };
const body = { ...previousPayload };
for (const key of ['name','description','code','inputFields','requiresConfirmation']) if (data.input[key] != null) body[key] = data.input[key];
const intended = { ...previousAction, ...body };
if (!validateAction(intended)) throw new Error('The requested Dev action update is incomplete, invalid, or contains unsupported properties; nothing was changed.');
// A replacement field list must retain any known IDs for retained fields and options.
// This avoids silently discarding identities merely because the caller omitted them.
for (const oldField of previousAction.inputFields) {
  const retained = body.inputFields.find(f => f.slug === oldField.slug);
  if (!retained) continue; // An explicit complete replacement may remove a field.
  if (oldField.id != null && retained.id !== oldField.id) throw new Error('The requested field replacement does not preserve an existing field ID; nothing was changed.');
  if (Array.isArray(oldField.options) && Array.isArray(retained.options)) {
    for (const oldOption of oldField.options) {
      const sameOption = retained.options.find(o => o.label === oldOption.label && o.value === oldOption.value);
      if (sameOption && oldOption.id != null && sameOption.id !== oldOption.id) throw new Error('The requested field replacement does not preserve an existing option ID; nothing was changed.');
    }
  }
}
const rollbackPayload = { integrationId, actionId, ...previousPayload };
const failed = (phase, message) => ({ success:false, phase, outcome:'uncertain', integrationId, actionId, previousAction, rollbackPayload, message: `${message} Inspect the Dev action before retrying; no automatic rollback was attempted.` });
const writeResponse = await request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(integrationId)}/actions/${encodeURIComponent(actionId)}`, method:'PUT', headers, body:JSON.stringify(body) });
if (!writeResponse || ![200,204].includes(writeResponse.status)) return failed('write', 'The Dev update failed or its outcome is uncertain; provider details suppressed.');
const afterResponse = await request({ url: `${baseUrl}/integrations/v1/${encodeURIComponent(integrationId)}`, method:'GET', headers });
const after = readableIntegration(afterResponse);
if (!after) return failed('verification', 'The Dev update was sent but could not be verified; provider details suppressed.');
const afterMatches = after.actions.filter(a => a && a.id === actionId);
const updatedAction = afterMatches.length === 1 ? afterMatches[0] : null;
if (!validateAction(updatedAction) || updatedAction.slug !== previousAction.slug) return failed('verification', 'The Dev update was sent but the action identity or complete stored definition could not be verified.');
const mismatches = ['name','description','code','requiresConfirmation'].filter(k => body[k] !== updatedAction[k]);
if (stable(comparableFields(body.inputFields)) !== stable(comparableFields(updatedAction.inputFields)) || !identityPreserved(body.inputFields, updatedAction.inputFields)) mismatches.push('inputFields');
if (mismatches.length) return { ...failed('verification', 'The Dev update was sent but stored values differ or are incomplete.'), mismatches };
return { success:true, integrationId, id:updatedAction.id, actionId, name:updatedAction.name, slug:updatedAction.slug, updatedAction, previousAction, rollbackPayload };
