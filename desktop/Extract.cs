using System;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Windows.Forms;
[assembly:AssemblyTitle("CFDLens Desktop 0.3.0 / Extract")]
[assembly:AssemblyVersion("0.3.0.0")]
class Extract {
 static string Hash(Stream s){using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(s)).Replace("-","").ToLowerInvariant();}
 [STAThread] static int Main(string[] args){
  bool test=args.Length==1&&args[0]=="--verify";
  try{
    Application.EnableVisualStyles();
    using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("payload")){
     if(Hash(stream)!="REPLACE_HASH")throw new InvalidDataException("Damaged archive");
     if(test)return 0;
     string dest;
     using(var dialog=new FolderBrowserDialog{Description="Select a parent folder. A new CFDLens-0.3.0 folder will be created. / 选择上级目录，程序会新建 CFDLens-0.3.0 文件夹。"}){
      if(dialog.ShowDialog()!=DialogResult.OK)return 0;
      dest=Path.Combine(dialog.SelectedPath,"CFDLens-0.3.0");
     }
     if(Directory.Exists(dest)||File.Exists(dest))throw new IOException("Already exists. Select another parent location. / 目标目录已存在，请另选上级目录。");
     stream.Position=0;
     using(var zip=new ZipArchive(stream,ZipArchiveMode.Read)){
      foreach(var entry in zip.Entries){
        var path=Path.GetFullPath(Path.Combine(dest,entry.FullName));
        if(!path.StartsWith(dest+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Path");
        Directory.CreateDirectory(Path.GetDirectoryName(path));entry.ExtractToFile(path,false);
      }
     }
     MessageBox.Show("Open / 请双击打开\n"+Path.Combine(dest,"CFDLens.exe"),"CFDLens Desktop");
     return 0;
    }
  }catch(Exception e){if(!test)MessageBox.Show(e.Message,"CFDLens Desktop");return 1;}
 }
}
