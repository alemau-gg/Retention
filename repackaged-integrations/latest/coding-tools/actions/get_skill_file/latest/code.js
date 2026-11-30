const skillId = data.input.skillId;
const path = data.input.path;
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_PATH_LENGTH = 255;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_ERROR_LENGTH = 2000;
const ALLOWED_EXTENSIONS = new Set([
  '.md', '.mdx', '.txt', '.py', '.sh', '.js', '.ts', '.json', '.yaml',
  '.yml', '.toml', '.csv', '.sql', '.xml', '.xsd', '.html', '.css', '.svg',
]);

function safeError(_value) { return 'Provider details suppressed to protect credentials'; }

if (typeof skillId !== 'string' || !UUID_RE.test(skillId)) {
  throw new Error('Skill ID must be a UUID');
}if (typeof path !== 'string' || path.length < 1 || path.length > MAX_PATH_LENGTH) {
  throw new Error(`Skill file path must be 1-${MAX_PATH_LENGTH} characters`);
}
if (
  path.startsWith('/') ||
  path.startsWith('\\') ||
  /^[a-zA-Z]:/.test(path) ||
  /[\u0000-\u001f\u007f]/.test(path) ||
  path.includes('\\')
) {
  throw new Error('Skill file path must be a relative path without control characters or backslashes');
}

const segments = path.split('/');
if (segments.some((segment) => segment.length === 0 || segment === '..' || segment === '.')) {
  throw new Error('Skill file path must not contain empty or dot segments');
}
const extension = path.slice(path.lastIndexOf('.')).toLowerCase();
if (!ALLOWED_EXTENSIONS.has(extension)) {
  throw new Error(`Skill file extension is not readable; allowed extensions: ${[...ALLOWED_EXTENSIONS].join(', ')}`);
}

function formatError(_response) { return 'Provider details suppressed to protect credentials'; }

function utf8ByteLength(value) {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const codePoint = value.codePointAt(index);
    if (codePoint >= 0xd800 && codePoint <= 0xdfff) throw new Error('Skill file contains invalid UTF-8 text');
    if (codePoint > 0xffff) index += 1;
    if (codePoint <= 0x7f) bytes += 1;
    else if (codePoint <= 0x7ff) bytes += 2;
    else if (codePoint <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

let response;
try { response = await ld.request({
  url: `${baseUrl}/skills/v1/${encodeURIComponent(skillId)}/files?path=${encodeURIComponent(path)}`,
  method: 'GET',
  headers: {
    Authorization: `Bearer ${data.auth.apiKey}`,
    'Content-Type': 'application/json',
  },
}); } catch (_error) { throw new Error('Read failed; provider details suppressed'); }

if (!response || response.status !== 200) {
  throw new Error(`Failed to get skill file (${Number.isInteger(response?.status) ? response.status : 'unknown'}): ${formatError(response)}`);
}

const file = response.json;
if (!file || typeof file !== 'object' || typeof file.content !== 'string') {
  throw new Error('Skill file response did not include UTF-8 content');
}
if (file.path !== path || file.extension !== extension) {
  throw new Error('Skill file response did not match the requested path or extension');
}
const contentBytes = utf8ByteLength(file.content);
if (
  !Number.isInteger(file.sizeBytes) ||
  file.sizeBytes < 0 ||
  file.sizeBytes > MAX_FILE_BYTES ||
  file.sizeBytes !== contentBytes ||
  contentBytes > MAX_FILE_BYTES
) {
  throw new Error(`Skill file exceeds the documented ${MAX_FILE_BYTES}-byte response limit`);
}

return {
  path: file.path,
  sizeBytes: file.sizeBytes,
  extension: file.extension,
  hasScript: file.hasScript,
  sha256: file.sha256,
  content: file.content,
};
