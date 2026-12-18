/* Nexus archive format v1. No third-party dependencies. */
(function (root) {
  "use strict";
  const VERSION = 1;
  const encoder = new TextEncoder();
  const strings = v => typeof v === "string" ? v : "";
  const array = v => Array.isArray(v) ? v : [];
  function hash(text) {
    // Two independent 32-bit hashes; stable across devices and import order.
    let a = 2166136261, b = 0x9e3779b9;
    for (let i=0;i<text.length;i++) { const c=text.charCodeAt(i); a=Math.imul(a^c,16777619); b=Math.imul(b^c,2246822519); }
    return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0");
  }
  const id = (prefix, ...p) => prefix+"-"+hash(JSON.stringify(p)).toUpperCase();
  function iso(v) {
    if (v == null || v === "") return null;
    let value = v;
    if(typeof v === "number") value = v < 100000000000 ? v*1000 : v;
    const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  function contentText(c) {
    if(typeof c==="string") return c;
    if(Array.isArray(c)) return c.map(contentText).filter(Boolean).join("\n");
    if(!c || typeof c!=="object") return "";
    if(Array.isArray(c.parts)) return c.parts.map(contentText).filter(Boolean).join("\n");
    if(typeof c.text==="string") return c.text;
    if(typeof c.content==="string") return c.content;
    if(Array.isArray(c.content)) return contentText(c.content);
    if(typeof c.transcript==="string") return c.transcript;
    if(c.asset_pointer || c.type==="image" || c.content_type==="image_asset_pointer") return "[Image attachment — binary not imported]";
    return "";
  }
  const TAGS = {
    "AI & automation": /\b(ai|llm|gpt|claude|gemini|automation|prompt|agent)\b/i,
    "Software": /\b(app|website|code|coding|python|javascript|extension|github|software|api|programming)\b/i,
    "Business": /\b(startup|business|entrepreneur|revenue|market|company|sales|customer|franchise)\w*/i,
    "Academics": /\b(exam|semester|college|assignment|study|syllabus|test|statistics)\b/i,
    "Research": /\b(research|compare|analysis|market share|study|sources)\b/i,
    "Hardware": /\b(mouse|laptop|phone|battery|keyboard|device|hardware|usb|monitor)\b/i,
    "Creative": /\b(design|story|thumbnail|reels?|illustrat\w*|artwork|video|music)\b/i,
    "Productivity": /\b(productivity|workflow|organize|tracking|reminder|calendar|shortcut|tasks?)\b/i,
    "Finance": /\b(investment|finance|stock|valuation|profit|budget|revenue)\b/i,
    "Gaming": /\b(game|gaming|factorio|player)\b/i
  };
  function tagsFor(text) { return Object.entries(TAGS).filter(([,r])=>r.test(text)).map(([t])=>t); }
  const ROLE = r=>({human:"user",user:"user",assistant:"assistant",system:"system",tool:"tool"}[r]||strings(r)||"unknown");
  function message(raw, role, orig, text, created, parent, branch) {
    return {originalId:strings(orig),role:ROLE(role),text:strings(text),created:iso(created),parentId:strings(parent)||null,activeBranch:branch!==false,attachments:array(raw.attachments).map(a=>({name:strings(a.file_name||a.name),type:strings(a.file_type||a.type),id:strings(a.id||a.file_id)}))};
  }
  function normalizeChat(raw, platform, account, sourceFile, idx) {
    const originalId = strings(raw.id||raw.uuid||raw.conversation_id) || "fallback-"+hash(JSON.stringify([raw.title||raw.name,raw.create_time||raw.created_at,idx,raw.chat_messages?.[0]?.text||""]));
    const cid = id("CHT",platform,account,originalId);
    const title = strings(raw.title||raw.name).trim()||"Untitled conversation";
    let messages = [];
    if(platform==="ChatGPT" && raw.mapping && typeof raw.mapping==="object") {
      const active = new Set(); let n=raw.current_node;
      while(n && raw.mapping[n] && !active.has(n)){active.add(n);n=raw.mapping[n].parent;}
      for(const [key, node] of Object.entries(raw.mapping)) {
        const m=node?.message;
        if(!m)continue;
        const txt=contentText(m.content);
        if(!txt && !array(m.metadata?.attachments).length)continue;
        messages.push(message({attachments:m.metadata?.attachments}, m.author?.role, m.id||key, txt, m.create_time, node.parent, active.size===0||active.has(key)));
      }
      messages.sort((a,b)=>(a.created||"").localeCompare(b.created||""));
    } else {
      const items = array(raw.chat_messages||raw.messages);
      messages=items.map((m,i)=>message(m,m.sender||m.role||m.author?.role,m.uuid||m.id||String(i),contentText(m.content)||strings(m.text),m.created_at||m.create_time||m.timestamp,m.parent_message_uuid||m.parent_id,true)).filter(m=>m.text||m.attachments.length);
    }
    messages.forEach((m,i)=>{m.id=id("MSG",cid,m.originalId||i);});
    const created=iso(raw.create_time??raw.created_at??raw.created)||messages.find(m=>m.created)?.created||null;
    const updated=iso(raw.update_time??raw.updated_at??raw.updated)||[...messages].reverse().find(m=>m.created)?.created||created;
    const users=messages.filter(m=>m.role==="user");
    let snippet=(users[0]?.text||messages[0]?.text||"").replace(/\s+/g," ").slice(0,300);
    const tags=tagsFor(title+" "+users.slice(0,12).map(m=>m.text).join(" ").slice(0,20000));
    // Original chat URLs are convention-based, not guaranteed accessible.
    const link = /^[a-zA-Z0-9_-]+$/.test(originalId)&&!originalId.startsWith("fallback-")
      ? (platform==="ChatGPT"?"https://chatgpt.com/c/":platform==="Claude"?"https://claude.ai/chat/":"")+originalId : "";
    return {id:cid,originalId,title,platform,account,created,updated,sourceFile,link,messageCount:messages.length,tags,snippet,messages};
  }
  function detect(raw) {
    if(raw?.mapping)return "ChatGPT";
    if(raw?.chat_messages||raw?.uuid&&raw?.name!==undefined)return "Claude";
    return null;
  }
  function parseExport(value, account, filename) {
    if(!account?.trim())throw Error("Enter a stable account label before importing.");
    const records=Array.isArray(value)?value:Array.isArray(value?.conversations)?value.conversations:[value];
    const chats=[]; let skipped=0;
    records.forEach((r,i)=>{const p=detect(r);if(!p){skipped++;return;}chats.push(normalizeChat(r,p,account.trim(),filename,i));});
    if(!chats.length)throw Error("No supported ChatGPT or Claude conversations found. Select conversations JSON, not the account profile or entire ZIP.");
    return {chats,skipped};
  }
  function mergeChats(existing,incoming) {
    const out=new Map(existing.map(c=>[c.id,c]));
    for(const c of incoming) {
      const old=out.get(c.id);
      if(!old || !old.messages || old._loaded===false || (c.updated||"") >= (old.updated||"") || c.messageCount>old.messageCount) {
        if(old?.messages?.length){
          const all=new Map(old.messages.map(m=>[m.id,m]));for(const m of c.messages||[])all.set(m.id,m);
          c.messages=[...all.values()].sort((a,b)=>(a.created||"").localeCompare(b.created||"")); c.messageCount=c.messages.length;
          c.tags=[...new Set([...(old.tags||[]),...(c.tags||[])])];
        }
        out.set(c.id,{...c,_loaded:true});
      }
    }
    return [...out.values()];
  }
  function terms(q){return [...new Set(strings(q).toLowerCase().match(/[\p{L}\p{N}_-]+/gu)||[])].filter(t=>t.length>1&&!["the","is","of","to","my","me","for","and","what","which","about","did","with","find","show","have","we","are","all","in","on","a","i"].includes(t));}
  function score(chat,q) {
    if(!q.trim())return 1;
    const t=terms(q); if(!t.length)return 0;
    const title=(chat.title+" "+chat.id+" "+chat.platform+" "+chat.account+" "+(chat.tags||[]).join(" ")).toLowerCase();
    const snippet=strings(chat.snippet).toLowerCase();
    const msg=(chat.messages||[]).map(m=>m.text).join("\n").toLowerCase();
    let s=0, matches=0; for(const w of t){let a=0;if(title.includes(w))a+=8;if(snippet.includes(w))a+=3;if(msg.includes(w))a+=1;if(a)matches++;s+=a;}
    if(!matches)return 0;
    return s+matches/t.length*5;
  }
  function search(chats,q,filter={}) {
    return chats.filter(c=>(!filter.platform||c.platform===filter.platform)&&(!filter.account||c.account===filter.account)&&(!filter.tag||(c.tags||[]).includes(filter.tag)))
      .map(c=>({chat:c,score:score(c,q)})).filter(x=>x.score>0)
      .sort((a,b)=>b.score-a.score||(b.chat.updated||"").localeCompare(a.chat.updated||"")).map(x=>x.chat);
  }
  const intent=/\b(?:i want to|i need to|let.?s|we should|can we|help me|make me|build me|create me|develop|automate|prototype|build|create|make)\b.{0,95}\b(?:app|website|tool|script|extension|dashboard|system|project|business|mvp|game|bot|platform|repository|workflow|product|automati\w*)\b/i;
  function candidates(chats,projects=[]) {
    const used=new Set(projects.flatMap(p=>p.sources||[]));return chats.filter(c=>!used.has(c.id)).flatMap(c=>{
      const hit=(c.messages||[]).find(m=>m.role==="user"&&intent.test(m.text));
      return hit?[{chat:c,excerpt:hit.text.replace(/\s+/g," ").slice(0,220),messageId:hit.id}]:[];
    });
  }
  function summary(c,path) {
    const {messages,_loaded,_path,...rest}=c; return {...rest,messageCount:c.messageCount??messages?.length??0,path};
  }
  function buildArchive(chats,projects,notes=[],maxBytes=2*1024*1024) {
    const files=[], index=[], names=new Set();
    let batch=[], total=2;
    function flush(){if(!batch.length)return;const path="data/chats-"+String(files.length+1).padStart(4,"0")+".json";
      files.push({name:path,text:"["+batch.map(x=>x.json).join(",")+"]"});
      batch.forEach(x=>index.push(summary(x.chat,path)));batch=[];total=2;
    }
    for(const c of chats){if(names.has(c.id))throw Error("Duplicate conversation ID: "+c.id);names.add(c.id);
      if(!Array.isArray(c.messages))throw Error("Load all conversations before exporting.");
      const {_loaded,_path,path,...clean}=c;const json=JSON.stringify(clean), bytes=encoder.encode(json).length;
      if(bytes>90*1024*1024)throw Error("Conversation exceeds 90 MiB: "+c.title);
      if(batch.length&&total+bytes>maxBytes)flush();batch.push({chat:clean,json});total+=bytes+1;
    }flush();
    const manifest={format:"nexus-archive",version:VERSION,generatedAt:new Date().toISOString(),chats:index,projects,notes};
    files.unshift({name:"data/manifest.json",text:JSON.stringify(manifest)});
    if(encoder.encode(files[0].text).length>90*1024*1024)throw Error("Archive index is too large; split by account.");
    return files;
  }
  // Store-only ZIP, keeping code small and compression optional.
  function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
  function zip(files){
    const locals=[], central=[];let offset=0;
    for (const f of files) {
      const name=encoder.encode(f.name), data=encoder.encode(f.text), crc=crc32(data);
      const h=new Uint8Array(30+name.length);const v=new DataView(h.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);
      const d=new Uint8Array(46+name.length);const w=new DataView(d.buffer);w.setUint32(0,0x02014b50,true);w.setUint16(4,20,true);w.setUint16(6,20,true);w.setUint16(8,0x800,true);w.setUint32(16,crc,true);w.setUint32(20,data.length,true);w.setUint32(24,data.length,true);w.setUint16(28,name.length,true);w.setUint32(42,offset,true);d.set(name,46);
      locals.push(h,data);central.push(d);offset+=h.length+data.length;
    }
    const e=new Uint8Array(22),v=new DataView(e.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,central.reduce((n,x)=>n+x.length,0),true);v.setUint32(16,offset,true);
    return new Blob([...locals,...central,e],{type:"application/zip"});
  }
  function validateManifest(m){if(m?.format!=="nexus-archive"||m.version!==VERSION||!Array.isArray(m.chats)||!Array.isArray(m.projects))throw Error("Invalid or unsupported Nexus archive manifest.");
    if(new Set(m.chats.map(c=>c.id)).size!==m.chats.length)throw Error("Duplicate IDs in manifest.");
    for(const c of m.chats){if(!/^CHT-[0-9A-F]+$/.test(c.id)||!/^data\/chats-\d+\.json$/.test(c.path))throw Error("Invalid conversation reference.");}
    return m;
  }
  const api={VERSION,id,iso,contentText,tagsFor,parseExport,mergeChats,terms,score,search,candidates,buildArchive,zip,validateManifest};
  if(typeof module!=="undefined")module.exports=api;else root.NexusData=api;
})(typeof globalThis!=="undefined"?globalThis:this);
