import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";

// Fontshare webfonts stay local. Fetch only missing files on a new checkout.
const sources = {
  "clash-bold.woff2":["BFBSY7LX5W2U2EROCLVVTQP4VS7S4PC3/IIUX4FGTMD2LK2VWD3RVTAS4SSMUN7B5/53RZKGODFYDW3QHTIL7IPOWTBCSUEZK7","532795F825C5A28B807C0323E27939C638E6289D5870C05B962B6C0916407476"],
  "satoshi-bold.woff2":["LAFFD4SDUCDVQEXFPDC7C53EQ4ZELWQI/PXCT3G6LO6ICM5I3NTYENYPWJAECAWDD/GHM6WVH6MILNYOOCXHXB5GTSGNTMGXZR","353A7FBFB4475F0C31470A7449226006CB64211C71055CA9DB860A8ACDAA9F68"],
  "satoshi-medium.woff2":["P2LQKHE6KA6ZP4AAGN72KDWMHH6ZH3TA/ZC32TK2P7FPS5GFTL46EU6KQJA24ZYDB/7AHDUZ4A7LFLVFUIFSARGIWCRQJHISQP","AF02A72246F53AD49C44A591921EDBD39EC8258A03D8CC2E0532AA1E497E85B4"]
};
export const fonts = Object.keys(sources);
await mkdir("src/fonts", {recursive:true});
for(const name of fonts) {
  const path = "src/fonts/"+name;
  const [location,hash] = sources[name];
  let bytes, missing=false;
  try { bytes = await readFile(path); }
  catch(error) {
    if(error.code !== "ENOENT") throw error;
    missing=true;
    const response = await fetch("https://cdn.fontshare.com/wf/"+location+".woff2",
      {redirect:"error",signal:AbortSignal.timeout(20000)});
    if(!response.ok) throw new Error("Cannot download "+name);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  if(createHash("sha256").update(bytes).digest("hex").toUpperCase() !== hash)
    throw new Error("Unexpected font content for "+name);
  if(missing) await writeFile(path,bytes,{flag:"wx"});
}
