// Local-only release builder. No AWS SDK, credentials or deployment actions.
import {build,transform} from "esbuild";
import {createHash} from "node:crypto";
import {mkdir,readFile,readdir,writeFile} from "node:fs/promises";
import {fonts} from "./fonts.js";
import {headers,policy} from "./policy.js";
import {apiBase,domain,authority,clientId} from "./src/config.js";

const files=new Map();
const hash=data=>createHash("sha256").update(data).digest("hex");
const src=path=>readFile("src/"+path,"utf8");
const put=(name,data)=>{
 const bytes=Buffer.from(data);
 const key=name.replace(/\.[^.]+$/,ext=>"."+hash(bytes).slice(0,16)+ext);
 files.set(key,bytes);
 return key;
};
function swap(text,original,replacement){
 if(!text.includes(original))throw Error("Missing expected entry: "+original);
 return text.replaceAll(original,replacement);
}
let html=swap(await src("index.html"),"__POLICY__",policy);
let css=await src("site.css")+"\n"+await src("dashboard.css");
for(const font of fonts){
 const asset=put(font,await readFile("src/fonts/"+font));
 css=swap(css,"fonts/"+font,asset);
 html=html.replaceAll("fonts/"+font,asset);
}
const logo=put("mark.svg",await src("mark.svg"));
html=swap(html,"./mark.svg","./"+logo);
const style=put("style.css",(await transform(css,{loader:"css",minify:true,target:"es2022"})).code);
html=swap(html,"./site.css","./"+style);
html=swap(html,'<link rel="stylesheet" href="./dashboard.css">',"");

// Use named ESM exports so unused browser features are excluded.
const entry='import {OidcClient, WebStorageStateStore} from "oidc-client-ts";\n'+
 swap(await src("app.js"),"createAuth(window.oidc)","createAuth({OidcClient,WebStorageStateStore})");
const bundle=await build({
 stdin:{contents:entry,resolveDir:process.cwd()+"/src",loader:"js",sourcefile:"app.js"},
 bundle:true,platform:"browser",format:"esm",minify:true,target:"es2022",write:false,
 define:{"import.meta.production":"true"},legalComments:"none",sourcemap:false,metafile:true
});
for(const path of Object.keys(bundle.metafile.inputs)){
 if(!/^(src\/|app\.js$|node_modules\/(oidc-client-ts|jwt-decode)\/)/.test(path.replaceAll("\\","/")))
   throw Error("Unexpected dependency in release");
}
const script=put("app.js",swap(bundle.outputFiles[0].text,"./mark.svg","./"+logo));
html=swap(html,'<script defer src="./oidc.min.js"></script>',"");
html=swap(html,"./app.js","./"+script).replace(/^[ \t]+/gm,"").replace(/\n{2,}/g,"\n");
files.set("index.html",Buffer.from(html));
for(const lib of ["oidc-client-ts","jwt-decode"])
 put(lib+"-LICENSE.txt",await readFile("node_modules/"+lib+"/LICENSE"));

const checks={
 "private key":/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
 "AWS key":/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
 "credential assignment":/(?:aws_secret_access_key|aws_session_token|client_secret|password|api[_-]?key|access_token|refresh_token)["']?\s*[:=]\s*["'][^"'\s]{8,}["']/i,
 "JWT or bearer literal":/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+|bearer\s+[\w.-]{12,}/i,
 "private config":/\.env\b|process\.env|import\.meta\.env|\.git\//,
 "development code":/localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|sourceMappingURL|__POLICY__|offline-test|cdqa-|qa-invalid|console\.(?:log|debug)\(|\bdebugger\b/i,
 "literal redirect":/(?:redirect_uri|logout_uri)["']?\s*[:=]\s*["']https?:/i
};
const mime={html:"text/html; charset=utf-8",js:"text/javascript; charset=utf-8",css:"text/css; charset=utf-8",woff2:"font/woff2",svg:"image/svg+xml",txt:"text/plain; charset=utf-8"};
const assets=[];
let parserBase=0;
for(const [key,bytes] of files){
 const ext=key.split(".").pop();
 if(!mime[ext])throw Error("Unapproved file type");
 if(ext!=="woff2"){
   let text=bytes.toString();
   if(ext==="js"){
     // oidc-client-ts reads relative query strings with a dummy URL base. This is not a network target.
     text=text.replace(/new URL\(\w+,"http:\/\/127\.0\.0\.1"\)/g,()=>{parserBase++;return "";});
     if(parserBase>1 || ![apiBase,authority,domain,clientId].every(v=>text.includes(v)))throw Error("Check OAuth configuration");
   }
   for(const [label,re] of Object.entries(checks))
     if(re.test(text))throw Error(key+" failed check: "+label);
 }
 assets.push({key,bytes:bytes.length,sha256:hash(bytes),contentType:mime[ext],
   cacheControl:ext==="html"?"no-cache, max-age=0, must-revalidate":"public, max-age=31536000, immutable"});
}
const release=hash(JSON.stringify(assets)).slice(0,16);
const root="release/"+release;
const site=root+"/site";
await mkdir(site,{recursive:true});
for(const key of await readdir(site))if(!files.has(key))throw Error("Unexpected file in release directory");
for(const [key,bytes] of files)await writeFile(site+"/"+key,bytes);
const {["Cache-Control"]:ignored,...security}=headers;
security["Strict-Transport-Security"]="max-age=31536000";
const manifest={release,bytes:assets.reduce((sum,item)=>sum+item.bytes,0),parserBase,security,assets};
await writeFile(root+"/manifest.json",JSON.stringify(manifest,null,2)+"\n");
await writeFile("release/current.txt",release+"\n");
console.log(site,files.size,"files",manifest.bytes,"bytes. Static checks passed. OIDC URL parsing bases:",parserBase);

