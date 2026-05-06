var b=class extends Error{constructor(t,n){super(`Entry already exists: ${t}/${n}`),this.name="EntryAlreadyExistsError"}},y=class extends Error{constructor(t,n){super(`Entry not found: ${t}/${n}`),this.name="EntryNotFoundError"}};var h=class extends Error{status;responseBody;constructor(t,n,d){super(d??`editor API request failed (${t})`),this.name="ApiRequestError",this.status=t,this.responseBody=n}},w="apiSource is write-only \u2014 overlay reads from the rendered DOM, not the editor API.";function A(r={}){let t=r.config??C(),n=t.fetch??globalThis.fetch.bind(globalThis),d={write:!0,realtime:!1};async function p(o,i,c){let l={Authorization:`Bearer ${t.getToken()}`,"X-CCMS-Tenant":t.tenant},e={method:o,headers:l};return c!==void 0&&(l["Content-Type"]="application/json",e={...e,body:JSON.stringify(c)}),n(`${L(t.apiUrl)}${i}`,e)}async function f(o,i={}){if(o.ok)return;let c=await P(o),l=i[o.status];throw l?l(c):new h(o.status,c)}return{id:"api",capabilities:d,async get(o,i){throw new Error(w)},async list(o,i){throw new Error(w)},async update(o,i,c){let l=await p("PUT",`/content/${encodeURIComponent(i)}`,{collection:o,patch:c});await f(l,{404:()=>new y(o,i)})},async create(o,i,c){let l=await p("PUT",`/content/${encodeURIComponent(i)}`,{collection:o,data:c});await f(l,{409:()=>new b(o,i)})},async delete(o,i){let c=await p("DELETE",`/content/${encodeURIComponent(i)}?collection=${encodeURIComponent(o)}`);await f(c,{404:()=>new y(o,i)})}}}function C(){if(typeof document>"u")throw new Error("createApiSource(): no document available \u2014 pass options.config explicitly.");let r=T("ccms:api-url"),t=R("ccmsTenant");if(!r)throw new Error('createApiSource(): missing <meta name="ccms:api-url">.');if(!t)throw new Error('createApiSource(): missing <html data-ccms-tenant="...">.');return{apiUrl:r,tenant:t,getToken(){let n=T("ccms:editor-token");if(!n)throw new Error('createApiSource(): missing <meta name="ccms:editor-token">.');return n}}}function T(r){return document.querySelector(`meta[name="${r}"]`)?.getAttribute("content")??null}function R(r){return document.documentElement.dataset[r]??null}function L(r){return r.endsWith("/")?r.slice(0,-1):r}async function P(r){try{return await r.text()}catch{return""}}var M={idle:"rgba(245, 245, 247, 0.62)",saving:"#a78bfa",saved:"#10b981",error:"#ef4444"};function k({saver:r}){let t=null,n=null;function d(e,u){if(!t)return;let a=t.querySelector(".ccms-overlay__dot"),s=t.querySelector(".ccms-overlay__text");a&&(a.style.background=M[e]),s&&(s.textContent=u),n&&clearTimeout(n),(e==="saved"||e==="error")&&(n=setTimeout(()=>d("idle","Edit mode"),2e3))}async function p(e,u){d("saving",`Saving ${e.field}\u2026`);let a=await r(e,u).catch(s=>({ok:!1,error:s.message}));return a.ok?(d("saved",`Saved ${e.field}`),!0):(d("error",`Save failed: ${a.error??"unknown"}`),!1)}function f(e){let u=e.getAttribute("data-ccms-id");if(!u)return;let a=O(u);a&&e.dataset.ccmsAttached!=="1"&&(e.dataset.ccmsAttached="1",e.tagName!=="A"&&e.addEventListener("click",s=>{e.isContentEditable||(s.preventDefault(),s.stopPropagation(),o(e,a))}))}function o(e,u){let a=e.textContent??"";e.contentEditable="plaintext-only",e.spellcheck=!0,e.style.outlineColor="var(--color-accent, #a78bfa)",e.style.outlineStyle="solid",e.focus();let s=document.createRange();s.selectNodeContents(e),s.collapse(!1);let g=window.getSelection();g?.removeAllRanges(),g?.addRange(s);let x=async m=>{e.contentEditable="false",e.style.outlineStyle="";let S=(e.textContent??"").trim();if(!m||S===a.trim()){e.textContent=a;return}await p(u,S)||(e.textContent=a)},v=m=>{m.key==="Escape"?(m.preventDefault(),e.removeEventListener("keydown",v),e.removeEventListener("blur",E),x(!1)):(m.key==="Enter"&&!m.shiftKey||m.key==="s"&&(m.metaKey||m.ctrlKey))&&(m.preventDefault(),e.removeEventListener("keydown",v),e.removeEventListener("blur",E),x(!0))},E=()=>{e.removeEventListener("keydown",v),e.removeEventListener("blur",E),x(!0)};e.addEventListener("keydown",v),e.addEventListener("blur",E)}function i(){t||(t=document.createElement("div"),t.className="ccms-overlay",t.innerHTML=`
      <span class="ccms-overlay__dot" aria-hidden="true"></span>
      <span class="ccms-overlay__text">Edit mode</span>
    `,document.body.appendChild(t),document.body.setAttribute("data-ccms-edit",""))}function c(){if(document.getElementById("ccms-overlay-styles"))return;let e=document.createElement("style");e.id="ccms-overlay-styles",e.textContent=_,document.head.appendChild(e)}function l(){c(),i();for(let u of Array.from(document.querySelectorAll("[data-ccms-id]")))f(u);new MutationObserver(u=>{for(let a of u)for(let s of Array.from(a.addedNodes))if(s instanceof HTMLElement){s.hasAttribute("data-ccms-id")&&f(s);for(let g of Array.from(s.querySelectorAll("[data-ccms-id]")))f(g)}}).observe(document.body,{childList:!0,subtree:!0})}document.readyState==="loading"?document.addEventListener("DOMContentLoaded",l):l()}function O(r){let t=r.split(":");if(t.length!==3)return null;let[n,d,p]=t;return!n||!d||!p?null:{collection:n,id:d,field:p}}var _=`
.ccms-overlay {
  position: fixed;
  bottom: 16px;
  right: 16px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(20, 20, 26, 0.92);
  border: 1px solid rgba(245, 245, 247, 0.16);
  backdrop-filter: blur(12px);
  color: rgba(245, 245, 247, 0.86);
  font-family: var(--font-body, 'Geist', system-ui, -apple-system, sans-serif);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  letter-spacing: 0.02em;
  z-index: 2147483647;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
  transition: opacity 200ms ease;
}
.ccms-overlay__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: rgba(245, 245, 247, 0.62);
  box-shadow: 0 0 8px currentColor;
  transition: background 200ms ease;
}
[data-ccms-edit] [data-ccms-id]:not(a) {
  cursor: text;
  outline: 1px dashed transparent;
  outline-offset: 4px;
  transition: outline-color 120ms ease;
}
[data-ccms-edit] [data-ccms-id]:not(a):hover {
  outline-color: var(--color-accent, #a78bfa);
}
[data-ccms-edit] [data-ccms-id][contenteditable='plaintext-only'] {
  outline-width: 2px;
  outline-style: solid;
  outline-color: var(--color-accent, #a78bfa);
}
`;var $=A();k({saver:async(r,t)=>{try{return await $.update(r.collection,r.id,{[r.field]:t}),{ok:!0}}catch(n){return{ok:!1,error:n.message}}}});
