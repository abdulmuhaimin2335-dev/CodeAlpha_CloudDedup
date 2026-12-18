// Curves interpolate between two profiles, tightening where the lines cross.
const ns = "http://www.w3.org/2000/svg";
function element(parent, name, attrs) {
  const node = document.createElementNS(ns, name);
  for (const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  parent.append(node);
  return node;
}
function drawing(parent, viewBox, stroke, stretch=false) {
  return element(parent, "svg", {viewBox, fill:"none", stroke:"currentColor",
    "stroke-width":stroke, preserveAspectRatio: stretch ? "none" : "xMidYMid meet"});
}
const first = [0,14, 258,16, 318,311, 670,230, 974,160, 1140,93, 1440,185];
const last = [0,196, 282,304, 363,96, 670,159, 1010,229, 1150,330, 1440,8];
for (const host of document.querySelectorAll(".ribbon")) {
  const svg = drawing(host, "0 0 1440 300", .88, true);
  for (let i=0; i<=56; i++) {
    const t = i/56;
    const coords = first.map((x,j) => +(x*(1-t)+last[j]*t).toFixed(2));
    coords[5] -= Math.sin(t*Math.PI)*102;
    coords[9] += Math.sin(t*Math.PI)*154;
    coords[11] -= Math.sin(t*Math.PI)*85;
    element(svg, "path", {d:"M"+coords.slice(0,2)+" C"+coords.slice(2)});
  }
}
const [a,b,c] = [...document.querySelectorAll(".art")].map(host=>drawing(host,"0 0 400 260",1.25));
for(let i=0; i<32; i++){
  element(a,"rect",{x:82+i*3,y:92-i*1.9,width:143,height:137});
  element(b,"ellipse",{cx:200,cy:130,rx:108,ry:43,transform:"rotate("+i*5.625+" 200 130)"});
  element(c,"circle",{cx:150+i*3.25,cy:130,r:99-i*2});
}
