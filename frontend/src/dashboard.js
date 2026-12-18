import {svg,icon,sculpture,magnify,flowing,journey} from "./motion.js";
import {workflows} from "./workflows.js";

const pages={home:"Dashboard",add:"Add record",upload:"Import CSV",records:"Records",reviews:"Reviews",activity:"Activity"};
const events={
 unique:["Record verified","check"],approved:["Review approved","reviews"],duplicate:["Duplicate blocked","duplicate"],
 invalid:["Invalid record","warning"],review:["Flagged for review","search"],rejected:["Review rejected","close"]
};
function el(tag,cls,...children){
 const n=document.createElement(tag);
 if(cls)n.className=cls;
 n.append(...children);
 return n;
}
function btn(label,action,cls="",symbol="",only=false){
 const b=el("button",cls);
 b.type="button";
 if(symbol)b.append(icon(symbol));
 if(only){b.setAttribute("aria-label",label);b.title=label;}
 else b.append(label);
 b.onclick=action;
 return b;
}
function date(value){
 const time=new Date(value);
 return Number.isNaN(time.getTime())?"Unknown date":time.toLocaleString(undefined,{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
}
const fmt=n=>n.toLocaleString();
export function dashboard(root,api,initial,logout,expire){
 const controller=new AbortController(),signal=controller.signal;
 const cache=new Map();
 let current,version=0,writing=false,lastRefresh=0,noticeTimer;
 const bar=el("div","dashbar"), layout=el("div","desk"),content=el("div","view");
 const dock=el("div","dock"),nav=el("div","tabs"),actions=el("div","actions");
 for(const group of [nav,dock]){
   group.setAttribute("role","navigation");
   group.setAttribute("aria-label",group===dock?"Application dock":"Workspace");
 }
 const brand=btn("CloudDedup",()=>go("home"),"brand");
 const mark=el("img");mark.src="./mark.svg";mark.alt="";mark.width=36;mark.height=36;brand.prepend(mark);
 const theme=btn("Dark mode",()=>{
   const dark=root.classList.toggle("night");
   if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
     mark.getAnimations().filter(a=>a.id==="brand-pop").forEach(a=>a.cancel());
     mark.animate([{transform:"scale(1)"},{transform:"scale(.88)",offset:.23},
       {transform:"scale(1.16)",offset:.57},{transform:"scale(1)"}],
       {id:"brand-pop",duration:520,easing:"cubic-bezier(.22,.72,.25,1)"});
   }
   theme.title=dark?"Light mode":"Dark mode";
   theme.setAttribute("aria-label",theme.title);
 },"tool theme","",true);
 theme.append(themeSymbol());
 const refresh=btn("Refresh data",()=>{
   if(writing || refresh.disabled)return;
   if(Date.now()-lastRefresh<3000){notice("Please wait a moment before refreshing.");return;}
   lastRefresh=Date.now();
   const filter=content.querySelector('select,input[type="search"]')?.value;
   cache.clear();go(current,true,filter);
 },"tool","refresh",true);
 const signout=btn("Sign out",logout,"pill outline","out");
 actions.append(refresh,theme,signout);
 bar.append(brand,nav,actions);
 const toast=el("div","toast"),offline=el("div","offline","You’re offline. Reconnect and refresh before continuing.");
 toast.hidden=offline.hidden=true;
 toast.setAttribute("role","status");
 offline.setAttribute("role","alert");
 layout.append(offline,content);
 root.replaceChildren(bar,toast,layout,dock);
 journey(bar,signal,layout);
 function notice(text,ok=false){
   clearTimeout(noticeTimer);
   toast.setAttribute("role",ok?"status":"alert");
   toast.hidden=false;
   toast.replaceChildren(icon(ok?"tick":"warning"),el("span","",text),btn("Dismiss",()=>toast.hidden=true,"tool","close",true));
   if(ok)noticeTimer=setTimeout(()=>toast.hidden=true,4800);
 }
 function network(){offline.hidden=navigator.onLine;}
 network();
 window.addEventListener("online",network,{signal});
 window.addEventListener("offline",network,{signal});
 document.addEventListener("securitypolicyviolation",()=>notice("The browser blocked unexpected content. Reload if something looks wrong."),{signal});
 window.addEventListener("error",()=>notice("Something went wrong. Check your data before trying again."),{signal});
 window.addEventListener("unhandledrejection",()=>notice("An action could not finish. Refresh to check your data."),{signal});
 for(const key of ["home","records","reviews","activity"]){
   const b=btn(key==="home"?"Overview":pages[key],()=>go(key));
   b.dataset.page=key;nav.append(b);
 }
 for(const key of ["home","records","add","upload","reviews","activity"]){
   const b=btn(pages[key],()=>go(key),"dockitem",key,true);
   b.dataset.page=key;b.removeAttribute("title");
   const tip=el("span","tip",pages[key]);tip.setAttribute("aria-hidden","true");
   b.append(tip);dock.append(b);
 }
 magnify(dock,signal);
 function save(key,value){cache.set(key,{value,when:Date.now()});}
 save("stats",initial);
 async function read(key){
   const entry=cache.get(key);
   if(entry && Date.now()-entry.when<20000)return entry.value;
   if(entry?.request)return entry.request;
   const request=api[key]();
   cache.set(key,{request});
   try{
     const result=await request;
     if(!signal.aborted && cache.get(key)?.request===request)save(key,result);
     return result;
   }catch(err){
     if(cache.get(key)?.request===request)cache.delete(key);
     if(err.status===401 && !signal.aborted)expire();
     throw err;
   }
 }
 async function write(operation,done,onFailure){
   if(writing || signal.aborted)return;
   if(!navigator.onLine){
     const message="Reconnect before submitting.";
     onFailure?.({message});
     notice(message);return;
   }
   writing=true;
   const locked=[...root.querySelectorAll("button:enabled,input:enabled")].filter(b=>b!==signout);
   locked.forEach(b=>b.disabled=true);
   content.setAttribute("aria-busy","true");
   const id=version;
   let result,error;
   try{result=await operation();}
   catch(err){error=err;}
   finally{
     writing=false;
     cache.clear();
     locked.forEach(b=>b.disabled=false);
     content.removeAttribute("aria-busy");
   }
   if(id!==version || signal.aborted)return;
   if(error){
     if(error.status===401)return expire();
     onFailure?.(error);
     notice(error.uncertain?"Outcome unknown. Check records and activity before resubmitting.":error.message);
     return;
   }
   done(result);
 }
 function heading(key){
   const title=el("h1","echo",pages[key]);
   title.tabIndex=-1;
   const tools=el("div","pageActions");
   if(["home","records","reviews"].includes(key)){
     tools.append(btn("Import CSV",()=>go("upload"),"pill outline","upload"),btn("Add record",()=>go("add"),"pill solid","add"));
   }else tools.append(btn("Dashboard",()=>go("home"),"pill outline","home"));
   const row=el("div","heading",title,tools);
   content.replaceChildren(row);
   layout.scrollTop=0;
   window.scrollTo({top:0,behavior:"instant"});
   title.focus({preventScroll:true});
 }
 function metrics(stats){
   const group=el("div","metrics");
   const items=[
     ["Verified records",stats.unique_records,"records"],["Duplicates blocked",stats.duplicates_blocked,"activity","duplicate"],
     ["Pending reviews",stats.pending_reviews,"reviews"],["Invalid records",stats.invalid_records,"activity","invalid"]
   ];
   items.forEach(([name,count,key,filter],i)=>{
     const b=btn("",()=>go(key,false,filter),"metric");
     b.append(el("span","metricLabel",name),el("strong",count>=100?"large":"",fmt(count)),sculpture(i),icon("arrow"));
     group.append(b);
   });
   return group;
 }
 function breakdown(s){
   const chart=svg("svg",{viewBox:"0 0 120 120","aria-hidden":true});
   const legend=el("div","legend");
   const total=s.total_flagged;
   let offset=0;
   const values=[["Pending",s.pending_reviews],["Approved",s.approved_reviews],["Rejected",s.rejected_reviews]];
   if(values.reduce((sum,[,n])=>sum+n,0)!==total)throw new Error("Inconsistent counts");
   for(const [i,[label,count]] of values.entries()){
     const percent=total?count*100/total:0;
     if(count || (!total && !i)){
       const gap=percent===100?0:Math.min(percent*.18,1.2);
       const ring=svg("circle",{cx:60,cy:60,r:50,pathLength:100,fill:"none",class:total?"tone"+i:"tone2",
         "stroke-width":17,"stroke-dasharray":(total?percent-gap:100)+" 100","stroke-dashoffset":-offset,
         transform:"rotate(-90 60 60)"});
       chart.append(ring);
       offset+=percent;
     }
     legend.append(el("div","",el("i","tone"+i),label,el("strong","",fmt(count))));
   }
   const donut=el("div","donut",chart,el("div","",el("strong",total>=100?"large":"",fmt(total)),"Flagged"));
   const link=btn("View queue",()=>go("reviews"),"textlink");link.append(icon("right"));
   return el("section","panel",el("div","panelHead",el("h2","","Review breakdown"),link),el("div","graph",donut,legend));
 }
 function eventList(list,short=false){
   const rows=el("ul","events");
   for(const item of list){
     const [label,symbol]=Object.hasOwn(events,item.action)?events[item.action]:["Activity","activity"];
     const info=el("div","",el("strong","",label));
     if(!short)info.append(el("p","muted",item.message));
     rows.append(el("li","",el("span","badge",icon(symbol)),info,el("span","stamp",date(item.created_at))));
   }
   return list.length?rows:el("p","empty","No activity to show.");
 }
 function historySection(list,filter){
   const select=el("select");select.setAttribute("aria-label","Filter activity");
   select.add(new Option("All actions",""));
   for(const [key,[name]] of Object.entries(events))select.add(new Option(name,key));
   select.value=filter||"";
   const box=el("div");
   select.onchange=()=>box.replaceChildren(eventList(list.filter(e=>!select.value||e.action===select.value)));
   select.onchange();
   return el("section","panel",el("div","panelHead",el("h2","","Last 50 events"),select),box);
 }
 function menu(){
   const box=el("section","flow",el("h2","kicker","Workspace tools"));
   ["add","upload","records","reviews"].forEach((key,i)=>{
     const row=btn("",()=>go(key),"flowRow");
     row.append(el("span","index","0"+(i+1)),pages[key],icon("arrow"));
     flowing(row,pages[key],i);
     box.append(row);
   });
   return box;
 }
 function failed(err,key,filter){
   const text=err.status?err.message:"Could not load this data. Check your connection and try again.";
   const alert=el("div","empty failure",icon("warning"),text,btn("Try again",()=>go(key,false,filter),"textlink","refresh"));
   alert.setAttribute("role","alert");
   return alert;
 }
 async function go(key,reload=false,filter=""){
   if(writing || signal.aborted)return;
   const id=++version;
   current=key;
   document.title=pages[key]+" — CloudDedup";
   for(const b of root.querySelectorAll("[data-page]")){
     if(b.dataset.page===key)b.setAttribute("aria-current","page");
     else b.removeAttribute("aria-current");
   }
   const editing=["add","upload"].includes(key);
   refresh.hidden=editing;
   refresh.disabled=true;
   heading(key);
   const loading=el("div","empty loading","Loading…");
   loading.setAttribute("role","status");
   content.append(loading);
   const active=()=>!signal.aborted && id===version;
   try{
     if(key==="home"){
       const stats=await read("stats");
       if(!active())return;
       const link=btn("View all",()=>go("activity"),"textlink"); link.append(icon("right"));
       const recent=el("section","panel recent",el("div","panelHead",el("h2","","Recent activity"),link));
       loading.replaceWith(metrics(stats),el("div","panels",breakdown(stats),recent),menu());
       recent.append(loading);
       const {activity}=await read("activity");
       if(active())loading.replaceWith(eventList(activity.slice(0,4),true));
     }else if(key==="activity"){
       const {activity}=await read("activity");
       if(active())loading.replaceWith(historySection(activity,filter));
     }else{
       const data=editing?null:await read(key);
       if(active())loading.replaceWith(workflows(key,data,{el,btn,go,write,api,notice,date,active,signal,filter}));
     }
     if(active()&&reload)notice("Data refreshed.",true);
   }catch(err){
     if(active())loading.replaceWith(failed(err,key,filter));
   }finally{if(active())refresh.disabled=false;}
 }
 go("home");
 return ()=>{
   controller.abort();
   clearTimeout(noticeTimer);
   cache.clear();
   root.replaceChildren();
   root.classList.remove("night");
 };
}

function themeSymbol(){
 const symbol=svg("svg",{viewBox:"0 0 24 24",class:"glyph","aria-hidden":true});
 const mask=svg("mask",{id:"phase",maskUnits:"userSpaceOnUse",x:0,y:0,width:24,height:24});
 mask.append(svg("rect",{width:24,height:24,fill:"white"}),
   svg("circle",{cx:16,cy:8,r:8,class:"cutout",fill:"black"}));
 const disk=svg("circle",{cx:12,cy:12,r:9,mask:"url(#phase)",class:"disk",fill:"currentColor"});
 const rays=svg("g",{class:"rays",stroke:"currentColor","stroke-width":1.8,"stroke-linecap":"round"});
 for(let i=0;i<8;i++)rays.append(svg("path",{d:"M12 1.5v2.2",transform:"rotate("+i*45+" 12 12)"}));
 symbol.append(mask,disk,rays);
 return symbol;
}
