import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {domain,authority,clientId,apiBase} from '../src/config.js';
import {createHash} from 'node:crypto';
import {readFile} from "node:fs/promises";
const production=process.argv.includes("--production");
const base=production?"https://release.clouddedup.invalid":"http://localhost:3000";
const root=production?"release/"+(await readFile("release/current.txt","utf8")).trim():"";
const manifest=production?JSON.parse(await readFile(root+"/manifest.json","utf8")):null;
const loaded=new Set();
const browser=await chromium.launch({channel:"msedge"});
try {
 const touch=process.argv.includes("--touch");
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:touch,hasTouch:touch});
 page.setDefaultTimeout(production?18000:5000);
 const errors=[];
 page.on('console',m=>{if(m.type()==='error') console.log(m.text().slice(0,120));});
 const sample={record_id:"abc",name:"Asha Rao",email:"asha@example.com",status:"verified",created_at:"2026-12-17T13:03:09.334379+00:00"};
 const hostile='<img src=x onerror=alert(1)>';
 const recs=[sample,{...sample,name:hostile,record_id:"xyz"},{...sample,name:"=1+1",record_id:"zzz"}];
 const events=["review","duplicate","unique","invalid","approved","rejected"].map((action,i)=>({action,created_at:new Date(Date.parse(sample.created_at)-i*900000).toISOString(),message:hostile}));
 let reviews=[{...sample,record_id:"REVIEW#abc",name:"Asha Raao",matched_name:"Asha Rao",matched_email:sample.email,similarity:94,reason:"Similar name",status:"pending"}];
 let submits=0,imports=0,decisions=0,deny=false;
 page.on('pageerror',err=>errors.push(err.name));
 let nonce, challenge, verified=false, called=false, logout=false, denyStats=true;
 // A fresh navigation lets Playwright intercept the reserved test hostname
 // again. A 302 would follow the Location outside the static file handler.
 function redirect(route,location){
   if(!production)return route.fulfill({status:302,headers:{location}});
   return route.fulfill({contentType:"text/html",body:'<meta http-equiv="refresh" content="0;url='+location.replaceAll("&","&amp;")+'">'});
 }
 await page.route('**/*',async r=>{
   const req=r.request(), url=new URL(req.url());
   if(process.argv.includes('--diagnose'))console.log(req.method(),url.pathname);
   if(url.origin===base){
     if(!production)return r.continue();
     const key=url.pathname.slice(1)||"index.html";
     const item=manifest.assets.find(asset=>asset.key===key);
     if(!item){errors.push("Missing static asset");return r.abort();}
     const body=await readFile(root+"/site/"+key);
     assert.equal(createHash("sha256").update(body).digest("hex"),item.sha256);
     loaded.add(key);
     return r.fulfill({body,contentType:item.contentType,headers:{...manifest.security,"Cache-Control":item.cacheControl}});
   }
   if(url.origin===domain && url.pathname==='/oauth2/authorize'){
     const p=url.searchParams;
     assert.equal(p.get("response_type"),"code");
     assert.equal(p.get("redirect_uri"),base+"/");
     assert.equal(p.get("client_id"),clientId);
     assert.ok(!p.has("client_secret"));
     assert.equal(p.get("code_challenge_method"),"S256");
     nonce=p.get("nonce");
     challenge=p.get("code_challenge");
     return redirect(r,base+"/?code=offline&state="+p.get("state"));
   }
   if(url.origin===domain && url.pathname==="/oauth2/token"){
     const v=new URLSearchParams(req.postData()).get("code_verifier");
     verified=createHash("sha256").update(v).digest("base64url")===challenge;
     const claims={iss:authority,sub:"sample",aud:clientId,nonce,token_use:"id",exp:Math.floor(Date.now()/1000)+600};
     return r.fulfill({headers:{"Access-Control-Allow-Origin":base},json:{
       id_token:'e30.'+Buffer.from(JSON.stringify(claims)).toString("base64url")+".test",
       access_token:"offline-test",token_type:"Bearer",expires_in:600}});
   }
   if(req.url()===apiBase+"/stats"){
     called=req.headers().authorization==="Bearer offline-test";
     if(denyStats) return r.fulfill({status:401,headers:{"Access-Control-Allow-Origin":base},json:{message:"Unauthorized"}});
     return r.fulfill({headers:{"Access-Control-Allow-Origin":base},json:{
       unique_records:3,duplicates_blocked:1,pending_reviews:1,approved_reviews:1,
       rejected_reviews:1,invalid_records:1,total_flagged:3}});
   }
   if(url.origin===apiBase){
     const respond=(json,status=200)=>r.fulfill({headers:{"Access-Control-Allow-Origin":base},json,status});
     if(deny)return respond({},401);
     if(url.pathname==="/activity")return respond({activity:events});
     if(url.pathname==="/records" && req.method()==="GET")return respond({records:recs});
     if(url.pathname==="/reviews" && req.method()==="GET")return respond({reviews});
     if(url.pathname==="/records"){
       submits++;
       if(submits===1)return respond({status:"unique",message:"Saved."},201);
       if(submits===2)return respond({status:"duplicate",message:"Duplicate."},409);
       return respond({},500);
     }
     if(url.pathname==="/bulk"){
       imports++;
       return respond({processed:2,results:[{row:1,status:"unique",status_code:201},{row:2,status:"duplicate",status_code:409}]});
     }
     if(url.pathname==="/reviews"){
       decisions++;
       assert.equal(req.postDataJSON().review_id,"REVIEW#abc");
       if(decisions===1)return respond({},409);
       reviews=[];
       return respond({status:"approved"});
     }
   }
   if(url.origin===domain && url.pathname==="/logout"){
    logout=url.searchParams.get("logout_uri")===base+"/";
    return redirect(r,base+"/");
   }
   errors.push("Unexpected origin or endpoint");
   return r.abort();
 });
 const home=await page.goto(base);
 assert.ok(home.headers()['content-security-policy'].includes("frame-ancestors 'none'"));
 assert.equal(home.headers()['referrer-policy'],'no-referrer');
 if(production){
   assert.ok(await page.evaluate(async()=>{
     await document.fonts.ready;
     return [...document.fonts].every(f=>f.status==="loaded") && [...document.images].every(i=>i.naturalWidth>0);
   }));
   assert.equal(loaded.size,7);
   console.log("Release assets verified on isolated HTTPS origin with production headers");
 }
 await page.click('#menu');
 await page.keyboard.press("Escape");
 assert.equal(await page.locator('#menu').getAttribute('aria-expanded'),'false');
 await page.click('#menu');
 await page.click('nav a[href="#faq"]');
 await page.click('summary:first-of-type');
 assert.ok(await page.locator('details').first().evaluate(d=>d.open));
 await page.click('#entry');
 await page.locator('#login').waitFor();
 await page.context().setOffline(true);
 await page.click('#continue');
 await page.getByText(/offline/).waitFor();
 await page.context().setOffline(false);
 await page.goto(base+"/?code=invalid&state=bad");
 await page.getByText(/failed or expired/).waitFor();
 assert.equal(page.url(),base+"/#login");
 await page.click('#entry');
 await page.click('#overview .solid');
 await page.click('#continue');
 await page.getByText(/Could not verify API access/).waitFor();
 assert.equal(await page.locator("#login.connected").count(),0);
 assert.ok(called);
 denyStats=false;
 called=false;
 await page.click('#continue');
 await page.locator(".metrics").waitFor();
 assert.ok(verified && called && nonce);
 assert.equal(page.url(),base+"/#dashboard");
 assert.ok(await page.evaluate(()=>![document.body.innerText,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(t=>t.includes("offline-test"))));
 if(touch){
   const {touchTest}=await import('./touch.mjs');
   await touchTest(page);
   assert.deepEqual([submits,imports,decisions],[0,0,0]);
 }else{
   const {dashboardTest}=await import('./workspace.mjs');
   await dashboardTest(page);
   assert.deepEqual([submits,imports,decisions],[3,1,2]);
 }
 await page.click('.actions .pill');
 await page.locator('#overview').waitFor();
 assert.ok(logout);
 await page.click('#entry');
 await page.click('#continue');
 await page.locator('.metrics').waitFor();
 deny=true;
 await page.click('.dock [data-page="records"]');
 await page.getByText(/Session expired/).waitFor();
 assert.equal(await page.locator('#workspace *').count(),0);
 assert.deepEqual(errors,[]);
 console.log("Passed browser navigation, offline, invalid callback, PKCE, simulated stats denial and success, token isolation, logout and security header checks.");
} finally {await browser.close()}

