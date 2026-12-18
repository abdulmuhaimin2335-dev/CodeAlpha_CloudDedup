import test from "node:test";
import assert from "node:assert/strict";
import * as oidc from "oidc-client-ts";
import { createApi } from "../src/api.js";
import { createAuth } from "../src/auth.js";
import { parseCsv, exportCsv } from "../src/csv.js";
import { authority, clientId, domain } from "../src/config.js";

const record = {name:'Doe, "Jo"', email:"jo@example.com"};
const auth = { accessToken: () => "fixture", clear() {} };
function api(status, data) {
  return createApi(auth, async () => Response.json(data, {status}));
}

for (const [code,status] of [[201,"unique"],[409,"duplicate"],[409,"review_exists"],[400,"invalid"],[200,"review"]])
  test(status, async () => assert.equal((await api(code,{status}).submit(record)).status,status));

for (const code of [401,403,429,500])
  test("API error " + code, () => assert.rejects(api(code,{}).stats(), {status:code}));

test("ambiguous write is never retried", async () => {
  let calls = 0;
  const client = createApi(auth, async () => { calls++; throw new Error(); });
  await assert.rejects(client.submit(record), {uncertain:true});
  assert.equal(calls,1);
});
test("a burst is bounded before another network request", async () => {
  let calls=0;
  const client=createApi(auth,async()=>{calls++;return Response.json({records:[]});});
  const batch=await Promise.allSettled(Array.from({length:9},()=>client.records()));
  assert.equal(calls,8);
  assert.equal(batch[8].reason.status,429);
});
test("invalid workflow data is rejected before rendering", async () => {
  await assert.rejects(api(200,{records:[{...record,record_id:"id",status:"pending"}]}).records());
  await assert.rejects(api(200,{reviews:[{...record,record_id:"id",status:"pending"}]}).reviews());
  await assert.rejects(api(200,{activity:[null]}).activity());
});
test("a missing session never sends protected requests",async()=>{
  let called=false;
  const client=createApi({accessToken:()=>null},async()=>{called=true;});
  await assert.rejects(client.records(),{status:401});
  assert.equal(called,false);
});
test("a review decision is limited to the supported operations",()=>{
  const client=api(200,{});
  assert.throws(()=>client.resolve("REVIEW#test","edit"),{status:400});
  assert.throws(()=>client.resolve("id","approve"),{status:400});
});
test("bulk preserves row outcomes", async () => {
  const data = {processed:1, results:[{row:1,status:"duplicate",status_code:409}]};
  assert.deepEqual(await api(200,data).bulk([record]),data);
  assert.throws(() => api(200,data).bulk(Array(51).fill(record)));
});
test("review outcomes and conflicts", async () => {
  for (const [decision,status] of [["approve","approved"],["reject","rejected"]])
    assert.equal((await api(200,{status}).resolve("REVIEW#test",decision)).status,status);
  await assert.rejects(api(409,{}).resolve("REVIEW#test","reject"),{status:409});
});
test("CSV mapping, BOM, quotes and newlines", () => {
  assert.deepEqual(parseCsv('\uFEFFemail,name\r\n\r\njo@example.com,"Doe, ""Jo"""'), [record]);
  assert.deepEqual(parseCsv(exportCsv([record])),[record]);
  assert.equal(parseCsv('name,email\n"a\nb",j@example.com')[0].name,"a\nb");
});
test("CSV limits and malformed rows", () => {
  for (const input of ["name,email", "a,b\nc,d", 'name,email\n"x,y', "name,email\nx", "name,email\n"+"a,b\n".repeat(51)])
    assert.throws(() => parseCsv(input));
});
test("spreadsheet formulas are escaped", () => {
  for (const name of ["=1","+2"," -1","@x","\tx","\rx"])
    assert.ok(parseCsv(exportCsv([{...record,name}]))[0].name.startsWith("'"));
});

function setup() {
  const origin = "http://localhost:3000";
  const location = {origin, href: origin + "/", assign(url) { this.target = new URL(url); }};
  const history = {replaceState() { location.href = origin + "/"; }};
  const sessionStorage = new oidc.InMemoryWebStorage();
  return {location, auth:createAuth(oidc,{location,history,sessionStorage})};
}
test("PKCE and invalid state", async () => {
  const {auth,location} = setup();
  await auth.login();
  const p = location.target.searchParams;
  assert.equal(location.target.origin,domain);
  assert.deepEqual(p.get("scope").split(/\s+/).sort(), ["email", "openid"]);
  assert.equal(p.get("code_challenge_method"),"S256");
  assert.ok(p.get("nonce") && p.get("state") && p.get("code_challenge"));
  location.href += "?code=test&state=unknown";
  await assert.rejects(auth.finishLogin(), /Sign-in failed/);
  assert.equal(location.href,location.origin + "/");
});
test("offline callback, expiry and logout", async t => {
  const {auth,location} = setup();
  await auth.login();
  const p = location.target.searchParams;
  location.href += "?code=test&state=" + p.get("state");
  const claims = {iss:authority,aud:clientId,sub:"example",token_use:"id",
    exp:Math.floor(Date.now()/1000)+600,nonce:p.get("nonce")};
  t.mock.method(globalThis,"fetch",async () => Response.json({
    access_token:"fixture",expires_in:60,token_type:"Bearer",
    id_token:"e30." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".fixture"
  }));
  assert.ok(await auth.finishLogin());
  assert.equal(auth.accessToken(), "fixture");
  const api = createApi(auth, async (url, options) => {
    assert.equal(options.headers.Authorization, "Bearer fixture");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    return Response.json({records:[]});
  });
  await api.records();
  const later = Date.now()+61000;
  t.mock.method(Date,"now",()=>later);
  assert.equal(auth.accessToken(),null);
  auth.logout();
  assert.equal(location.target.pathname,"/logout");
});
test("read routes use the configured API and support empty data", async () => {
  const stats = {unique_records:0,duplicates_blocked:0,pending_reviews:0,approved_reviews:0,
    rejected_reviews:0,invalid_records:0,total_flagged:0};
  for (const [path,data] of Object.entries({stats,records:{records:[]},reviews:{reviews:[]},
    activity:{activity:[]},health:{service:"CloudDedup",status:"operational"}})) {
    const client = createApi(auth, async (url,options) => {
      assert.equal(new URL(url).pathname,"/"+path);
      assert.equal(options.method,"GET");
      assert.ok(options.headers.Authorization.startsWith("Bearer "));
      return Response.json(data);
    });
    assert.deepEqual(await client[path](),data);
  }
});
test("incorrect nonce fails closed", async t => {
  const {auth,location} = setup();
  await auth.login();
  location.href += "?code=test&state=" + location.target.searchParams.get("state");
  const claims = {iss:authority,aud:clientId,sub:"example",token_use:"id",
    exp:Math.floor(Date.now()/1000)+600,nonce:"wrong"};
  t.mock.method(globalThis,"fetch",async () => Response.json({
    access_token:"fixture",expires_in:60,token_type:"Bearer",
    id_token:"e30." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".fixture"
  }));
  await assert.rejects(auth.finishLogin(),/Sign-in failed/);
  assert.equal(auth.accessToken(),null);
});
