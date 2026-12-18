// Opt-in production check. Requires the matching unmodified Lambda JSON guard.
// Never print request headers, user data, response bodies or callback URLs.
import { chromium } from "playwright-core";
import { apiBase, domain, clientId, authority } from "../src/config.js";
import assert from "node:assert/strict";

if (!process.argv.includes("--verify-production")) {
  throw new Error("Review the deployment and run with --verify-production to opt in.");
}
const origin = "https://d3vda2zcjk911e.cloudfront.net";
const base = origin + "/";
const browser = await chromium.launch({channel:"msedge", headless:false});
const ctx = await browser.newContext({serviceWorkers:"block",viewport:{width:1366,height:768}});
const page = await ctx.newPage();
const reads = ["/stats","/records","/reviews","/activity"];
const posts = ["/records","/reviews","/bulk"];
const wait = () => new Promise(resolve => setTimeout(resolve,450));
const options = {maxRedirects:0,timeout:20000};
let phase="login", logout=false, issued=false, blocked=false;
const responses = new Map();
await page.route(apiBase+"/**", route => {
  const r=route.request();
  if (["GET","OPTIONS"].includes(r.method())) return route.continue();
  blocked=true;
  return route.abort();
});
page.on("response",r=>{
  const u=new URL(r.url());
  if (u.origin===domain && u.pathname==="/oauth2/token") issued=r.status()===200;
  if (u.origin===domain && u.pathname==="/logout") logout=r.status()===302;
  if (u.origin===apiBase && r.request().method()==="GET" && reads.includes(u.pathname)) {
    responses.set(u.pathname,r);
    console.log("GET",u.pathname,r.status());
  }
});
async function checkRoutes(){
  phase="protected reads";
  await page.locator("#workspace .metrics, #feedback:not(:empty)").first().waitFor({timeout:60000});
  assert.ok(issued && await page.locator(".metrics").count());
  assert.ok(await page.evaluate(()=>location.hash==="#dashboard" && !location.search && !localStorage.length && !sessionStorage.length));
  await page.locator(".recent .events, .recent .empty:not(.loading)").waitFor();
  for (const name of ["records","reviews","activity"]) {
    await wait();
    await page.locator('.dock [data-page="'+name+'"]').click();
    await page.locator(".work, .view .events, .view .failure, .panel .empty").first().waitFor();
    assert.equal(await page.locator(".view .failure").count(),0);
  }
  for(const path of reads) assert.equal(responses.get(path)?.status(),200);
  const json = path => responses.get(path).json();
  const stats=await json("/stats");
  assert.equal((await json("/records")).records.length,stats.unique_records);
  assert.equal((await json("/reviews")).reviews.length,stats.pending_reviews);
  assert.ok(Array.isArray((await json("/activity")).activity));
  console.log("Callback, storage, dashboard and counts OK");
  phase="access token scope";
  const authorization=await responses.get("/stats").request().headerValue("authorization");
  assert.ok(authorization?.startsWith("Bearer "));
  // Inspect claims of the access token already accepted by the live JWT authorizer.
  const claims=JSON.parse(Buffer.from(authorization.split(".")[1],"base64url"));
  assert.ok(claims.token_use==="access" && claims.client_id===clientId && claims.iss===authority &&
    claims.exp>Date.now()/1000 && claims.scope.split(" ").includes("openid"));
  console.log("Access token issuer, client, expiry, openid OK");
  phase="POST JSON guards";
  let guardsOK = true;
  for(const path of posts) {
    await wait();
    // An incomplete JSON document exits lambda_handler before any table call.
    // Use bytes because Playwright can serialize a string into valid JSON.
    const res=await ctx.request.post(apiBase+path,{...options,headers:{authorization,origin,"content-type":"application/json"},data:Buffer.from("{")});
    const rejected = res.status() === 400 && (await res.json().catch(()=>({}))).message === "Invalid JSON.";
    const cors = res.headers()["access-control-allow-origin"] === origin;
    console.log("Authorized POST", path, res.status(), "JSON guard", rejected, "CORS", cors);
    guardsOK = guardsOK && rejected && cors;
  }
  phase="read-back";
  const again=async path=>{
    await wait();
    const res=await ctx.request.get(apiBase+path,{...options,headers:{authorization,origin}});
    assert.equal(res.status(),200);
    return res.json();
  };
  assert.deepEqual(await again("/stats"),stats);
  assert.deepEqual(await again("/activity"),await json("/activity"));
  assert.ok(guardsOK);
  assert.equal(blocked,false);
  console.log("All POST guards OK, stats and activity unchanged");
}
try {
  await page.goto(base+"#login",{waitUntil:"load"});
  console.log("Ready for private sign-in");
  await page.waitForURL(u=>u.origin===origin && (u.searchParams.has("code")||u.searchParams.has("error")||u.hash==="#dashboard"),{timeout:720000,waitUntil:"commit"});
  try {
    await checkRoutes();
  } finally {
    responses.clear();
    const signOut=page.locator(".actions .pill").first();
    if(await signOut.isVisible()) await signOut.click();
    else await page.goto(domain+"/logout?"+new URLSearchParams({client_id:clientId,logout_uri:base}));
    await page.waitForURL(base,{timeout:30000});
    await page.locator("#overview").waitFor();
    assert.ok(logout && await page.evaluate(()=>!document.querySelector("#workspace *") && !localStorage.length && !sessionStorage.length));
    console.log("Logout and storage cleanup OK");
  }
  console.log("Live checks passed");
} catch {
  console.error("Verification incomplete during",phase);
  process.exitCode=1;
} finally {await browser.close();}
