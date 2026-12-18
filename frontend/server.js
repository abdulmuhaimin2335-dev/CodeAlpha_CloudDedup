import {createServer} from "node:http";
import {readFile, readdir} from "node:fs/promises";
import {extname} from "node:path";
import {headers} from "./policy.js";

const types = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",
  ".svg":"image/svg+xml",".css":"text/css; charset=utf-8",".woff2":"font/woff2",".txt":"text/plain"};
const files = new Map();
for (const path of await readdir("dist",{recursive:true})) {
  if (types[extname(path)]) files.set("/"+path.replaceAll("\\","/"),path);
}
createServer(async (req,res) => {
  const path = req.url.split("?")[0];
  const file = files.get(path === "/" ? "/index.html" : path);
  if (req.headers.host !== "localhost:3000" || !["GET","HEAD"].includes(req.method) || !file) {
    return res.writeHead(404,headers).end();
  }
  try {
    const bytes = await readFile("dist/"+file);
    res.writeHead(200, {...headers,"Content-Type":types[extname(file)]}).end(bytes);
  } catch {
    res.writeHead(500,headers).end();
  }
}).listen(3000,"localhost",()=>console.log("Open http://localhost:3000/"));
