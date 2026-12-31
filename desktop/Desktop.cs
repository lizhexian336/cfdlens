using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Globalization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:AssemblyTitle("CFDLens Desktop")]
[assembly:AssemblyProduct("CFDLens Desktop")]
[assembly:AssemblyVersion("0.4.1.0")]
class Lens : Form {
 readonly WebView2 web=new WebView2();
 readonly string root=AppDomain.CurrentDomain.BaseDirectory;
 readonly string storage,history;
 readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=2048*1024,RecursionLimit=44};
 const string origin="https://cfdlens.local/index.html";
 bool busy=false;
 bool initialList=true;
 volatile bool cancelRequested=false;
 volatile bool cancellable=false;
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attrs,string name);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
 [DllImport("kernel32.dll")] static extern bool TerminateJobObject(IntPtr job,uint code);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx([In,Out]ulong[] data);
 static long AvailableMiB(){
   ulong[] mem=new ulong[8];mem[0]=64;
   return GlobalMemoryStatusEx(mem)?(long)(mem[2]/1048576):0;
 }
 TaskCompletionSource<Msg> answer=null;
 string challenge=null, activeId=null, activeHash=null, activeReceipt=null;
 public class Msg {
   public string op,id,axis,coord,normal,error,name,sha256,nonce,language,signature;
   public object audit,study;
 }
 public Lens(){
   Text="CFDLens Desktop 0.4.1 · Aero";Width=1460;Height=940;MinimumSize=new Size(800,630);
   StartPosition=FormStartPosition.CenterScreen;Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
   storage=Path.Combine(root,"LocalData");history=Path.Combine(storage,"History");
   Directory.CreateDirectory(history);Directory.CreateDirectory(Path.Combine(storage,"Temp"));
   Controls.Add(web);web.Dock=DockStyle.Fill;Shown+=Start;
   FormClosing+=(sender,e)=>{if(busy){e.Cancel=true;MessageBox.Show("Please wait for this analysis to finish. / 分析中，请等待当前任务结束。");}};
 }
 async void Start(object sender,EventArgs args){
   try{
    var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(storage,"Viewer"));
    await web.EnsureCoreWebView2Async(env);
    var c=web.CoreWebView2;
    c.SetVirtualHostNameToFolderMapping("cfdlens.local",Path.Combine(root,"ui"),CoreWebView2HostResourceAccessKind.Deny);
    c.Settings.AreHostObjectsAllowed=false;c.Settings.AreDefaultScriptDialogsEnabled=false;
    c.Settings.IsPasswordAutosaveEnabled=false;c.Settings.IsGeneralAutofillEnabled=false;
    c.Settings.AreDevToolsEnabled=false;
    c.NavigationStarting+=(s,e)=>{if(e.Uri!=origin||busy)e.Cancel=true;};
    c.NewWindowRequested+=(s,e)=>{e.Handled=true;};
    c.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
    c.WebMessageReceived+=Receive;
    c.DownloadStarting+=SaveLocalDownload;
    c.Navigate(origin);
   }catch(Exception ex){MessageBox.Show("Check Microsoft Edge WebView2 Runtime / 请检查 WebView2 运行时\n"+ex.Message);Close();}
 }
 void Send(object data){web.CoreWebView2.PostWebMessageAsJson(json.Serialize(data));}
 string ExportFolder(){
   string folder=Path.Combine(storage,"Exports");
   Directory.CreateDirectory(folder);
   if((File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)
     throw new Exception("Use a local output folder / 请使用本地导出文件夹");
   return folder;
 }
 void SaveLocalDownload(object sender,CoreWebView2DownloadStartingEventArgs e){
   // User-clicked worksheet and review exports are local blobs. Let the
   // WebView stream large CSV/JSON files instead of a second JS/host copy.
   e.Handled=true;
   try{
     var op=e.DownloadOperation;
     if(!op.Uri.StartsWith("blob:https://cfdlens.local/",StringComparison.Ordinal))
       throw new Exception("Only local exports are supported / 仅支持本地导出");
     string ext=Path.GetExtension(e.ResultFilePath).ToLowerInvariant();
     if(!new[]{".csv",".json",".html",".png",".svg",".docx",".cfdproject"}.Contains(ext))
       throw new Exception("Unknown export format / 不支持的导出类型");
     string name=Regex.Replace(Path.GetFileNameWithoutExtension(e.ResultFilePath),@"[^\p{L}\d._-]","_").Trim(' ','.');
     if(name.Length>72)name=name.Substring(0,72);
     string file=Path.Combine(ExportFolder(),DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+"-"+name+"-"+Guid.NewGuid().ToString("N").Substring(0,6)+ext);
     e.ResultFilePath=file;
     op.StateChanged+=(s,a)=>{
       if(IsDisposed||Disposing)return;
       if(op.State==CoreWebView2DownloadState.Completed)
         Send(new{op="savedFile",file=file});
       if(op.State==CoreWebView2DownloadState.Interrupted)
         Send(new{op="saveError",reason=op.InterruptReason.ToString()});
     };
   }catch(Exception ex){e.Cancel=true;Send(new{op="saveError",reason=ex.Message});}
 }
 string FileFor(string id){
   if(id==null||!Regex.IsMatch(id,@"\A[a-f0-9]{32}\z"))throw new Exception("Invalid record");
   return Path.Combine(history,id+".json");
 }
 static string Hash(byte[] bytes){
   using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","").ToLowerInvariant();
 }
 static void CheckFile(string path,int cap){
   var f=new FileInfo(path);
   if(!f.Exists||f.Length>cap||(f.Attributes&FileAttributes.ReparsePoint)!=0)
       throw new Exception("Invalid or oversized record / 记录缺失、含链接或超出读取范围");
 }
 void RefreshList(string current){
   var rows=new System.Collections.Generic.List<object>();
   foreach(var item in new DirectoryInfo(history).EnumerateFiles("*.meta").OrderByDescending(x=>x.CreationTimeUtc).Take(200)){
    try{
     CheckFile(item.FullName,8192);
     var record=json.Deserialize<Msg>(File.ReadAllText(item.FullName));
     var path=FileFor(record.id);
     if(Path.ChangeExtension(path,".meta")!=item.FullName)continue;
     rows.Add(new {row=new {id=record.id,name=record.name,op=record.op},date=item.CreationTime.ToString("yyyy-MM-dd HH:mm:ss")});
    }catch{}
   }
   Send(new{op="history",rows=rows,current=current});
 }
 // Send one immutable input to the shared diagnosis engine, and wait for its
 // exact receipt before accepting the next item. Never treat a UI post as success.
 async Task ShowRecord(string id){
   var path=FileFor(id);
   CheckFile(path,128*1024*1024);
   var meta=Path.ChangeExtension(path,".meta");
   CheckFile(meta,8192);
   var info=json.Deserialize<Msg>(File.ReadAllText(meta));
   if(info.id!=id)throw new Exception("Invalid history ID");
   var raw=await Task.Run(()=>File.ReadAllBytes(path));
   var hash=Hash(raw);
   if(info.sha256!=null&&info.sha256!=hash)throw new Exception("History changed / 历史文件与记录摘要不一致");
   var body=new UTF8Encoding(false,true).GetString(raw);
   raw=null;
   var pending=new TaskCompletionSource<Msg>(TaskCreationOptions.RunContinuationsAsynchronously);
   answer=pending;challenge=Guid.NewGuid().ToString("N");
   try{
     web.CoreWebView2.PostWebMessageAsJson("{\"op\":\"report\",\"id\":\""+id+"\",\"nonce\":\""+challenge+"\",\"sha256\":\""+hash+"\",\"doc\":"+body+"}");
     body=null;
     if(await Task.WhenAny(pending.Task,Task.Delay(90000))!=pending.Task)throw new Exception("No diagnostic receipt / 未收到诊断回执，请重新核验记录");
     var m=await pending.Task;
     if(m.id!=id||m.sha256!=hash||m.audit==null||!String.IsNullOrEmpty(m.error))
       throw new Exception(m.error??"Diagnostic identity mismatch / 诊断回执不匹配");
     var request=json.Serialize(new {op="diagnose",id=id,sha256=hash,audit=m.audit,language=m.language});
     var receipt=await Task.Run(()=>Worker(request));
     if(receipt.id!=id||receipt.signature==null||!Regex.IsMatch(receipt.signature,"^[a-f0-9]{64}$"))
       throw new Exception("Incorrect diagnostic receipt / 诊断编号不符");
     activeId=id;activeHash=hash;activeReceipt=receipt.signature;
     Send(new{op="confirmed",id=id});
   }finally{answer=null;challenge=null;}
 }
 void NotifyReader(int percentage,string phase,long used,double duration,bool canStop){
   if(IsDisposed||Disposing)return;
   var msg=new{op="resource",percentage=percentage,phase=phase,used=used,seconds=Math.Round(duration,1),free=AvailableMiB(),cancelable=canStop};
   try{BeginInvoke(new Action(()=>{if(!IsDisposed&&busy)Send(msg);}));}catch(InvalidOperationException){}
 }
 Msg Worker(string job){
   var info=new ProcessStartInfo(Path.Combine(root,"runtime","python.exe"),"-I -B -X utf8 worker.py \""+history+"\"");
   info.WorkingDirectory=root;info.UseShellExecute=false;info.CreateNoWindow=true;
   info.RedirectStandardInput=info.RedirectStandardOutput=info.RedirectStandardError=true;
   info.StandardErrorEncoding=Encoding.UTF8;info.StandardOutputEncoding=Encoding.UTF8;
   info.EnvironmentVariables["TEMP"]=info.EnvironmentVariables["TMP"]=Path.Combine(storage,"Temp");
   string operation=new JavaScriptSerializer{MaxJsonLength=2097152}.Deserialize<Msg>(job).op;
   bool read=operation=="analyze"||operation=="cut"||operation=="gradients"||operation=="spatial"||operation=="array"||operation=="qualitycsv"||operation=="reopen";
   if(read)info.EnvironmentVariables["CFDLENS_PROGRESS"]="1";
   if(read&&cancelRequested)throw new OperationCanceledException("已取消读取，原档和历史保持不变。");
   using(var p=Process.Start(info)){
    IntPtr group=IntPtr.Zero;
    var watch=Stopwatch.StartNew();
    try{
     if(read){
       group=CreateJobObject(IntPtr.Zero,null);
       if(group!=IntPtr.Zero&&!AssignProcessToJobObject(group,p.Handle)){CloseHandle(group);group=IntPtr.Zero;}
     }
     var output=p.StandardOutput.ReadToEndAsync();
     int pct=0;long peak=0;string phase="只读核对 · Preparing";string err="";
     var guard=new object();
     p.ErrorDataReceived+=(sender,e)=>{
       if(e.Data==null)return;
       var words=e.Data.Split(new[]{'|'},3);int current;
       lock(guard){
         if(words.Length==3&&words[0]=="PROGRESS"&&Int32.TryParse(words[1],out current)){
           pct=Math.Max(pct,Math.Min(100,current));phase=words[2];if(pct>=96)cancellable=false;
         }else if(err.Length<256)err+=e.Data.Substring(0,Math.Min(e.Data.Length,256))+" ";
       }
     };
     p.BeginErrorReadLine();
     cancellable=read;
     byte[] input=Encoding.UTF8.GetBytes(job+"\n");p.StandardInput.BaseStream.Write(input,0,input.Length);p.StandardInput.Close();
     while(!p.WaitForExit(250)){
       if(!read)continue;
       if(cancelRequested&&cancellable){
          // This job contains only this request's reader and its own helpers.
          if(group==IntPtr.Zero||!TerminateJobObject(group,1223))try{p.Kill();}catch(InvalidOperationException){}
          p.WaitForExit(6000);
          throw new OperationCanceledException("已取消本次读取，原始 SIM 和既有记录未修改。 / Read cancelled.");
       }
       long memory=0;
       try{p.Refresh();memory=p.WorkingSet64/1048576;peak=Math.Max(peak,memory);}catch(InvalidOperationException){}
       lock(guard)NotifyReader(pct,phase,memory,watch.Elapsed.TotalSeconds,cancellable);
     }
     p.WaitForExit();string s=output.Result.Trim();
     if(s.Length==0)throw new Exception("Analysis stopped / 分析中止 "+err.Substring(0,Math.Min(250,err.Length)));
     var reply=new JavaScriptSerializer().Deserialize<Msg>(s);
     if(p.ExitCode!=0||reply.error!=null)throw new Exception(reply.error??"Analysis failed");
     if(read)NotifyReader(100,"核实界面和诊断回执",peak,watch.Elapsed.TotalSeconds,false);
     return reply;
    }finally{cancellable=false;if(group!=IntPtr.Zero)CloseHandle(group);}
   }
 }
 async Task SavePdf(){
   using(var d=new SaveFileDialog{Filter="PDF|*.pdf",FileName="CFDLens-review-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+".pdf",InitialDirectory=ExportFolder(),DefaultExt="pdf",OverwritePrompt=true}){
     if(d.ShowDialog(this)!=DialogResult.OK)return;
     if(File.Exists(d.FileName)||!d.FileName.EndsWith(".pdf",StringComparison.OrdinalIgnoreCase))
       throw new Exception("Choose a new PDF filename / 请选择新 PDF 文件名");
     var temp=Path.Combine(storage,"Temp",Guid.NewGuid().ToString("N")+".pdf");
     var c=web.CoreWebView2;
     Exception failure=null;
     try{
       await c.ExecuteScriptAsync("window.CFDPrintReady=0;window.CFDLensPrint(true).then(ok=>window.CFDPrintReady=ok?1:-1).catch(()=>window.CFDPrintReady=-1)");
       string ready="0";
       for(int j=0;j<160&&ready=="0";j++){
          await Task.Delay(80);
          ready=await c.ExecuteScriptAsync("window.CFDPrintReady");
       }
       if(ready!="1")throw new Exception("Wait for a complete review / 请等待当前结果加载完成");
       var settings=c.Environment.CreatePrintSettings();settings.ShouldPrintBackgrounds=true;settings.ShouldPrintHeaderAndFooter=false;
       if(!await c.PrintToPdfAsync(temp,settings))throw new Exception("PDF export failed / PDF 导出未成功");
       CheckFile(temp,128*1024*1024);
       File.Copy(temp,d.FileName,false);
       Send(new{op="savedFile",file=d.FileName});
     }catch(Exception ex){failure=ex;}
     try{await c.ExecuteScriptAsync("window.CFDLensPrint(false)");}
     finally{if(File.Exists(temp))File.Delete(temp);}
     if(failure!=null)throw failure;
   }
 }
 async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args){
   if(args.Source!=origin)return;
   Msg m=null;
   try{
     string s=args.TryGetWebMessageAsString();if(s.Length>2048*1024)throw new Exception("Invalid request");
     m=json.Deserialize<Msg>(s);
     if(m==null||String.IsNullOrEmpty(m.op))return;
   }catch{return;}
   if(m.op=="receipt"){
     if(answer!=null&&m.nonce==challenge)answer.TrySetResult(m);
     return;
   }
   if(m.op=="cancel"){if(busy&&cancellable)cancelRequested=true;return;}
   if(busy)return;
   cancelRequested=false;
   busy=true;
   try{
    if(m.op=="history"){
      RefreshList(null);
      if(!initialList)return;
      initialList=false;
      // Only a local history identifier. Never open a SIM, a path from a
      // document or an external URL on startup. No automatic re-extraction.
      string pinned=Path.Combine(storage,"StartHere.txt"),id=null;
      var argv=Environment.GetCommandLineArgs();
      if(argv.Length==3&&argv[1]=="--review")id=argv[2];
      else if(argv.Length==1&&File.Exists(pinned)){
        CheckFile(pinned,80);id=File.ReadAllText(pinned).Trim();
      }
      if(!String.IsNullOrEmpty(id)){
        if(!Regex.IsMatch(id,"\\A[a-f0-9]{32}\\z"))throw new Exception("Invalid startup record / 启动记录编号无效");
        CheckFile(FileFor(id),128*1024*1024);
        Send(new{op="startup",id=id});
        await ShowRecord(id);RefreshList(id);
      }
      return;
    }
    if(m.op=="cache"){
      await Task.Run(()=>Worker("{\"op\":\"cache\"}"));
      Send(new{op="cleared"});return;
    }
    if(m.op=="exports"){
      Process.Start(new ProcessStartInfo{FileName=ExportFolder(),UseShellExecute=true});
      return;
    }
    if(m.op=="open"){
      FileFor(m.id);
      string id=m.id;
      try{
        var request=json.Serialize(new {op="reopen",id=m.id});
        var extra=await Task.Run(()=>Worker(request));
        if(extra.id!=null)id=extra.id;
      }catch(OperationCanceledException){throw;}catch(Exception){
        Send(new{op="wallNotice"});
      }
      await ShowRecord(id);
      RefreshList(id);
      return;
    }
    if(m.op=="pdf"){await SavePdf();return;}
    if(m.op=="export"||m.op=="qualitycsv"||m.op=="cut"||m.op=="gradients"||m.op=="spatial"||m.op=="array"){
      FileFor(m.id);
      if(m.id!=activeId||m.sha256!=activeHash)throw new Exception("Reopen the correct record / 请重开目标记录");
    }
    if(m.op=="qualitycsv"){
      var req=json.Serialize(new{op="qualitycsv",id=activeId,sha256=activeHash,study=m.study});
      var r=await Task.Run(()=>Worker(req));
      if(!Regex.IsMatch(r.name,@"^CFDLens-quality-[0-9a-f]{32}\.csv$"))throw new Exception("Bad output");
      Send(new{op="savedFile",file=Path.Combine(ExportFolder(),r.name)});return;
    }
    if(m.op=="export"){
      using(var d=new SaveFileDialog{Filter="CFD report|*.json",FileName="CFDLens-"+m.id.Substring(0,10)+"-"+DateTime.Now.ToString("HHmmss")+".json",InitialDirectory=ExportFolder(),DefaultExt="json"}){
       if(d.ShowDialog(this)==DialogResult.OK){
         if(File.Exists(d.FileName))throw new Exception("Choose a new file name / 请选择新文件名");
         string req=json.Serialize(new {op="export",id=m.id,sha256=activeHash,signature=activeReceipt,target=d.FileName});
         await Task.Run(()=>Worker(req));Send(new{op="savedFile",file=d.FileName});
       }
      }return;
    }
    string[] paths=null;
    if(m.op=="select"){
     using(var d=new OpenFileDialog{Filter="CFD cases|*.sim;*.vtu;*.vtk;*.foam;star-run.json;star-export.json|STAR-CCM+|*.sim;star-run.json;star-export.json|VTK|*.vtu;*.vtk|OpenFOAM|*.foam",Multiselect=true,CheckFileExists=true,RestoreDirectory=true}){
      if(d.ShowDialog(this)!=DialogResult.OK)return;paths=d.FileNames;
     }
    }else if(m.op=="folder"){
     using(var d=new FolderBrowserDialog{Description="OpenFOAM case / 选择 OpenFOAM 根目录",ShowNewFolderButton=false}){
      if(d.ShowDialog(this)!=DialogResult.OK)return;paths=new[]{d.SelectedPath};
     }
    }else if(m.op=="cut"||m.op=="gradients"||m.op=="spatial"||m.op=="array"){paths=new[]{""};}
    else throw new Exception("Unknown request");
    if(paths.Length>12)throw new Exception("Select up to 12 files / 一次最多 12 份");
    int i=0;string last=null;
    foreach(string p in paths){
      if(cancelRequested)break;
      i++;Send(new {op="progress",i=i,total=paths.Length,name=Path.GetFileName(p)});
      try{
       var job=(m.op=="cut"||m.op=="gradients"||m.op=="spatial"||m.op=="array")?json.Serialize(new {op=m.op,id=m.id,sha256=activeHash,axis=m.axis,coord=m.coord,normal=m.normal,study=m.study}):json.Serialize(new {op="analyze",path=p});
       var r=await Task.Run(()=>Worker(job));
       await ShowRecord(r.id);last=r.id;
      }catch(Exception ex){Send(new{op="error",reason=Path.GetFileName(p)+" "+ex.Message});}
    }
    RefreshList(last);
   }catch(Exception ex){Send(new{op="error",reason=ex.Message});}
   finally{busy=false;Send(new{op="idle"});}
 }
 [STAThread]static void Main(){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);try{Application.Run(new Lens());}catch(Exception e){MessageBox.Show("Extract to a writable directory / 请解压到可写目录\n"+e.Message);}}
}
