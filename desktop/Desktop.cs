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
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly:AssemblyTitle("CFDLens Desktop")]
[assembly:AssemblyProduct("CFDLens Desktop")]
[assembly:AssemblyVersion("0.2.1.0")]
class Lens : Form {
 readonly WebView2 web=new WebView2();
 readonly string root=AppDomain.CurrentDomain.BaseDirectory;
 readonly string storage,history;
 readonly JavaScriptSerializer json=new JavaScriptSerializer();
 const string origin="https://cfdlens.local/index.html";
 bool busy=false;
 public class Msg { public string op,id,axis,coord,normal,error,name; }
 public Lens(){
   Text="CFDLens Desktop 0.2.1";Width=1460;Height=940;MinimumSize=new Size(800,630);
   StartPosition=FormStartPosition.CenterScreen; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
   storage=Path.Combine(root,"LocalData");
   history=Path.Combine(storage,"History");Directory.CreateDirectory(history);
   Directory.CreateDirectory(Path.Combine(storage,"Temp"));
   Controls.Add(web);web.Dock=DockStyle.Fill;Shown+=Start;
   FormClosing+=(sender,e)=>{if(busy){e.Cancel=true;MessageBox.Show("Analysis in progress. Let the current job finish. / 分析中，请等待当前任务结束。");}};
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
    c.NavigationStarting+=(s,e)=>{if(e.Uri!=origin)e.Cancel=true;};
    c.NewWindowRequested+=(s,e)=>{e.Handled=true;};
    c.PermissionRequested+=(s,e)=>{e.State=CoreWebView2PermissionState.Deny;};
    c.WebMessageReceived+=Receive;
    c.Navigate(origin);
   }catch(Exception ex){MessageBox.Show("Check Microsoft Edge WebView2 Runtime / 请检查 WebView2 运行时\n"+ex.Message);Close();}
 }
 void Send(object data){web.CoreWebView2.PostWebMessageAsJson(json.Serialize(data));}
 string FileFor(string id){
   if(id==null||!Regex.IsMatch(id,@"\A[a-f0-9]{32}\z"))throw new Exception("Invalid record");
   return Path.Combine(history,id+".json");
 }
 void RefreshList(){
   var rows=new System.Collections.Generic.List<object>();
   foreach(var item in new DirectoryInfo(history).EnumerateFiles("*.meta").OrderByDescending(x=>x.CreationTimeUtc).Take(200)){
    try{if(item.Length>8192)continue;
     var record=json.DeserializeObject(File.ReadAllText(item.FullName));
     rows.Add(new {row=record,date=item.CreationTime.ToString("yyyy-MM-dd HH:mm:ss")});
    }catch{}
   }
   Send(new {op="history",rows=rows});
 }
 async Task ShowRecord(string id){
   var path=FileFor(id);
   if(new FileInfo(path).Length>128L*1024*1024)throw new Exception("Report exceeds 128 MiB. Use Export JSON.");
   string body=await Task.Run(()=>File.ReadAllText(path,Encoding.UTF8));
   web.CoreWebView2.PostWebMessageAsJson("{\"op\":\"report\",\"doc\":"+body+"}");
 }
 Msg Worker(string job){
   var info=new ProcessStartInfo(Path.Combine(root,"runtime","python.exe"),"-I -B -X utf8 worker.py \""+history+"\"");
   info.WorkingDirectory=root;info.UseShellExecute=false;info.CreateNoWindow=true;
   info.RedirectStandardInput=info.RedirectStandardOutput=info.RedirectStandardError=true;
   info.EnvironmentVariables["TEMP"]=info.EnvironmentVariables["TMP"]=Path.Combine(storage,"Temp");
   using(var p=Process.Start(info)){
    var output=p.StandardOutput.ReadToEndAsync();var err=p.StandardError.ReadToEndAsync();
    byte[] input=Encoding.UTF8.GetBytes(job+"\n");p.StandardInput.BaseStream.Write(input,0,input.Length);p.StandardInput.Close();
    p.WaitForExit();string s=output.Result.Trim();
    if(s.Length==0)throw new Exception("Analysis stopped / 分析中止 "+err.Result.Substring(0,Math.Min(250,err.Result.Length)));
    var reply=new JavaScriptSerializer().Deserialize<Msg>(s);
    if(p.ExitCode!=0||reply.error!=null)throw new Exception(reply.error??"Analysis failed");
    return reply;
   }
 }
 async void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs args){
   if(args.Source!=origin||busy)return;
   busy=true;
   try{
    string s=args.TryGetWebMessageAsString();if(s.Length>2000)throw new Exception("Invalid request");
    Msg m=json.Deserialize<Msg>(s);
    if(m.op=="history"){RefreshList();return;}
    if(m.op=="open"){await ShowRecord(m.id);return;}
    if(m.op=="export"){
      string src=FileFor(m.id);
      using(var d=new SaveFileDialog{Filter="CFD report|*.json",FileName="CFDLens-"+m.id.Substring(0,10)+".json",DefaultExt="json"}){
       if(d.ShowDialog(this)==DialogResult.OK){if(File.Exists(d.FileName))throw new Exception("Choose a new file name / 请选择新文件名");string req=json.Serialize(new {op="export",id=m.id,target=d.FileName});await Task.Run(()=>Worker(req));}
      }return;
    }
    string[] paths=null;
    if(m.op=="select"){
     using(var d=new OpenFileDialog{Filter="CFD (*.sim, *.vtu, *.vtk, *.foam)|*.sim;*.vtu;*.vtk;*.foam",Multiselect=true,CheckFileExists=true,RestoreDirectory=true}){
      if(d.ShowDialog(this)!=DialogResult.OK)return;paths=d.FileNames;
     }
    }else if(m.op=="folder"){
     using(var d=new FolderBrowserDialog{Description="OpenFOAM case / 选择 OpenFOAM 根目录",ShowNewFolderButton=false}){
      if(d.ShowDialog(this)!=DialogResult.OK)return;paths=new[]{d.SelectedPath};
     }
    }else if(m.op=="cut"){FileFor(m.id);paths=new[]{""};}
    else return;
    if(paths.Length>12)throw new Exception("Select up to 12 files / 一次最多 12 份");
    int i=0;string last=null;
    foreach(string p in paths){
      i++;Send(new {op="progress",i=i,total=paths.Length,name=Path.GetFileName(p)});
      try{
       var job=m.op=="cut"?json.Serialize(new {op="cut",id=m.id,axis=m.axis,coord=m.coord,normal=m.normal}):json.Serialize(new {op="analyze",path=p});
       var r=await Task.Run(()=>Worker(job));last=r.id;RefreshList();
      }catch(Exception ex){Send(new{op="error",reason=Path.GetFileName(p)+" "+ex.Message});}
    }
    if(last!=null)await ShowRecord(last);
   }catch(Exception ex){Send(new{op="error",reason=ex.Message});}
   finally{busy=false;Send(new{op="idle"});}
 }
 [STAThread]static void Main(){Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);try{Application.Run(new Lens());}catch(Exception e){MessageBox.Show("Extract to a writable directory / 请解压到可写目录\n"+e.Message);}}
}
