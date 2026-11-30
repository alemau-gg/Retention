const agentId = data.input.agentId;
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_INSTRUCTION_LENGTH = 100000;
const MAX_ACTIONS = 250;
const MAX_INPUT_FIELDS = 250;
const MAX_TEXT_LENGTH = 2048;
const MAX_ERROR_LENGTH = 2000;

if (typeof agentId !== 'string' || !UUID_RE.test(agentId)) {
  throw new Error('Agent ID must be a UUID');
}
function boundedText(value, maxLength = MAX_TEXT_LENGTH) {
  if (value == null) return null;
  if (typeof value !== 'string') return null;
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function safeError(_value) { return 'Provider details suppressed to protect credentials'; }

function formatError(_response) { return 'Provider details suppressed to protect credentials'; }

function inputFieldDetail(field) {
  if (!field || typeof field !== 'object') {
    throw new Error('Agent detail contained an invalid input-field definition');
  }
  return {
    type: boundedText(field.type, 64),
    label: boundedText(field.label, 256),
    description: boundedText(field.description, 1024),
    required: field.required,
    order: field.order,
  };
}

let response;
try { response = await ld.request({
  url: `${baseUrl}/agent/v1/get?agentId=${encodeURIComponent(agentId)}`,
  method: 'GET',
  headers: {
    Authorization: `Bearer ${data.auth.apiKey}`,
    'Content-Type': 'application/json',
  },
}); } catch (_error) { throw new Error('Read failed; provider details suppressed'); }

if (!response || response.status !== 200) {
  throw new Error(`Failed to get agent (${Number.isInteger(response?.status) ? response.status : 'unknown'}): ${formatError(response)}`);
}

const agent = response.json && response.json.agent;
if (!agent || typeof agent !== 'object') {
  throw new Error('Agent detail response did not include an agent object');
}
if (agent.id !== agentId) {
  throw new Error('Agent detail response did not match the requested agent');
}
if (agent.instruction != null && typeof agent.instruction !== 'string') {
  throw new Error('Agent detail response contained invalid instructions');
}
if (typeof agent.instruction === 'string' && agent.instruction.length > MAX_INSTRUCTION_LENGTH) {
  throw new Error(`Agent instruction exceeds the ${MAX_INSTRUCTION_LENGTH}-character response bound`);
}

const actions = Array.isArray(agent.actions) ? agent.actions : null;
const inputFields = Array.isArray(agent.inputFields) ? agent.inputFields : null;
const conversationStarters = Array.isArray(agent.conversationStarters)
  ? agent.conversationStarters
  : null;
const attachments = Array.isArray(agent.attachments) ? agent.attachments : null;
const knowledgeFolderIds = Array.isArray(agent.knowledgeFolderIds) ? agent.knowledgeFolderIds : null;
return {
  id: agent.id,
  name: boundedText(agent.name, 256),
  description: boundedText(agent.description, 1024),
  instruction: agent.instruction ?? null,
  emojiIcon: boundedText(agent.emojiIcon, 32),
  model: boundedText(agent.model, 256),
  temperature: agent.temperature,
  conversationStarters: conversationStarters && conversationStarters.slice(0, 50).map((starter) => boundedText(starter, 2048)),
  conversationStartersAvailable: conversationStarters !== null,
  conversationStartersTruncated: conversationStarters === null ? null : conversationStarters.length > 50,
  inputType: agent.inputType,
  webSearchEnabled: agent.webSearchEnabled,
  imageGenerationEnabled: agent.imageGenerationEnabled,
  canvasEnabled: agent.canvasEnabled,
  extendedThinking: agent.extendedThinking,
  actions: actions && actions.slice(0, MAX_ACTIONS).map((action) => {
    if (!action || typeof action !== 'object') {
      throw new Error('Agent detail contained an invalid action definition');
    }
    return {
      actionId: action.actionId,
      requiresConfirmation: action.requiresConfirmation,
    };
  }),
  actionsAvailable: actions !== null,
  actionsTruncated: actions === null ? null : actions.length > MAX_ACTIONS,
  inputFields: inputFields && inputFields.slice(0, MAX_INPUT_FIELDS).map(inputFieldDetail),
  inputFieldsAvailable: inputFields !== null,
  inputFieldsTruncated: inputFields === null ? null : inputFields.length > MAX_INPUT_FIELDS,
  attachments: attachments && attachments.slice(0, MAX_ACTIONS),
  attachmentsAvailable: attachments !== null,
  attachmentsTruncated: attachments === null ? null : attachments.length > MAX_ACTIONS,
  knowledgeFolderIds: knowledgeFolderIds && knowledgeFolderIds.slice(0, MAX_ACTIONS),
  knowledgeFolderIdsAvailable: knowledgeFolderIds !== null,
  knowledgeFolderIdsTruncated: knowledgeFolderIds === null ? null : knowledgeFolderIds.length > MAX_ACTIONS,
  createdAt: agent.createdAt,
  updatedAt: agent.updatedAt,
  owner: agent.owner && typeof agent.owner === 'object'
    ? {
      id: agent.owner.id,
      name: boundedText(agent.owner.name, 256),
      email: boundedText(agent.owner.email, 320),
    }
    : null,
  note: 'A null collection is unavailable, not empty. A default read does not by itself prove publication or show the complete target draft. The documented Agent API exposes get-by-ID, not a workspace-wide list_agents endpoint.',
};
