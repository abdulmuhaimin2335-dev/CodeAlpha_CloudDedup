import {icon} from "./motion.js";
import {parseCsv,exportCsv} from "./csv.js";

const statuses={
 unique:"Record verified",duplicate:"Duplicate blocked",review:"Queued for review",
 review_exists:"Already queued or reviewed",invalid:"Invalid record"
};
const example=[{name:"Asha Rao",email:"asha@example.com"},{name:"Asha Rao",email:"asha@example.com"},{name:"Asha Raao",email:"asha.new@example.com"}];
function download(rows,name){
 const link=document.createElement("a");
 link.href=URL.createObjectURL(new Blob([exportCsv(rows)],{type:"text/csv;charset=utf-8"}));
 link.download=name+".csv";
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function valid({name,email}){
 if(!name.trim() || name.length>150 || /[\u0000-\u001f\u007f]/.test(name))return "Check name";
 if(email.length>254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))return "Check email";
 return "";
}
export function workflows(key,data,ui){
 const {el,btn,go,write,api,notice,date,active}=ui;
 const box=el("section","panel work");
 const action=(label,fn,symbol)=>btn(label,fn,"pill solid",symbol);
 function table(headings,rows){
   const t=el("table","",el("thead","",el("tr","",...headings.map(label=>el("th","",label)))));
   const body=el("tbody");
   for(const fields of rows){
     const row=el("tr");
     fields.forEach((value,i)=>{
       const td=el("td","",String(value));
       td.dataset.label=headings[i];
       row.append(td);
     });
     body.append(row);
   }
   t.append(body);
   return t;
 }
 function field(label,type,max){
   const input=el("input");
   input.type=type;input.required=true;input.maxLength=max;
   input.autocomplete="off";
   return [input,el("label","field",label,input)];
 }
 if(key==="records"){
   const input=el("input");
   input.type="search";input.placeholder="Search name or email";
   input.value=ui.filter||"";
   input.setAttribute("aria-label",input.placeholder);
   let matches=[],page=0;
   const exportBtn=btn("Export CSV",()=>download(matches,"CloudDedup-records"),"pill outline","download");
   const results=el("div");
   const count=el("span","muted");count.setAttribute("role","status");
   const draw=()=>{
     count.textContent=matches.length+" verified";
     exportBtn.disabled=!matches.length;
     if(!matches.length){results.replaceChildren(el("p","empty",input.value?"No matching records.":"No verified records yet."));return;}
     const rows=matches.slice(page*20,page*20+20).map(r=>[r.name,r.email,date(r.created_at)]);
     results.replaceChildren(table(["Name","Email","Verified on"],rows));
     if(matches.length>20){
       const prev=btn("Previous",()=>{page--;draw();},"textlink");
       const next=btn("Next",()=>{page++;draw();},"textlink");
       prev.disabled=!page;next.disabled=(page+1)*20>=matches.length;
       results.append(el("div","toolbar",prev,"Page "+(page+1)+" of "+Math.ceil(matches.length/20),next));
     }
   };
   input.oninput=()=>{
     const term=input.value.trim().toLowerCase();
     matches=data.records.filter(r=>[r.name,r.email].some(value=>value.toLowerCase().includes(term)));
     page=0;draw();
   };
   input.oninput();
   box.append(el("div","toolbar",input,count,exportBtn),results);
 }
 if(key==="add"){
   const [name,n]=field("Customer name","text",150);
   const [email,e]=field("Email address","email",254);
   const submit=action("Check and save",null,"add");submit.type="submit";
   const output=el("div","result");output.setAttribute("role","status");
   const form=el("form","form",el("h2","","Customer details"),el("p","muted","A unique record is saved immediately. Close matches go to review."),n,e,submit,output);
   form.onsubmit=event=>{
     event.preventDefault();
     const record={name:name.value.trim(),email:email.value.trim()};
     const error=valid(record);
     if(error){output.textContent=error;return;}
     output.textContent="Checking record…";
     write(()=>api.submit(record),result=>{
       const unique=result.status==="unique",review=result.status==="review";
       const hint=review?"Name similarity: "+result.name_similarity+"%.":result.message;
       output.replaceChildren(icon(unique?"tick":review?"reviews":"warning"),el("div","",el("strong","",statuses[result.status]),el("p","muted",hint)));
       if(review)output.append(btn("Open queue",()=>go("reviews"),"textlink","right"));
       if(unique||review)form.reset();
     },error=>{
       output.textContent=error.message;
       if(error.uncertain)submit.disabled=true;
     });
   };
   box.append(form);
 }
 if(key==="upload"){
   const picker=el("input");picker.type="file";picker.accept=".csv,text/csv";picker.hidden=true;
   const choose=btn("Choose CSV",()=>picker.click(),"pill outline","upload");
   const drop=el("div","drop",el("h2","","Drop a CSV here"),el("p","muted","Use name and email headers. Up to 50 records and 256 KB."),choose,picker);
   const preview=el("div","preview");preview.setAttribute("aria-live","polite");
   let attempt=0,submitting=false;
   async function load(files){
     if(submitting)return;
     const ticket=++attempt;
     const file=files[0];
     preview.replaceChildren();
     if(!file)return;
     if(files.length!==1 || !/\.csv$/i.test(file.name) || file.size>256000 || !file.size){
       preview.textContent="Choose one nonempty CSV file up to 256 KB.";return;
     }
     let text,rows;
     try{text=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());}
     catch{if(active()&&ticket===attempt)preview.textContent="Use a readable UTF-8 CSV file.";return;}
     if(!active() || ticket!==attempt)return;
     if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)){
       preview.textContent="Binary files and control characters are unsupported.";return;
     }
     try{rows=parseCsv(text);}catch(err){preview.textContent=err.message;return;}
     const problems=rows.map(valid);
     const status=el("p","muted",problems.some(Boolean)?"Correct the flagged rows before importing.":"Unique records will be saved. Close matches go to review.");
     const send=action("Import "+rows.length+(rows.length===1?" record":" records"),()=>{
       submitting=true;
       status.textContent="Processing your import…";
       write(()=>api.bulk(rows),result=>{
         submitting=false;
         preview.replaceChildren(el("h2","",result.processed+" processed"),table(["Row","Name","Email","Result"],
          result.results.map((r,i)=>[r.row,rows[i].name,rows[i].email,statuses[r.status]])));
         const added=result.results.filter(r=>r.status==="unique").length;
         notice(added+" saved out of "+result.processed+". See the results for each row.",true);
       },error=>{
         submitting=false;
         status.textContent=error.message;
         if(error.uncertain)send.disabled=true;
       });
     },"upload");
     send.disabled=problems.some(Boolean);
     preview.append(el("div","toolbar",el("h2","","Preview"),send),status,
       table(["Row","Name","Email","Check"],rows.map((r,i)=>[i+1,r.name,r.email,problems[i]||"Ready"])));
   }
   picker.onchange=()=>{load([...picker.files]);picker.value="";};
   drop.ondragover=e=>{e.preventDefault();drop.classList.add("drag");};
   drop.ondragleave=()=>drop.classList.remove("drag");
   drop.ondrop=e=>{e.preventDefault();drop.classList.remove("drag");load([...e.dataTransfer.files]);};
   box.append(drop,btn("Download sample CSV",()=>download(example,"CloudDedup-example"),"textlink","download"),preview);
 }
 if(key==="reviews"){
   if(!data.reviews.length)box.append(el("div","empty",icon("tick"),"No pending reviews."));
   const dialog=el("dialog","decision");
   dialog.setAttribute("aria-labelledby","confirmTitle");
   box.append(dialog);
   for(const review of data.reviews){
     function confirm(decision){
       const approving=decision==="approve";
       const title=el("h2","",approving?"Approve record?":"Reject record?");title.id="confirmTitle";
       const cancel=btn("Cancel",()=>dialog.close(),"pill outline");cancel.autofocus=true;
       const commit=action(approving?"Approve":"Reject",()=>{
         dialog.close();
         write(()=>api.resolve(review.record_id,decision),result=>{
           notice(result.status==="approved"?"Record approved and saved.":"Review rejected.",true);
           go("reviews");
         },error=>{if([404,409].includes(error.status)||error.uncertain)go("reviews");});
       });
       dialog.replaceChildren(title,el("p","",review.name+" · "+review.email),
         el("p","muted",approving?"Confirm this is a distinct customer. Approval adds a verified record.":"The candidate will stay out of verified records. This decision cannot be undone here."),
         el("div","toolbar",cancel,commit));
       dialog.showModal();
     }
     const compare=(label,name,email)=>el("div","candidate",el("span","kicker",label),el("strong","",name),email);
     box.append(el("article","review",
       el("div","panelHead",el("h2","",review.reason),el("span","muted",date(review.created_at))),
       el("div","compare",compare("Incoming",review.name,review.email),compare("Existing",review.matched_name,review.matched_email)),
       el("div","toolbar",el("p","muted",review.similarity+"% name similarity. Verify identity before approval."),
       btn("Reject",()=>confirm("reject"),"pill outline","close"),action("Approve",()=>confirm("approve"),"check"))));
   }
 }
 return box;
}
