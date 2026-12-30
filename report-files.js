/* Local, dependency-free reports. The ZIP writer emits stored OOXML parts
 * only; there is no archive extractor, embedded code or remote resource. */
'use strict';
(function(root){
 const encode=s=>new TextEncoder().encode(s);
 const xml=s=>String(s??'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const crcTab=Array.from({length:256},(_,i)=>{let n=i;for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0});
 function crc(data){let v=0xffffffff;for(const n of data)v=crcTab[(v^n)&255]^(v>>>8);return (v^0xffffffff)>>>0}
 function zip(parts){
    const local=[],directory=[];let offset=0,n=0,size=0;
    const header=(len,fields)=>{const a=new Uint8Array(len),d=new DataView(a.buffer);for(const [k,i,v]of fields)k===4?d.setUint32(i,v,true):d.setUint16(i,v,true);return a};
    for(const [name,raw]of Object.entries(parts)){
        const key=encode(name),bytes=typeof raw==='string'?encode(raw):raw,len=bytes.length,c=crc(bytes);
        const a=header(30,[[4,0,0x04034b50],[2,4,20],[2,6,2048],[2,12,33],[4,14,c],[4,18,len],[4,22,len],[2,26,key.length]]);
        local.push(a,key,bytes);
        const b=header(46,[[4,0,0x02014b50],[2,4,20],[2,6,20],[2,8,2048],[2,14,33],[4,16,c],[4,20,len],[4,24,len],[2,28,key.length],[4,42,offset]]);
        directory.push(b,key);offset+=30+len+key.length;size+=46+key.length;n++;
    }
    const end=header(22,[[4,0,0x06054b50],[2,8,n],[2,10,n],[4,12,size],[4,16,offset]]);
    return new Blob([...local,...directory,end],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
 }
 function docx(v){
   const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
   const A='http://schemas.openxmlformats.org/drawingml/2006/main',P='http://schemas.openxmlformats.org/drawingml/2006/picture',WP=R.replace('officeDocument','drawingml').replace('relationships','wordprocessingDrawing');
   const rel='http://schemas.openxmlformats.org/package/2006/relationships';
   const declaration='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
   const parts={},body=[],imageRels=[];
   const para=(t,size=20,bold=false,color='1A3548',keep=false,center=false,breakBefore=false)=>
     `<w:p><w:pPr>${keep?'<w:keepNext/>':''}${breakBefore?'<w:pageBreakBefore/>':''}<w:spacing w:before="42" w:after="88" w:line="288" w:lineRule="auto"/>${center?'<w:jc w:val="center"/>':''}</w:pPr>
     <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"/>${bold?'<w:b/>':''}
     <w:color w:val="${color}"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r></w:p>`;
   function table(rows){
      const cols=rows[0].length,tw=9760,base=Math.floor(tw/cols),width=Array(cols).fill(base);
      if(cols>=3){width[0]=Math.round(tw*(cols>=5?.24:.3));for(let j=1;j<cols;j++)width[j]=Math.floor((tw-width[0])/(cols-1))}
      const edges=['top','left','right','bottom','insideH','insideV'].map(s=>`<w:${s} w:val="single" w:sz="4" w:color="D6E2E8"/>`).join('');
      const row=(cells,i)=>`<w:tr><w:trPr><w:cantSplit/>${i===0?'<w:tblHeader/>':''}</w:trPr>${width.map((w,j)=>
       `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="${w}"/><w:shd w:val="clear" w:fill="${i===0?'174A59':i%2?'FFFFFF':'F2F7F7'}"/></w:tcPr>${para(cells[j]??'—',cols>=6?16:18,!i,!i?'FFFFFF':'173648')}</w:tc>`).join('')}</w:tr>`;
      return `<w:tbl><w:tblPr><w:tblW w:w="${tw}" w:type="dxa"/><w:tblBorders>${edges}</w:tblBorders><w:tblLayout w:type="fixed"/>
      <w:tblCellMar><w:top w:w="30" w:type="dxa"/><w:left w:w="78" w:type="dxa"/><w:bottom w:w="22" w:type="dxa"/><w:right w:w="78" w:type="dxa"/></w:tblCellMar></w:tblPr>
      <w:tblGrid>${width.map(x=>`<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>${rows.map(row).join('')}</w:tbl>`;
   }
   function picture(pic,id){
      const px=6050000,py=Math.round(px*pic.height/pic.width);
      if(!/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(pic.png))throw Error('PNG source');
      const name='media/field-'+id+'.png',r='rId'+id;
      parts['word/'+name]=Uint8Array.from(atob(pic.png.slice(pic.png.indexOf(',')+1)),n=>n.charCodeAt(0));
      imageRels.push(`<Relationship Id="${r}" Type="${R}/image" Target="${name}"/>`);
      return `<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">
         <wp:extent cx="${px}" cy="${py}"/><wp:docPr id="${id}" name="Figure ${id}" descr="${xml(pic.caption)}"/>
         <a:graphic><a:graphicData uri="${P}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Plot ${id}"/><pic:cNvPicPr/></pic:nvPicPr>
         <pic:blipFill><a:blip r:embed="${r}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
         <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${px}" cy="${py}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
         </pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
   }
   body.push(para('CFDLens    /    AEROSPACE    ·    '+v.version,19,true,'007468',true),para(v.title,37,true,'102E43',true),para(v.byline,20,false,'496478',true),para(v.caseTitle,21,true,'1C5065'),para(v.disclaimer));
   let fig=0;
   for(const sec of v.sections){
     body.push(para(sec.title,25,true,'006D66',true,false,sec.page===true));
     if(sec.note)body.push(para(sec.note));
     if(sec.rows?.length)body.push(table(sec.rows));
     if(sec.after)body.push(para(sec.after,18,false,'4F6378'));
     for(const p of sec.pictures||[]){
       body.push(picture(p,++fig),para(p.caption,18,false,'32556A',false,true));
     }
   }
   const footer=`<w:ftr xmlns:w="${W}"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t>CFDLens     /     </w:t></w:r><w:fldSimple w:instr="PAGE"/></w:p></w:ftr>`;
   parts['word/footer1.xml']=declaration+footer;
   body.push('<w:sectPr><w:footerReference w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1030" w:right="1060" w:bottom="1110" w:left="1060" w:header="540" w:footer="520" w:gutter="0"/></w:sectPr>');
   parts['word/document.xml']=declaration+`<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="${WP}" xmlns:a="${A}" xmlns:pic="${P}"><w:body>${body.join('')}</w:body></w:document>`;
   parts['word/_rels/document.xml.rels']=declaration+`<Relationships xmlns="${rel}"><Relationship Id="footer" Type="${R}/footer" Target="footer1.xml"/>${imageRels.join('')}</Relationships>`;
   parts['_rels/.rels']=declaration+`<Relationships xmlns="${rel}"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`;
   parts['[Content_Types].xml']=declaration+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>';
   return zip(parts);
 }
 const magic='CFDLens.PostProject/1';
 const signature=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
 async function archive(raw,stored){
   const packet=encode(JSON.stringify(raw)),header=encode(JSON.stringify(stored));
   if(header.length>32*1048576||packet.length>128*1048576)throw Error('工程过大，请减少插图或三维图层。');
   const pre=encode([magic,header.length,packet.length,await signature(header),await signature(packet),''].join('\n'));
   return new Blob([pre,header,packet],{type:'application/octet-stream'});
 }
 async function readProject(file){
    if(!file?.size||file.size>161*1048576)throw Error('工程文件过大。');
    const decode=new TextDecoder('utf8',{fatal:true});
    const first=new TextDecoder().decode(await file.slice(0,232).arrayBuffer()).split('\n').slice(0,5);
    const off=encode(first.join('\n')+'\n').length,m=+first[1],n=+first[2];
    if(first[0]!==magic||![m,n].every(k=>Number.isSafeInteger(k)&&k>0)||m>32*1048576||n>128*1048576||off+m+n!==file.size)
      throw Error('工程标识或长度不符。');
    const header=await file.slice(off,off+m).arrayBuffer();
    if(await signature(header)!==first[3])throw Error('场景校验失败');
    const cfg=JSON.parse(decode.decode(header));
    if(!Array.isArray(cfg.figures)||cfg.figures.length>10)throw Error('图件容量不符');
    for(const x of cfg.figures){
       if(!x||x.source!==cfg.source||x.step!==cfg.step||!/^data:image\/png;base64,iVBORw0KGgo[a-zA-Z0-9+/=]*$/.test(x.png)||
           ![1920,2560,3840].includes(x.width)||x.height*16!==x.width*9)throw Error('图件或来源不符');
       const hd=Uint8Array.from(atob(x.png.slice(22,54)),s=>s.charCodeAt(0)),v=new DataView(hd.buffer);
       if(v.getUint32(16)!==x.width||v.getUint32(20)!==x.height)throw Error('图件像素与清单不符。');
    }
    const data=await file.slice(off+m).arrayBuffer();
    if(await signature(data)!==first[4])throw Error('工程记录摘要不符');
    const raw=JSON.parse(decode.decode(data));
    if(raw.schema!=='FoamLab.Result/1'||raw.run_id!==cfg.run||!cfg.source)throw Error('缺少封存的原始复核记录。');
    return {raw,cfg,digest:first[4]};
 }
 const css='body{font:15px/1.6 system-ui,"Microsoft YaHei";margin:auto;padding:22px;max-width:1050px;color:#183549;overflow-wrap:anywhere}.rp-print h1{margin:.2em 0}.rp-print h2,.rp-print small{color:#006c66}.rp-print h2{font-size:19px;border-bottom:1px solid #d8e4eb;margin-top:26px}.rp-print table{border-collapse:collapse;width:100%;font-size:13px}.rp-print th,.rp-print td{white-space:normal;text-align:left;padding:7px 9px;border-bottom:1px solid #dbe5ea}.rp-print th{color:white;background:#194856}.rp-print tr:nth-child(2n) td{background:#f2f7fa}.rp-print figure{margin:16px 0;break-inside:avoid}.rp-print img{display:block;max-width:100%;height:auto;margin:auto}.rp-print figcaption{text-align:center;color:#36596c;font-size:13px}.rp-print .rp-basis{border-left:4px solid #0a776e;padding:9px 15px;background:#eef7f6}.rp-print .fine{font-size:12px;color:#475f6e}@page{size:A4;margin:14mm}@media print{body{padding:0;font-size:10pt}.rp-print table{font-size:9pt}.rp-print tr{break-inside:avoid}.rp-print h2{break-after:avoid}.rp-print th{print-color-adjust:exact}.rp-break{break-before:page}}';
 function content(v){
    return `<article class="rp-print"><small>CFDLens / AEROSPACE　·　${xml(v.version)}</small><h1>${xml(v.title)}</h1>
      <p>${xml(v.byline)}</p><b>${xml(v.caseTitle)}</b><p class="rp-basis">${xml(v.disclaimer)}</p>${v.sections.map((s,j)=>
       `<section class="${s.page?'rp-break':''}"><h2>${xml(s.title)}</h2>${s.note?'<p>'+xml(s.note)+'</p>':''}
       ${s.rows?.length?'<div class="er-scroll"><table><thead><tr>'+s.rows[0].map(t=>'<th>'+xml(t)+'</th>').join('')+'</tr></thead><tbody>'+
         s.rows.slice(1).map(a=>'<tr>'+a.map(t=>'<td>'+xml(t??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':''}
       ${s.after?'<p class="fine">'+xml(s.after)+'</p>':''}${(s.pictures||[]).map(x=>`<figure><img src="${xml(x.png)}" alt="${xml(x.caption)}"><figcaption>${xml(x.caption)}</figcaption></figure>`).join('')}</section>`).join('')}</article>`;
 }
 function html(v){
    return `<!doctype html><html lang="${v.lang==='en'?'en':'zh-CN'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';img-src data:;base-uri 'none';form-action 'none'"><title>${xml(v.title)}</title><style>${css}</style></head><body>${content(v)}</body></html>`;
 }
 const api={docx,html,content,archive,readProject,css,signature};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDReportFiles=api;
})(globalThis);
