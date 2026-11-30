// Offline manifest regression: no provider calls and no claim about live UI behavior.
// Run: node --test handover-agent/tests/manifest-identity-static.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const sourcePath = path.join(root, 'handover-agent/integrations/coding-tools/manifest.json');
const bundlePath = path.join(root, 'repackaged-integrations/latest/coding-tools/actions/update_action/latest/action_manifest.json');
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function sourceAction() {
  const actions = readJson(sourcePath).actions.filter(action => action.slug === 'update_action');
  assert.equal(actions.length, 1, 'source must have exactly one update_action');
  return actions[0];
}
function identityProperties(action) {
  assert.equal(action.slug, 'update_action');
  const fields = action.inputFields.filter(field => field.slug === 'inputFields');
  assert.equal(fields.length, 1, 'must have exactly one inputFields input');
  const schema = JSON.parse(fields[0].jsonSchema);
  assert.equal(schema.type, 'array');
  assert.equal(schema.items.type, 'object');
  const properties = schema.items.properties;
  assert.equal(properties.options.type, 'array');
  assert.equal(properties.options.items.type, 'object');
  return { field: properties.id, option: properties.options.items.properties.id };
}
for (const [label, getAction] of [['source', sourceAction], ['latest bundle', () => readJson(bundlePath)]]) {
  test(`${label} declares field and option UUID identities for update_action`, () => {
    const ids = identityProperties(getAction());
    for (const [kind, definition] of Object.entries(ids)) {
      assert.ok(definition, `${kind} id must be declared`);
      assert.equal(definition.type, 'string', `${kind} id must be a string`);
      assert.equal(definition.format, 'uuid', `${kind} id must be a UUID`);
    }
  });
}
test('latest update_action manifest matches the source action', () => {
  assert.deepEqual(readJson(bundlePath), sourceAction());
});
