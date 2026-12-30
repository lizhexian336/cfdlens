'use strict';
const fs=require('node:fs'),path=require('node:path');
const crypto=require('node:crypto');
const {caseRecord,digest,need}=require('../../knowledge/schemas/validate.cjs');
const home=path.resolve(__dirname,'../..'),root=path.join(home,'knowledge');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const candidate=path.resolve(home,'verification/local/evidence');
const externalRoot=explicit=>explicit||process.env.CFDLENS_EVIDENCE_ROOT||
  [candidate,path.resolve(home,'../evidence'),path.resolve(home,'../验证证据')].find(f=>fs.existsSync(path.join(f,'sources.json')));
function clean(parent,fragment){
  need(typeof fragment==='string'&&/^[A-Za-z0-9./_-]+$/.test(fragment)&&!fragment.includes('..')&&!path.isAbsolute(fragment),'unsafe record name');
  const p=path.resolve(parent,fragment);
  need(p.startsWith(path.resolve(parent)+path.sep),'evidence outside library');
  if(fs.existsSync(p))need(fs.realpathSync.native(p).toLowerCase()===p.toLowerCase(),'linked evidence not accepted');
  return p;
}
function fileHash(p){
 const f=fs.openSync(p,'r'),hash=crypto.createHash('sha256');
 try{
  const before=fs.fstatSync(f),b=Buffer.allocUnsafe(1048576);
  need(before.isFile()&&before.size<=32*1024**3,'unbounded evidence');
  for(;;){const n=fs.readSync(f,b,0,b.length,null);if(!n)break;hash.update(b.subarray(0,n))}
  const after=fs.fstatSync(f);
  need(before.size===after.size&&before.mtimeMs===after.mtimeMs,'changed during read');
  return hash.digest('hex');
 }finally{fs.closeSync(f)}
}
class Library{
 constructor(location,extended=false){
   this.external=externalRoot(location);
   this.sequence=read(path.join(root,'index/catalog.json'));
   const x=this.sequence;
   need(x.schema==='CFDLens.CaseIndex/1'&&digest(Buffer.from(JSON.stringify(x.items)))===x.sha256,'index checksum');
   const keys=new Set(),families=new Map();
   for(const r of x.items){
     need(!keys.has(r.case_id),'duplicate');keys.add(r.case_id);
     for(const k of [r.family,r.group,r.input]){
       need(!families.has(k)||families.get(k)===r.partition,'overlapping source partition');families.set(k,r.partition);
     }
   }
   const lock=path.join(root,'manifests/holdout-v1.json');
   need(fileHash(lock)==='e2c5a04ab00424fdbf1f45abda7a9b879534008d2e89145b2d4655230430f5a6','H1 lock changed');
   const frozen=read(lock).cohort;
   const hold=x.items.filter(x=>x.partition==='holdout');
   need(hold.length===frozen.length&&hold.every(a=>frozen.some(b=>a.case_id===b.id&&a.sha256===b.record_sha256&&a.input===b.input_sha256)),'holdout membership');
   this.catalog=new Map(x.items.map(e=>[e.case_id,e]));
   this.registry=null;
   this.checked=new Map();
   this.extras=new Map();
   this.attachments=new Map();
   if(this.external){
     const f=clean(this.external,'sources.json');
     if(fs.existsSync(f)){
       need(fs.statSync(f).size<8*1024**2,'registry too large');
       this.registry=read(f);
     }
   }
   if(extended)require('./extensions.cjs').include(this);
 }
 record(entry){
   const bytes=fs.readFileSync(this.extras.get(entry.case_id)||clean(root,entry.file));
   need(bytes.length<=262144&&digest(bytes)===entry.sha256,'case checksum '+entry.case_id);
   const x=caseRecord(JSON.parse(bytes));
   for(const k of ['case_id','family','group','partition','role','category','solver','source_type','target'])need(x[k]===entry[k],'mismatched index '+k);
   need(x.checksum===entry.input,'unexpected input');
   return x;
 }
 resolve(uri){
   if(this.attachments.has(uri))return this.attachments.get(uri);
   if(uri.startsWith('store://'))return clean(root,uri.slice(8));
   if(uri.startsWith('local://cases/'))return this.external?clean(this.external,uri.slice(8)):null;
   if(uri.startsWith('local://witness/')){
     const key=uri.slice('local://witness/'.length);
     if(!this.registry||!Object.hasOwn(this.registry,key))return null;
     const entry=this.registry[key];
     if(!entry?.path)return null;
     // Only the local operator registry supplies paths. Case files, received
     // reports and source documents are never used as a path instruction.
     need(path.isAbsolute(entry.path)&&!/^[/\\]{2}/.test(entry.path)&&!entry.path.includes('\0'),'local evidence only');
     const p=path.resolve(entry.path);
     need(!/\.(?:exe|cmd|bat|msi|lic|pem|dll|key|pfx|kdbx|ps1|lnk)$/i.test(p),'unacceptable evidence type');
     if(fs.existsSync(p))need(fs.realpathSync.native(p).toLowerCase()===p.toLowerCase(),'registry path changed');
     return p;
   }
   return null;
 }
 verify(e){
   const p=this.resolve(e.uri);
   if(!p||!fs.existsSync(p))return {uri:e.uri,sha256:e.sha256,state:'MISSING_EVIDENCE'};
   const st=fs.statSync(p);
   const prev=this.checked.get(p);
   const hash=prev&&prev.bytes===st.size&&prev.mtime===st.mtimeMs?prev.sha256:fileHash(p);
   this.checked.set(p,{bytes:st.size,mtime:st.mtimeMs,sha256:hash});
   need(hash===e.sha256,'evidence checksum changed '+e.uri);
   return {uri:e.uri,sha256:hash,state:'VERIFIED',bytes:st.size};
 }
 input(c){
   const checked=c.raw_evidence.map(t=>this.verify(t));
   if(checked.some(x=>x.state==='MISSING_EVIDENCE'))return {checked,raw:null};
   const p=this.resolve(c.raw_evidence[0].uri),limit=24*1024**2;
   need(fs.statSync(p).size<=limit,'unbounded review input');
   const bytes=fs.readFileSync(p);
   need(digest(bytes)===c.checksum,'evidence changed after hashing');
   const raw=JSON.parse(bytes);
   if(c.injection){
     const {mutate}=require('../fixtures/injections.cjs');
     const h=c.raw_evidence.find(v=>v.uri===c.injection.parent);
     need(h&&h.sha256===c.injection.parent_sha256,'unregistered parent');
     const f=this.resolve(h.uri);need(fs.statSync(f).size<=limit,'parent too large');
     const object=mutate(read(f),c.injection.operator);
     need(JSON.stringify(object)===JSON.stringify(raw),'intervention does not reproduce this case');
   }
   return {raw,checked};
 }
}
module.exports={Library,read,home,root,clean,fileHash};
