// Procedural line art and motion for the signed-in workspace.
const paths={
 home:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
 add:"M12 5v14M5 12h14", upload:"M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5",
 download:"M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5",
 records:"M3 6c0-5 18-5 18 0S3 11 3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0",
 reviews:"M9 4H4v17h15v-5M9 2h6v5H9zM8 14l3 3L21 7",
 activity:"M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2",
 refresh:"M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6",
 moon:"M21 14A9 9 0 0 1 10 3a9 9 0 1 0 11 11Z",
 sun:"M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
 out:"M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
 close:"M6 6l12 12M6 18 18 6",arrow:"M5 19 19 5M6 5h13v13",
 right:"M3 12h18m-6-6 6 6-6 6",check:"M4 12l5 5L20 6",
 duplicate:"M3 3h12v12H3zM9 15v6h12V9h-6",warning:"M12 3 1.8 21h20.4zM12 9v5m0 3v.2",
 search:"M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM15 15l6 6"
};
export function svg(type,attrs={}){
 const node=document.createElementNS("http://www.w3.org/2000/svg",type);
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
 return node;
}
export function icon(name){
 const s=svg("svg",{viewBox:"0 0 24 24",fill:"none",stroke:"currentColor","stroke-width":1.7,
   "stroke-linecap":"round","stroke-linejoin":"round","aria-hidden":true,class:"glyph"});
 if(name==="tick")s.append(svg("circle",{cx:12,cy:12,r:10,pathLength:1}));
 s.append(svg("path",{d:name==="tick"?"M7.5 12l3 3 6-6":paths[name],pathLength:1}));
 if(name==="tick")s.classList.add("tick");
 return s;
}
export function sculpture(index){
 const s=svg("svg",{viewBox:index===3?"-8 -2 136 124":"0 0 120 110",fill:"none",stroke:"currentColor","stroke-width":1.1,"aria-hidden":true,class:"sculpture"});
 for(let i=0;i<20;i++){
   let shape;
   if(index===0)shape=svg("ellipse",{cx:60,cy:25+i*3.15,rx:42,ry:17});
   if(index===1)shape=svg("circle",{cx:39+i*2.2,cy:55,r:34});
   if(index===2)shape=svg("ellipse",{cx:60,cy:55,rx:48,ry:21,transform:"rotate("+9*i+" 60 55)"});
   if(index===3)shape=svg("path",{d:"M60 7 110 94H10Z",transform:"rotate("+(i-10)*2+" 60 60) translate("+(i-10)*.52+" 0)"});
   s.append(shape);
 }
 return s;
}

const reduced=matchMedia("(prefers-reduced-motion: reduce)");
export function magnify(dock,signal){
 const items=[...dock.children].map(node=>({node,size:0,v:0,target:0}));
 let frame;
 function tick(){
   frame=0;
   for(const item of items){
     // Integrate the supplied mass 0.1, stiffness 150, damping 12 spring.
     for(let i=0;i<4;i++){
       item.v+=((item.target-item.size)*150-item.v*12)/.1/240;
       item.size+=item.v/240;
     }
     if(Math.abs(item.target-item.size)+Math.abs(item.v)<.02){item.size=item.target;item.v=0;}
     else if(!frame) frame=requestAnimationFrame(tick);
     item.node.style.setProperty("--grow",item.size+"px");
   }
 }
 function aim(x){
   for(const item of items){
     const box=item.node.getBoundingClientRect();
     const distance=Math.abs(x-box.left-box.width/2);
     item.target=!reduced.matches && innerWidth>650?20*Math.max(0,1-distance/200):0;
   }
   if(!frame) frame=requestAnimationFrame(tick);
 }
 dock.onpointermove=e=>{if(e.pointerType==="mouse")aim(e.clientX);};
 dock.onpointerleave=()=>aim(Infinity);
 dock.onfocusin=e=>{const box=e.target.getBoundingClientRect();if(e.target.matches(":focus-visible"))aim(box.left+box.width/2);};
 dock.onfocusout=()=>aim(Infinity);
 signal.addEventListener("abort",()=>cancelAnimationFrame(frame));
}

export function flowing(row,label,index){
 const curtain=document.createElement("span"),track=document.createElement("span");
 curtain.className="curtain";
 curtain.setAttribute("aria-hidden","true");
 track.className="marquee";
 for(let i=0;i<12;i++){
   const part=document.createElement("span");
   part.append(label,sculpture(index));
   track.append(part);
 }
 curtain.append(track);
 row.append(curtain);
 function slide(e,enter){
   if(reduced.matches || e.pointerType!=="mouse")return;
   const r=row.getBoundingClientRect();
   const edge=e.clientY-r.top<r.height/2?"-101%":"101%";
   const frames=["translateY("+edge+")","translateY(0%)"];
   if(!enter)frames.reverse();
   curtain.getAnimations().forEach(a=>a.cancel());
   curtain.animate(frames.map(transform=>({transform})),{duration:540,easing:"cubic-bezier(.16,1,.3,1)",fill:"forwards"});
 }
 row.onpointerenter=e=>slide(e,true);
 row.onpointerleave=e=>slide(e,false);
}

export function journey(host,signal,layout){
 const line=svg("svg",{viewBox:"0 0 1000 4",preserveAspectRatio:"none",class:"journey","aria-hidden":true});
 const progress=svg("path",{d:"M0 2H1000",pathLength:1,stroke:"currentColor","stroke-width":4,"stroke-dasharray":1});
 line.append(progress);
 host.append(line);
 function draw(){
   const local=getComputedStyle(layout).overflowY==="auto";
   const max=local?layout.scrollHeight-layout.clientHeight:document.documentElement.scrollHeight-innerHeight;
   const ratio=max>0?Math.max(0,Math.min(1,(local?layout.scrollTop:scrollY)/max)):0;
   progress.setAttribute("stroke-dashoffset",1-ratio);
 }
 const watch=new ResizeObserver(draw);
 watch.observe(document.body);
 watch.observe(layout);
 watch.observe(layout.lastChild);
 layout.addEventListener("scroll",draw,{passive:true,signal});
 window.addEventListener("scroll",draw,{passive:true,signal});
 window.addEventListener("resize",draw,{signal});
 signal.addEventListener("abort",()=>watch.disconnect());
 draw();
}
