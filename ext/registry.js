"use strict";
const THREAD_KEY="bridgeThreads";
function canonical(url) {
  try {
    const a=new URL(url);
    if(a.origin!=="https://chatgpt.com"||a.username||a.password) return null;
    const path=a.pathname.replace(/\/$/, "");
    if(!/^\/c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(path)) return null;
    return a.origin+path;
  } catch {return null;}
}
function normalizeRegistry(items) {
  if (!Array.isArray(items)) return [];
  const seen=new Set(), list=[];
  for(const entry of items) {
    if(!entry||typeof entry.name!=="string"||!entry.name.trim()||entry.name.length>100||canonical(entry.url)!==entry.url||seen.has(entry.url)) continue;
    seen.add(entry.url); list.push({name:entry.name,url:entry.url});
    if(list.length===50) break;
  }
  return list;
}
async function registry() {
  const data=await browser.storage.local.get(THREAD_KEY);
  return normalizeRegistry(data[THREAD_KEY]);
}
