import "./art.js";
import {createAuth} from "./auth.js";
import {createApi} from "./api.js";
import {dashboard} from "./dashboard.js";

const $ = id => document.getElementById(id);
const hero = $("overview"), login = $("login"), button = $("continue");
const feedback = $("feedback"), explain = $("explain");
const title = login.querySelector("h1"), entry = $("entry");
const publicTitle = document.title;
const defaultCopy = explain.textContent;
const nav = $("nav"), menu = $("menu");
let auth, expiry, busy = false, signedIn = false, dispose;

function expand(open) {
  menu.setAttribute("aria-expanded",String(open));
  nav.classList.toggle("open",open);
}
menu.onclick = () => {
  const open = !nav.classList.contains("open");
  expand(open);
  if (open) nav.querySelector("a").focus({preventScroll:true});
};
document.addEventListener("focusin", e => {
  if(!nav.contains(e.target) && e.target !== menu) expand(false);
});
document.addEventListener("click",e => { if (!menu.contains(e.target)) expand(false); });
document.addEventListener("keydown",e => {
  if (e.key==="Escape" && nav.classList.contains("open")) {
    expand(false);
    menu.focus();
  }
});
function highlight(){
  const section = innerHeight + scrollY >= document.documentElement.scrollHeight - 2 ? "faq" : ["faq","process","overview"].find(id=>$(id).getBoundingClientRect().top <= 145);
  for(const link of nav.querySelectorAll("a")){
    if(login.hidden && link.hash === "#"+section) link.setAttribute("aria-current","location");
    else link.removeAttribute("aria-current");
  }
}
function route(focus=false){
  expand(false);
  if(signedIn){
    hero.hidden = login.hidden = $("info").hidden = true;
    document.querySelector("header").hidden = true;
    $("workspace").hidden = false;
    return;
  }
  document.querySelector("header").hidden = false;
  $("workspace").hidden = true;
  const id = location.hash.slice(1);
  const showLogin = id==="login" || id==="dashboard" || (id==="main" && !login.hidden);
  hero.hidden = $("info").hidden = showLogin;
  login.hidden = !showLogin;
  entry.href = showLogin ? "#overview" : "#login";
  entry.firstChild.data = showLogin ? "Home " : signedIn ? "Account " : "Sign in ";
  document.title = showLogin ? (signedIn ? "Account" : "Sign in")+" — CloudDedup" : publicTitle;
  if(showLogin || !["faq","process"].includes(id)) {
    window.scrollTo({top:0,behavior:"instant"});
    if(focus && id!=="main") (showLogin ? title : hero.querySelector("h1")).focus({preventScroll:true});
  } else $(id).scrollIntoView();
  highlight();
}
window.addEventListener("hashchange",()=>route(true));
window.addEventListener("scroll",highlight,{passive:true});
function renderSession(active,message=""){
  if(!active && dispose){
    dispose();
    dispose = undefined;
    history.replaceState(null,"","/#login");
  }
  signedIn = active;
  clearTimeout(expiry);
  title.textContent = active ? "Signed in" : "Sign in"; login.classList.toggle("connected",active);
  explain.textContent = active ? "Your CloudDedup account is connected." : defaultCopy;
  for(const item of document.querySelectorAll('a[href="#login"]')) {
    item.firstChild.data = active ? "Account " : item.closest(".intro") ? "Get started " : "Sign in ";
  }
  feedback.textContent = message;
  busy = false;
  button.disabled = !auth;
  button.firstChild.data = active ? "Sign out " : "Continue with Cognito ";
  if(active) expiry = setTimeout(checkSession,10000);
  document.title = login.hidden ? publicTitle : (active ? "Account" : "Sign in")+" — CloudDedup";
  route();
}
function checkSession(){
  clearTimeout(expiry);
  if(!signedIn) return;
  if(!auth.accessToken()) endSession();
  else expiry = setTimeout(checkSession,10000);
}
function endSession(){
  auth.clear();
  renderSession(false,"Session expired. Sign in again to continue.");
  const exit=document.createElement("button");
  exit.type="button";
  exit.textContent="Sign out of Cognito";
  exit.className="end-session";
  exit.onclick=()=>auth.logout();
  feedback.append(exit);
}
function pending(text){
  busy = true;
  button.disabled = true;
  button.firstChild.data = text;
  feedback.textContent = "";
}
button.onclick = async () => {
  if(busy || !auth) return;
  if(signedIn){
    renderSession(false);
    auth.logout();
    return;
  }
  if(!navigator.onLine) {
    feedback.textContent = "You’re offline. Reconnect to sign in.";
    return;
  }
  pending("Opening Cognito…");
  try { await auth.login(); }
  catch { renderSession(false,"Could not start sign-in. Allow session storage and try again."); }
};
window.addEventListener("pageshow", e => {
  if(e.persisted) {
    auth?.clear();
    renderSession(false);
    route();
  }
});
document.addEventListener("visibilitychange", checkSession);

async function start(){
  const query = new URLSearchParams(location.search);
  const callback = query.has("code") || query.has("error");
  try {
    auth = createAuth(window.oidc);
  } catch {
    if(callback) history.replaceState(null,"","/#login");
    renderSession(false,"Sign-in requires a secure connection and session storage. Check your browser settings and reload.");
    route();
    return;
  }
  if(!callback) { route(); return; }
  const result = auth.finishLogin();
  history.replaceState(null,"","/#login");
  route();
  pending("Checking sign-in…");
  try {
    if (!await result) throw new Error();
    // /health is public. Require a successful protected read before confirming access.
    const api = createApi(auth);
    const stats = await api.stats();
    if(!auth.accessToken()) throw new Error();
    history.replaceState(null,"","/#dashboard");
    renderSession(true);
    dispose = dashboard($("workspace"),api,stats,() => button.click(),endSession);
  } catch(err){
    auth.clear();
    renderSession(false,err.status !== undefined ? "Could not verify API access. Please try again." :
      "Sign-in failed or expired. Please try again.");
  }
}
start();

