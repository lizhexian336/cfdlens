// CFDLens offline cell-centre reconstruction. Source SIM opened read-only.
// Only registered buffer extents from the STAR archive adapter are accepted.
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;
using System.Web.Script.Serialization;

public sealed class FaceRange {
    public int[] rankCounts;
    public int Rank(int index){
        if(rankCounts==null||rankCounts.Length==1)return 0;
        for(int r=0;r<rankCounts.Length;r++){index-=rankCounts[r];if(index<0)return r;}
        throw new InvalidDataException("Invalid face rank");
    }
    public int n, links;
    public int tag,wallStart;
    public long counts, ids, pairs;
    public bool boundary;
}
public sealed class RankMap {
    public int[] owned;
    public string[] aliases;
    int[] start;
    int[][] ghost;
    public void Check(int n){
        if(owned==null||owned.Length==0||owned.Length>128||aliases==null||aliases.Length!=owned.Length)throw new InvalidDataException("Partition shape");
        start=new int[owned.Length];ghost=new int[owned.Length][];
        int count=0;
        for(int r=0;r<owned.Length;r++){
            if(owned[r]<0)throw new InvalidDataException("Negative partition length");
            start[r]=count;count=checked(count+owned[r]);
            var bytes=Convert.FromBase64String(aliases[r]);
            if(bytes.Length%4!=0)throw new InvalidDataException("Invalid aliases");
            ghost[r]=new int[bytes.Length/4];Buffer.BlockCopy(bytes,0,ghost[r],0,bytes.Length);
            foreach(int j in ghost[r])if(j<0||j>=n)throw new InvalidDataException("Ghost outside volume");
        }
        if(count!=n)throw new InvalidDataException("Unequal serial length");
    }
    public int Global(int rank,int index){
        if(index<0||rank<0||rank>=owned.Length)throw new InvalidDataException("Unregistered cell or rank");
        int j=index-owned[rank];
        if(j<0)return index+start[rank];
        if(j>=ghost[rank].Length)throw new InvalidDataException("Unknown ghost");
        return ghost[rank][j];
    }
}
public sealed partial class Plan {
    public RankMap cellRanks,vertexRanks;
    public string source, centres, output;
    public bool reuse;
    public long size, xyz, apparent;
    public int nc, nv;
    public FaceRange[] blocks;
    public long[] variables;
    public int[] select;
}
public sealed partial class Stencil {
    struct V {
        public double x,y,z;
        public V(double x,double y,double z){this.x=x;this.y=y;this.z=z;}
        public static V operator +(V a,V b){return new V(a.x+b.x,a.y+b.y,a.z+b.z);}
        public static V operator -(V a,V b){return new V(a.x-b.x,a.y-b.y,a.z-b.z);}
        public static V operator *(V a,double k){return new V(a.x*k,a.y*k,a.z*k);}
        public double Dot(V b){return x*b.x+y*b.y+z*b.z;}
        public V Cross(V b){return new V(y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x);}
        public double Mag(){return Math.Sqrt(x*x+y*y+z*z);}
        public bool Valid(){return Finite(x)&&Finite(y)&&Finite(z);}
    }
    // Tetrahedral moments relative to a local vertex limit roundoff in thin cells.
    // Face loops retain their saved owner orientation, reversed for the neighbour.
    struct Moments {
        public V o,balance,moment;
        public int faces;
        public double v6,sumArea;
        public void Add(V area2,V center,V[] ring,int n,int sign){
            if(faces++==0)o=ring[0];
            balance=balance+area2*sign;
            sumArea+=area2.Mag();
            V c=center-o,r=ring[n-1]-o;
            for(int k=0;k<n;k++){
                V s=ring[k]-o;
                double v=c.Dot(r.Cross(s))*sign;
                moment=moment+(r+s+c)*v;
                v6+=v;
                r=s;
            }
        }
    }
    struct Row {
        public V p;
        public double volume;
    }
    sealed class Blocks {
        readonly FileStream f;
        readonly byte[] temp=new byte[8*1024*1024];
        public Blocks(FileStream file){f=file;}
        public void Read(long pos,Array target,int length,int width){
            if(length<0 || length>target.Length || pos<0 || pos>f.Length-(long)length*width)
                throw new InvalidDataException("Invalid buffer bounds");
            int done=0,total=checked(length*width);
            f.Position=pos;
            while(done<total){
                int n=Math.Min(temp.Length,total-done),got=0;
                while(got<n){
                    int k=f.Read(temp,got,n-got);
                    if(k<=0)throw new EndOfStreamException();
                    got+=k;
                }
                Buffer.BlockCopy(temp,0,target,done,n);
                done+=n;
            }
        }
    }
    const int Block=8192;
    readonly Plan p;
    readonly Blocks reader;
    readonly Stopwatch sw=Stopwatch.StartNew();
    readonly int[] pair=new int[Block*2];
    static void Check(bool x,string name){if(!x)throw new InvalidDataException(name);}
    static bool Finite(double v){return !double.IsNaN(v)&&!double.IsInfinity(v);}
    static V Vertex(double[] a,int i){return new V(a[3*i],a[3*i+1],a[3*i+2]);}
    static void Put(BinaryWriter w,V a){w.Write(a.x);w.Write(a.y);w.Write(a.z);}
    static V Get(BinaryReader r){return new V(r.ReadDouble(),r.ReadDouble(),r.ReadDouble());}
    void Tick(int fraction,string phase){
        Console.WriteLine(fraction+" "+phase+" "+(Process.GetCurrentProcess().PeakWorkingSet64/1048576)+" "+sw.ElapsedMilliseconds);
        Console.Out.Flush();
    }
    Stencil(Plan plan,FileStream f){
        p=plan;reader=new Blocks(f);
        p.cellRanks.Check(p.nc);p.vertexRanks.Check(p.nv);
        foreach(var g in p.blocks){
           Check(g.rankCounts.Length==p.cellRanks.owned.Length,"Inconsistent rank counts");
           int sum=0;foreach(int n in g.rankCounts){Check(n>=0,"Negative partition count");sum=checked(sum+n);}
           Check(sum==g.n,"Face ranks length");
        }
        Check(BitConverter.IsLittleEndian && f.Length==p.size && p.nc>0 && p.nv>0 &&
            p.nc<=2200000 && p.nv<=6800000 && p.select.Length>0 && p.select.Length<=60000 &&
            p.blocks.Length>0 && p.blocks.Length<=512 && p.variables.Length==5,"Unsupported volume size or selection");
    }
    Row[] Geometry(){
        var cells=new Row[p.nc];
        if(p.reuse){
            using(var r=new BinaryReader(File.OpenRead(p.centres))){
                Check(r.BaseStream.Length==32L*p.nc,"Centre index length");
                for(int j=0;j<p.nc;j++){
                    cells[j].p=Get(r);cells[j].volume=r.ReadDouble();
                }
            }
            Tick(57,"cached");
            return cells;
        }
        var xyz=new double[3*p.nv];
        reader.Read(p.xyz,xyz,xyz.Length,8);
        for(int i=0;i<xyz.Length;i++)Check(Finite(xyz[i])&&Math.Abs(xyz[i])<1e25,"Nonfinite vertex");
        var acc=new Moments[p.nc];
        var widths=new int[Block];
        var links=new int[Block*128];
        var ring=new V[128];
        int step=0,faces=0,last=-1;
        foreach(var g in p.blocks)faces=checked(faces+g.n);
        foreach(var g in p.blocks){
            int cursor=0;
            for(int at=0;at<g.n;at+=Block){
                int n=Math.Min(Block,g.n-at),sum=0;
                reader.Read(g.counts+4L*at,widths,n,4);
                reader.Read(g.pairs+8L*at,pair,2*n,4);
                for(int i=0;i<n;i++){
                    Check(widths[i]>=3&&widths[i]<=128,"Invalid face width");
                    sum+=widths[i];
                }
                Check(cursor+sum<=g.links,"VertexList size");
                reader.Read(g.ids+4L*cursor,links,sum,4);cursor+=sum;
                int ix=0;
                for(int i=0;i<n;i++){
                    int rank=g.Rank(at+i),a=p.cellRanks.Global(rank,pair[2*i]),b=g.boundary?pair[2*i+1]:p.cellRanks.Global(rank,pair[2*i+1]),m=widths[i];
                    Check(a>=0&&a<p.nc&&(g.boundary?b==0:b>=0&&b<p.nc&&a!=b),"FaceCellIndex");
                    V center=new V();
                    for(int j=0;j<m;j++){
                        int v=p.vertexRanks.Global(rank,links[ix++]);Check(v>=0&&v<p.nv,"Vertex index");
                        ring[j]=Vertex(xyz,v);
                        center=center+ring[j];
                    }
                    center=center*(1.0/m);
                    V area2=new V(),prev=ring[m-1]-center;
                    for(int j=0;j<m;j++){
                        V next=ring[j]-center;
                        area2=area2+prev.Cross(next);
                        prev=next;
                    }
                    Check(area2.Dot(area2)>0,"Degenerate face");
                    acc[a].Add(area2,center,ring,m,1);
                    if(!g.boundary)acc[b].Add(area2,center,ring,m,-1);
                }
                step+=n;
                int pct=3+(int)(48.0*step/faces);
                if(pct>last+1){Tick(pct,"geometry");last=pct;}
            }
            Check(cursor==g.links,"Unclaimed vertex references");
        }
        double maxClosure=0;int sign=0,bad=0;
        using(var w=new BinaryWriter(new FileStream(p.centres,FileMode.CreateNew,FileAccess.Write,FileShare.None,262144))){
            for(int i=0;i<p.nc;i++){
                var a=acc[i];double frac=a.balance.Mag()/a.sumArea;
                if(Finite(frac))maxClosure=Math.Max(frac,maxClosure);
                if(a.faces<4||!Finite(frac)||frac>1e-7||!Finite(a.v6)||a.v6==0){
                    cells[i].volume=0;++bad;
                }else{
                    if(sign==0)sign=Math.Sign(a.v6);
                    if(Math.Sign(a.v6)!=sign){cells[i].volume=0;++bad;}
                    else{
                        cells[i].p=a.o+a.moment*(0.25/a.v6);
                        cells[i].volume=Math.Abs(a.v6)/6.0;
                        Check(cells[i].p.Valid(),"Centroid");
                    }
                }
                Put(w,cells[i].p);w.Write(cells[i].volume);
            }
        }
        Console.WriteLine("geometry_result "+sign+" "+bad+" "+maxClosure.ToString("R",System.Globalization.CultureInfo.InvariantCulture));
        Check(sign!=0 && bad<Math.Max(1,p.nc/100),"Volume orientation or closure");
        Tick(57,"centres");
        return cells;
    }
    // Inverse-square weights. Equilibrate columns before solving the three
    // normal equations. A deficient stencil is left unavailable for that cell.
    struct Matrix {
        public int n;
        public double xx,xy,xz,yy,yz,zz;
        public bool Invert(out V x,out V y,out V z,out double rank){
            x=y=z=new V();rank=0;
            if(n<3||xx<=0||yy<=0||zz<=0)return false;
            double a=Math.Sqrt(xx),b=Math.Sqrt(yy),c=Math.Sqrt(zz);
            double i=xy/(a*b),j=xz/(a*c),k=yz/(b*c);
            rank=1+2*i*j*k-i*i-j*j-k*k;
            if(!(rank>1e-10))return false;
            x=new V((1-k*k)/(a*a*rank),(j*k-i)/(a*b*rank),(i*k-j)/(a*c*rank));
            y=new V(x.y,(1-j*j)/(b*b*rank),(i*j-k)/(b*c*rank));
            z=new V(x.z,y.z,(1-i*i)/(c*c*rank));
            return true;
        }
    }
    void Link(int key,int a,int b,Row[] cells,Matrix[] h,V[] rhs,double[][] f){
        if(key<0||cells[a].volume<=0||cells[b].volume<=0)return;
        V d=cells[b].p-cells[a].p;
        double r2=d.Dot(d);
        if(!(r2>0))return;
        V v=d*(1/r2);
        h[key].n++;
        h[key].xx+=v.x*d.x;h[key].xy+=v.x*d.y;h[key].xz+=v.x*d.z;
        h[key].yy+=v.y*d.y;h[key].yz+=v.y*d.z;h[key].zz+=v.z*d.z;
        for(int k=0;k<f.Length;k++)if(f[k]!=null){
            int offset=key*5+k;
            rhs[offset]=rhs[offset]+v*(f[k][b]-f[k][a]);
        }
    }
    void Evaluate(){
        Tick(1,"start");
        Row[] cells=Geometry();
        GC.Collect();GC.WaitForPendingFinalizers();
        int m=p.select.Length;
        var lut=new int[p.nc];
        for(int i=0;i<m;i++){
            int key=p.select[i];
            Check(key>=0&&key<p.nc&&lut[key]==0,"Duplicate or invalid selection");
            lut[key]=i+1;
        }
        var h=new Matrix[m];var rhs=new V[m*5];
        var fields=new double[5][];
        for(int k=0;k<5;k++)if(p.variables[k]>0){
            fields[k]=new double[p.nc];
            reader.Read(p.variables[k],fields[k],p.nc,8);
        }
        Tick(62,"scalars");
        foreach(var g in p.blocks){
            if(g.boundary)continue;
            int last=-1;
            for(int at=0;at<g.n;at+=Block){
                int n=Math.Min(Block,g.n-at);reader.Read(g.pairs+8L*at,pair,2*n,4);
                for(int j=0;j<n;j++){
                    int rank=g.Rank(at+j),a=p.cellRanks.Global(rank,pair[2*j]),b=p.cellRanks.Global(rank,pair[2*j+1]);
                    Check(a>=0&&a<p.nc&&b>=0&&b<p.nc&&a!=b,"Internal adjacency");
                    if(lut[a]>0)Link(lut[a]-1,a,b,cells,h,rhs,fields);
                    if(lut[b]>0)Link(lut[b]-1,b,a,cells,h,rhs,fields);
                }
                int pct=63+(int)(25.0*at/g.n);
                if(pct>last+2){Tick(pct,"stencil");last=pct;}
            }
        }
        V absent=new V(Double.NaN,Double.NaN,Double.NaN);
        double[] proxy=null;
        if(p.apparent>0){proxy=new double[p.nc*3];reader.Read(p.apparent,proxy,proxy.Length,8);}
        int missing=0;
        using(var w=new BinaryWriter(new FileStream(p.output,FileMode.CreateNew,FileAccess.Write,FileShare.None,262144))){
            for(int i=0;i<m;i++){
                int cell=p.select[i];
                V x,y,z;double r;
                bool good=h[i].Invert(out x,out y,out z,out r);
                if(!good)missing++;
                Put(w,cells[cell].p);w.Write(cells[cell].volume);
                w.Write((double)h[i].n);w.Write(r);
                for(int k=0;k<5;k++){
                    V v=rhs[5*i+k];var g=new V(x.Dot(v),y.Dot(v),z.Dot(v));
                    Put(w,good&&fields[k]!=null&&g.Valid()?g:absent);
                }
                Put(w,proxy==null?absent:Vertex(proxy,cell));
            }
        }
        Console.WriteLine("selected_result "+m+" "+missing);
        Tick(100,"complete");
    }
    public static int Main(string[] arg){
        try{
            if(arg.Length!=1)throw new InvalidDataException("Expected one job");
            var js=new JavaScriptSerializer{MaxJsonLength=24*1024*1024};
            var plan=js.Deserialize<Plan>(File.ReadAllText(arg[0],Encoding.UTF8));
            using(var file=new FileStream(plan.source,FileMode.Open,FileAccess.Read,FileShare.Read,262144,FileOptions.RandomAccess)){
                var s=new Stencil(plan,file);
                if(String.IsNullOrEmpty(plan.task))s.Evaluate();else s.VolumeStudy();
            }
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.GetType().Name+" "+e.Message);return 1;}
    }
}
