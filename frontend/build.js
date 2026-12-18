import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import {policy} from "./policy.js";
import {fonts} from "./fonts.js";

const output = "dist";
await mkdir(output+"/fonts",{recursive:true});
for (const file of ["api.js","app.js","auth.js","art.js","config.js","csv.js","site.css","mark.svg",
  "dashboard.js","dashboard.css","motion.js","workflows.js"])
  await copyFile("src/"+file, output+"/"+file);
for (const name of fonts) await copyFile("src/fonts/"+name, output+"/fonts/"+name);
const html = await readFile("src/index.html","utf8");
await writeFile(output+"/index.html",html.replace("__POLICY__",policy));
await copyFile("node_modules/oidc-client-ts/dist/browser/oidc-client-ts.min.js", output+"/oidc.min.js");
for (const name of ["oidc-client-ts", "jwt-decode"])
  await copyFile("node_modules/" + name + "/LICENSE", output+"/" + name + "-LICENSE.txt");

