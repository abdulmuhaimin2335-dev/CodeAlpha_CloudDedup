import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
const browser = await chromium.launch({channel:"msedge",headless:true});
try{
 const p = await browser.newPage({reducedMotion:"reduce"});
 p.on("pageerror",e=>console.log(e.message));
 p.on("console",msg=>{if(msg.type()==="error") console.log(msg.text().slice(0,140))});
 const audit = await readFile(".qa/node_modules/axe-core/axe.min.js","utf8");
 await p.goto("http://localhost:3000");
 await p.evaluate(audit);
 for(const [width,height] of [[1440,900],[390,844],[320,570],[768,1024],[1024,600],[1920,1080]]){
  await p.setViewportSize({width,height});
  for(const view of ['overview','login']){
   await p.goto('http://localhost:3000/#'+view);
   await p.locator('#'+view).waitFor();
   await p.evaluate(()=>document.fonts.ready);
   if([1440,390,320,768,1024].includes(width))await p.screenshot({path:'.qa/'+view+width+'.png'});
   if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) console.log("overflow",view,width);
   if(width===1440 || width===390)console.log(view,width,JSON.stringify(await p.evaluate(async()=> (await axe.run()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]))));
  }
 }
 await p.setViewportSize({width:1280,height:900});
 await p.goto("http://localhost:3000/#process");
 await p.screenshot({path:'.qa/process.png'});
} finally {await browser.close()}
