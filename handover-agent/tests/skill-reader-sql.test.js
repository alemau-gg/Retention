// Offline, synthetic Get Skill File regressions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const script = fs.readFileSync(path.join(__dirname,'../integrations/coding-tools/actions/get_skill_file.js'),'utf8');
const run = new AsyncFunction('data','ld',script);
const skillId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const filePath = 'scripts/setup.sql';
const data = {input:{skillId,path:filePath},auth:{baseUrl:'https://mock.invalid',apiKey:'synthetic'}};
const value = "SELECT 'ä😀';\r\n-- retained bytes\n";
const sha256 = createHash('sha256').update(value,'utf8').digest('hex');
const result = {path:filePath,extension:'.sql',sizeBytes:Buffer.byteLength(value,'utf8'),hasScript:true,sha256,content:value};
test('documented SQL file response preserves every UTF-8 byte',async()=>{
 const calls=[];const out=await run(data,{request:async req=>{calls.push(req);return {status:200,json:result};}});
 assert.equal(new URL(calls[0].url).searchParams.get('path'),filePath);
 assert.deepEqual(Buffer.from(out.content,'utf8'),Buffer.from(value,'utf8'));
 assert.equal(out.sha256,sha256);assert.equal(out.sizeBytes,Buffer.byteLength(value));
});
test('SQL file reader rejects incomplete bytes and malformed UTF-8 text',async()=>{
 for(const body of [{...result,sizeBytes:result.sizeBytes-1},{...result,content:'\ud800',sizeBytes:3},{...result,extension:'.txt'}]) await assert.rejects(run(data,{request:async()=>({status:200,json:body})}),/limit|utf-8|match/i);
});
