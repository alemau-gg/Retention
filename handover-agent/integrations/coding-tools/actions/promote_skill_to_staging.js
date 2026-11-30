// Offline-designed transfer. Provider list/import semantics and workspace identity are not verified.
// A native action confirmation is required in addition to the Production acceptance record.
const input = data.input || {};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH = /^[a-f0-9]{64}$/i;
const EXTENSIONS = new Set(['.md','.mdx','.txt','.py','.sh','.js','.ts','.json','.yaml','.yml','.toml','.csv','.sql','.xml','.xsd','.html','.css','.svg']);
const MAX_FILES = 199; // plus generated SKILL.md, for the legacy 200-file import limit
const MAX_FILE_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024; // conservative offline handoff guard, not a provider limit
const baseUrl = (data.auth.baseUrl || 'https://api.langdock.com').replace(/\/+$/, '');
const headers = { Authorization: `Bearer ${data.auth.apiKey}`, 'Content-Type': 'application/json' };
function asObject(value, label) {
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch (_) { throw new Error(`${label} must be a JSON object`); } }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value;
}
function uuid(value, label) { if (typeof value !== 'string' || !UUID.test(value)) throw new Error(`${label} must be a UUID`); }
function id(value) { return value.toLowerCase(); }
const { sourceEnvironment, sourceSkillId, targetEnvironment, targetSkillId, sourceMode, sourceVerified, productionAcceptance } = input;
uuid(sourceSkillId, 'Source skill ID'); uuid(targetSkillId, 'Target skill ID');
const bindings = asObject(data.auth.skillEnvironmentBindings, 'Configured skill environment bindings');
const environments = ['Dev', 'Early Test Series', 'Production'];
const known = new Set();
for (const env of environments) {
  if (!Array.isArray(bindings[env])) throw new Error(`Configured bindings must include a ${env} array`);
  for (const value of bindings[env]) { uuid(value, `Configured ${env} skill ID`); if (known.has(id(value))) throw new Error('Configured skill environment IDs must be distinct'); known.add(id(value)); }
}
if (Object.keys(bindings).some(k => !environments.includes(k))) throw new Error('Unknown configured skill environment');
if (!['Early Test Series','Production'].includes(targetEnvironment)) throw new Error('Target must be Early Test Series or Production');
const requiredSourceEnvironment = targetEnvironment === 'Production' ? 'Early Test Series' : 'Dev';
if (sourceEnvironment !== requiredSourceEnvironment) throw new Error(`Target requires a ${requiredSourceEnvironment} source`);
if (!bindings[sourceEnvironment].some(x => id(x) === id(sourceSkillId)) || !bindings[targetEnvironment].some(x => id(x) === id(targetSkillId))) throw new Error('Source or target skill ID does not match configured environment binding');
if (id(sourceSkillId) === id(targetSkillId)) throw new Error('Source and target must differ');
if (sourceMode !== 'same-key' && sourceMode !== 'supplied') throw new Error('sourceMode must be same-key or supplied');
if (sourceVerified !== true) throw new Error('Complete source must be independently verified before promotion');
if (targetEnvironment === 'Production' && (typeof productionAcceptance !== 'string' || !productionAcceptance.trim())) throw new Error('Record human Early Test acceptance before Production promotion');
const integrationBindings = asObject(data.auth.skillIntegrationEnvironmentBindings, 'Configured skill integration environment bindings');
const integrationEnvironments = ['Dev','Early Test Series','Production','Shared'];
const boundIntegrations = new Set();
for (const env of integrationEnvironments) {
  if (!Array.isArray(integrationBindings[env])) throw new Error(`Configured integration bindings must include a ${env} array`);
  for (const value of integrationBindings[env]) { uuid(value, `Configured ${env} integration ID`); if (boundIntegrations.has(id(value))) throw new Error('Configured integration environment IDs must be distinct'); boundIntegrations.add(id(value)); }
}
if (Object.keys(integrationBindings).some(k => !integrationEnvironments.includes(k))) throw new Error('Unknown integration binding environment');
function isBoundIntegration(value, env) { return [...integrationBindings[env], ...integrationBindings.Shared].some(candidate => id(candidate) === id(value)); }
const mappings = asObject(input.integrationMappings, 'Integration mappings');
const mappingById = new Map();
for (const [source, target] of Object.entries(mappings)) {
  uuid(source, 'Source integration mapping'); uuid(target, 'Target integration mapping');
  if (mappingById.has(id(source))) throw new Error('Duplicate source integration mapping');
  mappingById.set(id(source), target);
}
function utf8Bytes(text) { return Array.from(Buffer.from(text, 'utf8')); }
function validText(value, label, max) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0') || Buffer.from(value, 'utf8').toString('utf8') !== value) throw new Error(`${label} is unreadable, malformed or too large`);
}
function pathInfo(path) {
  validText(path, 'File path', 254); // get_skill clips at 255: reject ambiguous boundary
  if (!path || path.startsWith('/') || path.startsWith('\\') || /^[a-zA-Z]:/.test(path) || path.includes('\\') || /[\u0000-\u001f\u007f]/.test(path) || path.split('/').some(s => !s || s === '.' || s === '..')) throw new Error('Invalid relative file path');
  const dot = path.lastIndexOf('.'); const extension = dot >= 0 ? path.slice(dot).toLowerCase() : '';
  if (!EXTENSIONS.has(extension)) throw new Error('Unsupported or binary file type; no files were replaced');
  return extension;
}
// A deliberately small YAML subset: preserve reviewed blocks rather than round-trip
// unknown YAML with an incomplete parser. Unsupported/ambiguous syntax stops transfer.
function parseRoot(snapshot, label) {
  const text = snapshot.rootFile.content;
  const eol = text.startsWith('---\r\n') ? '\r\n' : text.startsWith('---\n') ? '\n' : null;
  if (!eol) throw new Error(`${label} SKILL.md must start with frontmatter`);
  const end = text.indexOf(`${eol}---${eol}`,3 + eol.length);
  if (end < 0) throw new Error(`${label} SKILL.md frontmatter is incomplete`);
  const lines = text.slice(3 + eol.length,end).split(eol), body = text.slice(end + eol.length + 3 + eol.length);
  if (body !== snapshot.skill.instructions) throw new Error(`${label} SKILL.md body does not match instructions exactly`);
  const blocks = new Map(); let current = null;
  for (const line of lines) {
    if (line.includes('\r') || line.includes('\t') || /(^|[\s\[\]{},:])[&*!][^\s]/.test(line)) throw new Error(`${label} SKILL.md contains unsupported YAML syntax`);
    const match = /^([a-z][a-z0-9_-]*):(?:\s|$)/.exec(line);
    if (match) {
      if (blocks.has(match[1])) throw new Error(`${label} SKILL.md has duplicate YAML keys`);
      current = match[1]; blocks.set(current,[line]);
    } else if (current && (line === '' || /^  +\S/.test(line))) blocks.get(current).push(line);
    else throw new Error(`${label} SKILL.md uses unsupported frontmatter syntax`);
  }
  function scalar(key, required) {
    const block = blocks.get(key); if (!block) { if (required) throw new Error(`${label} SKILL.md missing ${key}`); return null; }
    const v = block[0].slice(key.length + 1).trim();
    if (['>-','>','|-','|'].includes(v)) {
      if (block.length < 2 || block.slice(1).some(l => !/^  +\S/.test(l))) throw new Error(`${label} SKILL.md has unsupported multiline scalar`);
      const indent = Math.min(...block.slice(1).map(l => /^ */.exec(l)[0].length));
      const parts = block.slice(1).map(l => l.slice(indent));
      return parts.join(v[0] === '>' ? ' ' : '\n') + (v.length === 1 ? '\n' : '');
    }
    if (block.length !== 1) throw new Error(`${label} SKILL.md has unsupported scalar continuation`);
    if (v.startsWith('"')) { try { const parsed = JSON.parse(v); if (typeof parsed !== 'string') throw 0; return parsed; } catch (_) { throw new Error(`${label} SKILL.md has invalid quoted scalar`); } }
    if (v.startsWith("'")) {
      if (v.length < 2 || !v.endsWith("'")) throw new Error(`${label} SKILL.md has invalid quoted scalar`);
      const inside = v.slice(1,-1);
      for (let i=0; i<inside.length; i++) if (inside[i] === "'") { if (inside[i+1] !== "'") throw new Error(`${label} SKILL.md has invalid quoted scalar`); i++; }
      return inside.replace(/''/g,"'");
    }
    if (!v || /^(?:true|false|null|yes|no|on|off|\.inf|\.nan)$/i.test(v) || /^[0-9+\-~!&*?|>@`%'"]/.test(v) || /(^[\[\]{},#]|:\s|\s#|\s$)/.test(v)) throw new Error(`${label} SKILL.md has unsupported plain scalar`);
    return v;
  }
  if (scalar('name',true) !== snapshot.skill.name || (blocks.has('slug') && scalar('slug',false) !== snapshot.skill.slug) || scalar('description',true) !== snapshot.skill.description) throw new Error(`${label} SKILL.md metadata differs from skill details`);
  return {eol,body,blocks};
}
function mergeRoot(source, target) {
  const s = parseRoot(source,'Source'), t = parseRoot(target,'Target');
  if (s.eol !== t.eol) throw new Error('Source and target SKILL.md frontmatter line endings differ; nothing was changed');
  const output = [];
  for (const [key, block] of s.blocks) {
    if (key === 'name') output.push(`name: ${JSON.stringify(target.skill.name)}`);
    else if (key === 'slug') output.push(`slug: ${JSON.stringify(target.skill.slug)}`);
    else if (key === 'description') output.push(...block);
    else {
      if (t.blocks.has(key) && !same(block,t.blocks.get(key))) throw new Error(`Conflicting unsupported SKILL.md metadata field ${key}; nothing was changed`);
      output.push(...block);
    }
  }
  if (!s.blocks.has('slug')) output.push(`slug: ${JSON.stringify(target.skill.slug)}`);
  for (const [key,block] of t.blocks) if (!s.blocks.has(key) && key !== 'name' && key !== 'slug' && key !== 'description') output.push(...block);
  return ['---', ...output, '---', ''].join(s.eol) + s.body;
}

function skillSnapshot(raw, label, expectedId) {
  const snap = asObject(raw, label), skill = asObject(snap.skill, `${label} skill`);
  const allowedSkillFields = new Set(['id','name','slug','description','instructions','integrationIds','integrationIdsAvailable','integrationIdsTruncated','createdAt','updatedAt']);
  if (Object.keys(skill).some(key => !allowedSkillFields.has(key) && skill[key] != null)) throw new Error(`${label} contains unsupported skill metadata; nothing was changed`);
  uuid(skill.id, `${label} skill ID`);
  if (id(skill.id) !== id(expectedId)) throw new Error(`${label} identity does not match`);
  for (const [key, max] of [['name',63],['slug',99],['description',1023],['instructions',50000]]) validText(skill[key], `${label} ${key}`, max);
  if (!skill.name || !/^[a-z0-9-]+$/.test(skill.slug)) throw new Error(`${label} requires an intact name and safe slug`);
  if (!Array.isArray(skill.integrationIds) || skill.integrationIdsAvailable !== true || skill.integrationIdsTruncated !== false || skill.integrationIds.length > 249) throw new Error(`${label} integrations are unavailable or truncated`);
  const integrationSet = new Set(); for (const value of skill.integrationIds) { uuid(value, `${label} integration ID`); if (integrationSet.has(id(value))) throw new Error(`${label} has duplicate integration IDs`); integrationSet.add(id(value)); }
  if (snap.filesAvailable !== true || snap.filesTruncated !== false || snap.filesComplete !== true || !Array.isArray(snap.files) || snap.fileCount !== snap.files.length || snap.files.length > MAX_FILES) throw new Error(`${label} files are unavailable, incomplete or truncated`);
  const paths = new Set(['skill.md']); let total = 0;
  const files = snap.files.map(f => {
    if (!f || typeof f !== 'object') throw new Error(`${label} contains an invalid file`);
    pathInfo(f.path);
    if (paths.has(f.path.toLowerCase())) throw new Error(`${label} has duplicate or case-colliding paths`);
    paths.add(f.path.toLowerCase());
    validText(f.content, `${label} file`, MAX_FILE_BYTES);
    const len = Buffer.byteLength(f.content, 'utf8'); total += len;
    if (!Number.isInteger(f.sizeBytes) || f.sizeBytes !== len || len > MAX_FILE_BYTES || !HASH.test(f.sha256 || '') || sha256(f.content) !== f.sha256.toLowerCase()) throw new Error(`${label} file size or SHA-256 does not match UTF-8 bytes`);
    return { path: f.path, content: f.content, sizeBytes: len, sha256: f.sha256.toLowerCase() };
  });
  const root = asObject(snap.rootFile, `${label} root file`);
  if (root.path !== 'SKILL.md') throw new Error(`${label} needs the exact root SKILL.md`);
  validText(root.content, `${label} root file`, MAX_FILE_BYTES);
  const rootBytes = Buffer.byteLength(root.content, 'utf8'); total += rootBytes;
  if (root.sizeBytes !== rootBytes || rootBytes > MAX_FILE_BYTES || !HASH.test(root.sha256 || '') || sha256(root.content) !== root.sha256.toLowerCase()) throw new Error(`${label} root file size or SHA-256 does not match UTF-8 bytes`);
  if (total > MAX_TOTAL_BYTES) throw new Error(`${label} exceeds the conservative total payload limit`);
  const normalized = { skill: { id: skill.id, name: skill.name, slug: skill.slug, description: skill.description, instructions: skill.instructions, integrationIds: skill.integrationIds.slice() }, files, rootFile: {path:'SKILL.md',content:root.content,sizeBytes:rootBytes,sha256:root.sha256.toLowerCase()} };
  parseRoot(normalized, label);
  return normalized;
}
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
function comparable(s) {
  return { skill: { ...s.skill, id: id(s.skill.id), integrationIds: s.skill.integrationIds.map(id).sort() }, files: s.files.slice().sort((a,b) => a.path.localeCompare(b.path)), rootFile:s.rootFile };
}
function same(a,b) { return stable(a) === stable(b); }
function incompletePage(value, allowCursor = false) {
  if (!value || typeof value !== 'object') return true;
  if (value.hasMore != null && value.hasMore !== false) return true;
  for (const key of ['nextCursor','nextPage','nextPageToken','continuationToken','nextLink','@odata.nextLink']) if (!(allowCursor && key === 'nextCursor') && value[key] != null && value[key] !== '') return true;
  // Unknown nested pagination schemas cannot safely establish an exhaustive inventory.
  if (value.pagination != null || value.pageInfo != null) return true;
  if (value.links != null && (typeof value.links !== 'object' || (value.links.next != null && value.links.next !== ''))) return true;
  return false;
}
async function requestRead(req) { try { return await ld.request(req); } catch (_) { throw new Error('Read failed; provider details suppressed'); } }
async function readSkill(skillId, label) {
  const response = await requestRead({ url: `${baseUrl}/skills/v1/${encodeURIComponent(skillId)}`, method: 'GET', headers });
  const body = response && response.json, skill = body && body.skill;
  if (!response || response.status !== 200 || !skill || typeof skill !== 'object' || !Array.isArray(body.files)) throw new Error(`${label} skill or its complete file list could not be read; provider details suppressed`);
  if ((['filesTruncated','truncated','isTruncated'].some(key => Object.prototype.hasOwnProperty.call(body,key) && body[key] !== false)) || (Object.prototype.hasOwnProperty.call(body,'fileCount') && (!Number.isInteger(body.fileCount) || body.fileCount !== body.files.length)) || (Object.prototype.hasOwnProperty.call(skill,'integrationIdsTruncated') && skill.integrationIdsTruncated !== false) || incompletePage(body)) throw new Error(`${label} response indicates incomplete files or integrations`);
  if (body.files.length > MAX_FILES + 1) throw new Error(`${label} exceeds file limit`);
  if (!Array.isArray(skill.integrationIds)) throw new Error(`${label} integration IDs unavailable`);
  const files = []; let rootFile = null;
  const seen = new Set();
  for (const file of body.files) {
    if (!file || typeof file !== 'object') throw new Error(`${label} file metadata missing`);
    const extension = pathInfo(file.path);
    if (seen.has(file.path.toLowerCase())) throw new Error(`${label} has duplicate or case-colliding paths`);
    seen.add(file.path.toLowerCase());
    if (!Number.isInteger(file.sizeBytes) || file.sizeBytes < 0 || file.sizeBytes > MAX_FILE_BYTES || !HASH.test(file.sha256 || '') || file.extension !== extension || typeof file.hasScript !== 'boolean') throw new Error(`${label} file metadata is incomplete`);
    const f = await requestRead({ url: `${baseUrl}/skills/v1/${encodeURIComponent(skillId)}/files?path=${encodeURIComponent(file.path)}`, method: 'GET', headers });
    const read = f && f.json;
    if (!f || f.status !== 200 || !read || read.path !== file.path || read.extension !== extension || typeof read.content !== 'string' || read.sizeBytes !== file.sizeBytes || (read.sha256 != null && String(read.sha256).toLowerCase() !== file.sha256.toLowerCase())) throw new Error(`${label} file could not be read completely; provider details suppressed`);
    const readFile = {path:file.path, sizeBytes:file.sizeBytes, sha256:file.sha256, content:read.content};
    if (file.path === 'SKILL.md') rootFile = readFile; else files.push(readFile);
  }
  if (!rootFile) {
    const f = await requestRead({url:`${baseUrl}/skills/v1/${encodeURIComponent(skillId)}/files?path=SKILL.md`,method:'GET',headers});
    const read = f && f.json;
    if (!f || f.status !== 200 || !read || read.path !== 'SKILL.md' || read.extension !== '.md' || typeof read.content !== 'string' || !Number.isInteger(read.sizeBytes) || !HASH.test(read.sha256 || '')) throw new Error(`${label} root SKILL.md is unavailable or incomplete`);
    rootFile = {path:'SKILL.md',sizeBytes:read.sizeBytes,sha256:read.sha256,content:read.content};
  }
  return skillSnapshot({skill:{...skill,integrationIdsAvailable:true,integrationIdsTruncated:false},files,rootFile,filesAvailable:true,filesTruncated:false,filesComplete:true,fileCount:files.length}, label, skillId);
}
let crcTable = null;
function crc32(bytes) {
  if (!crcTable) {
    crcTable = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

// Stored (uncompressed) ZIP; general-purpose flag bit 11 marks UTF-8 file names.
function zip(entries) {
  const out = [];
  const central = [];
  const u16 = (target, value) => target.push(value & 0xff, (value >>> 8) & 0xff);
  const u32 = (target, value) =>
    target.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
  for (const entry of entries) {
    const nameBytes = utf8Bytes(entry.name);
    const dataBytes = entry.bytes;
    const crc = crc32(dataBytes);
    const offset = out.length;
    u32(out, 0x04034b50);
    u16(out, 20);
    u16(out, 0x0800);
    u16(out, 0);
    u16(out, 0);
    u16(out, 0x0021);
    u32(out, crc);
    u32(out, dataBytes.length);
    u32(out, dataBytes.length);
    u16(out, nameBytes.length);
    u16(out, 0);
    for (const b of nameBytes) out.push(b);
    for (const b of dataBytes) out.push(b);

    u32(central, 0x02014b50);
    u16(central, 20);
    u16(central, 20);
    u16(central, 0x0800);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0x0021);
    u32(central, crc);
    u32(central, dataBytes.length);
    u32(central, dataBytes.length);
    u16(central, nameBytes.length);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u32(central, 0);
    u32(central, offset);
    for (const b of nameBytes) central.push(b);
  }
  const centralOffset = out.length;
  for (const b of central) out.push(b);
  u32(out, 0x06054b50);
  u16(out, 0);
  u16(out, 0);
  u16(out, entries.length);
  u16(out, entries.length);
  u32(out, central.length);
  u32(out, centralOffset);
  u16(out, 0);
  return out;
}

function multipart(boundary, parts) {
  const out = [];
  const push = (bytes) => {
    for (const b of bytes) out.push(b);
  };
  for (const part of parts) {
    let header = `--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"`;
    if (part.fileName) header += `; filename="${part.fileName}"\r\nContent-Type: ${part.contentType}`;
    header += '\r\n\r\n';
    push(utf8Bytes(header));
    push(part.bytes || utf8Bytes(part.value));
    push(utf8Bytes('\r\n'));
  }
  push(utf8Bytes(`--${boundary}--\r\n`));
  return out;
}


function sha256(content) {
  const bytes = Array.from(Buffer.from(content, 'utf8'));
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

const reviewed = skillSnapshot(input.expectedTargetSnapshot, 'Reviewed target snapshot', targetSkillId);
const reviewedSource = skillSnapshot(input.sourceSnapshot, 'Reviewed source snapshot', sourceSkillId);
const source = sourceMode === 'same-key' ? await readSkill(sourceSkillId, 'Source') : reviewedSource;
if (!same(comparable(reviewedSource), comparable(source))) throw new Error('Source changed after review or its snapshot is incomplete; nothing was changed');
for (const sourceId of source.skill.integrationIds) {
  if (!mappingById.has(id(sourceId))) throw new Error('Each source integration needs an explicit target mapping');
  if (!isBoundIntegration(sourceId,sourceEnvironment)) throw new Error('Source integration does not match configured environment or Shared binding');
  if (!isBoundIntegration(mappingById.get(id(sourceId)),targetEnvironment)) throw new Error('Mapped target integration does not match configured environment or Shared binding');
}
if (mappingById.size !== source.skill.integrationIds.length) throw new Error('Integration mappings must exactly match the source integration list');
const before = await readSkill(targetSkillId, 'Target');
if (!same(comparable(reviewed), comparable(before))) throw new Error('Target changed or the reviewed target snapshot is incomplete; nothing was changed');
// Legacy import identifies its destination by slug. Paginate every visible catalog
// page before checking identity. This does not prove global uniqueness beyond the
// key's visibility or establish the provider's import-routing semantics.
const matches = [];
const seenCursors = new Set(), seenSkillIds = new Set();
let cursor = null, pageCount = 0;
for (;;) {
  if (++pageCount > 20) throw new Error('Target slug catalog exceeds the safe page limit; nothing was changed');
  const query = `limit=250&slug=${encodeURIComponent(before.skill.slug)}` + (cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`);
  const list = await requestRead({url:`${baseUrl}/skills/v1?${query}`,method:'GET',headers});
  const catalog = list && list.json;
  if (!list || list.status !== 200 || !catalog || !Array.isArray(catalog.skills) || catalog.skills.length > 250 || incompletePage(catalog,true) || (Object.prototype.hasOwnProperty.call(catalog,'count') && (!Number.isInteger(catalog.count) || catalog.count !== catalog.skills.length)) || ['truncated','isTruncated','skillsTruncated'].some(key => Object.prototype.hasOwnProperty.call(catalog,key) && catalog[key] !== false)) throw new Error('Target slug catalog is unavailable or incomplete; nothing was changed');
  for (const skill of catalog.skills) {
    if (!skill || !UUID.test(skill.id || '') || typeof skill.slug !== 'string') throw new Error('Target slug catalog contains incomplete identity; nothing was changed');
    if (seenSkillIds.has(id(skill.id))) throw new Error('Target slug catalog contains duplicate identities; nothing was changed');
    seenSkillIds.add(id(skill.id));
    if (skill.slug === before.skill.slug) matches.push(skill);
  }
  const next = catalog.nextCursor;
  if (next == null) break; // absent or null is documented terminal
  if (typeof next !== 'string' || next.length === 0 || next.length > 1024 || /[\u0000-\u001f\u007f]/.test(next) || Buffer.from(next,'utf8').toString('utf8') !== next || seenCursors.has(next)) throw new Error('Target slug catalog has an invalid or repeated cursor; nothing was changed');
  seenCursors.add(next); cursor = next;
}
if (matches.length !== 1 || id(matches[0].id) !== id(targetSkillId)) throw new Error('Target slug is ambiguous or identifies another skill; nothing was changed');
// Mapped integrations must resolve through the target key; this is not proof of workspace identity.
for (const mapped of new Set([...mappingById.values()].map(id))) {
  const result = await requestRead({url:`${baseUrl}/integrations/v1/${encodeURIComponent(mapped)}`,method:'GET',headers});
  if (!result || result.status !== 200 || !result.json || !result.json.integration || typeof result.json.integration.id !== 'string' || id(result.json.integration.id) !== mapped) throw new Error('Mapped target integration could not be verified; nothing was changed');
}
const desiredByPath = new Map(before.files.map(f => [f.path.toLowerCase(), f]));
for (const file of source.files) {
  const previous = desiredByPath.get(file.path.toLowerCase());
  if (previous && previous.path !== file.path) throw new Error('Source and target paths collide by case; nothing was changed');
  desiredByPath.set(file.path.toLowerCase(), file);
}
const desiredFiles = [...desiredByPath.values()];
if (desiredFiles.length > MAX_FILES || desiredFiles.reduce((sum,f) => sum + f.sizeBytes, 0) > MAX_TOTAL_BYTES) throw new Error('Merged files exceed a conservative payload limit; nothing was changed');
const integrationIds = before.skill.integrationIds.slice();
const integrationSet = new Set(integrationIds.map(id));
for (const sourceId of source.skill.integrationIds) {
  const mapped = mappingById.get(id(sourceId));
  if (!integrationSet.has(id(mapped))) { integrationIds.push(mapped); integrationSet.add(id(mapped)); }
}
if (integrationIds.length > 249) throw new Error('Merged target integrations exceed the safe list limit');
const rootContent = mergeRoot(source, before);
const desiredRoot = {path:'SKILL.md',content:rootContent,sizeBytes:Buffer.byteLength(rootContent,'utf8'),sha256:sha256(rootContent)};
const desired = {skill:{...before.skill,description:source.skill.description,instructions:source.skill.instructions,integrationIds},files:desiredFiles,rootFile:desiredRoot};
const targetOnly = before.files.filter(f => !source.files.some(s => s.path === f.path)).map(f => f.path);
if (same(comparable(before),comparable(desired))) return {success:true,unchanged:true,sourceEnvironment,sourceSkillId,targetEnvironment,targetSkillId,retainedTargetOnlyFiles:targetOnly,readback:'already matched observable fields',note:'No import was sent. Shared integrations are references only; binding and provider completeness remain unverified.'};
const entries = [{name:'SKILL.md', bytes:utf8Bytes(rootContent)}, ...desiredFiles.map(f => ({name:f.path, bytes:utf8Bytes(f.content)}))];
const zipBytes = zip(entries);
let boundary;
for (let attempt = 0; attempt < 10; attempt++) {
  const candidate = `----LangdockSkillPromotion${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  if (!Buffer.from(zipBytes).includes(Buffer.from(`\r\n--${candidate}`))) { boundary = candidate; break; }
}
if (!boundary) throw new Error('Could not construct a safe multipart boundary; nothing was changed');
const body = multipart(boundary, [
  { name:'file', fileName:'skill.zip', contentType:'application/zip', bytes:zipBytes },
  { name:'fileType', value:'zip' }, { name:'mode', value:'upsert' },
  { name:'integrationIds', value:JSON.stringify(integrationIds) },
]);
let response = null;
let writeError = false;
try {
  response = await ld.request({url:`${baseUrl}/skills/v1/import`,method:'POST',headers:{...headers,'Content-Type':`multipart/form-data; boundary=${boundary}`},body:Buffer.from(body)});
} catch (_) { writeError = true; }
const imported = response && response.json && response.json.skill;
const acknowledged = !writeError && response && response.status === 200 && imported && typeof imported.id === 'string' && id(imported.id) === id(targetSkillId);
let after;
try { after = await readSkill(targetSkillId, 'Target readback'); } catch (_) {
  return {success:false, sourceEnvironment, sourceSkillId, targetEnvironment, targetSkillId, write:'uncertain', readback:'unavailable', message:'Import or readback could have partially changed the target. Provider details suppressed; inspect it before any retry.'};
}
const differences = [];
if (after.skill.id.toLowerCase() !== id(targetSkillId)) differences.push('target identity');
for (const field of ['name','slug','description','instructions']) if (after.skill[field] !== desired.skill[field]) differences.push(field);
if (!same(after.skill.integrationIds.map(id).sort(), desired.skill.integrationIds.map(id).sort())) differences.push('integration IDs');
if (!same(after.files.slice().sort((a,b) => a.path.localeCompare(b.path)), desired.files.slice().sort((a,b) => a.path.localeCompare(b.path)))) differences.push('supporting files');
if (!same(after.rootFile,desired.rootFile)) differences.push('root SKILL.md');
if (!acknowledged || differences.length) {
  return {success:false, sourceEnvironment, sourceSkillId, targetEnvironment, targetSkillId, write:'uncertain', importStatus:response && Number.isInteger(response.status) ? response.status : null, readback:'completed', differences, retainedTargetOnlyFiles:targetOnly, message:'Import acknowledgement or readback did not match; the target or an unintended duplicate may have changed. Provider details suppressed; inspect before retrying. No cleanup was attempted.'};
}
return {success:true, sourceEnvironment, sourceSkillId, targetEnvironment, targetSkillId, filesCopied:source.files.map(f => f.path), retainedTargetOnlyFiles:targetOnly, integrationIds, readback:'matched observable fields', note:'The imported SKILL.md merges reviewed frontmatter and preserves source body bytes, with target name/slug. Source provenance, provider file-list completeness, import semantics, hidden settings and real workspace identity are not independently verified.'};
