// Finite-volume connectivity, shared by the actual-mesh inspector, cell
// trajectories and isosurface extraction. No solver or external libraries.
using System;
using System.IO;
using System.Globalization;
using System.Collections.Generic;
using System.Diagnostics;
using System.Web.Script.Serialization;
public sealed partial class Plan {
    public string task,field,colour;
    public long markers,temperature,mut,wallDistance;
    public double[] thermo,box;
    public double iso,step,length;
    public double[][] seeds;
    public int limit,maxSteps,sign,inspect;
}
public sealed partial class Stencil {
    Row[] cells3;
    double[] coords;
    int[] first,links,owner,other,heads,incidence,blockAt;
    int faces;
    V coord(int i){return Vertex(coords,i);}
    V node(int f,int j){return coord(links[first[f]+j]);}
    int sides(int f){return first[f+1]-first[f];}
    int next(int f,int cell){return owner[f]==cell?other[f]:owner[f];}
    int patch(int f){
        int b=Array.BinarySearch(blockAt,f);
        if(b<0)b=~b-1;
        return b>=0&&p.blocks[b].boundary?p.blocks[b].tag:0;
    }
    void VolumeStudy(){
        CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
        Tick(1,"validate");
        Check(p.nc<=1700000&&p.nv<=5000000&&p.reuse,"Geometry cache required for the 3D workspace");
        cells3=Geometry();
        for(int i=0;i<p.nc;i++)Check(cells3[i].p.Valid()&&Finite(cells3[i].volume)&&cells3[i].volume>=0,"Invalid cell geometry");
        int nlink=0;
        foreach(var g in p.blocks){faces=checked(faces+g.n);nlink=checked(nlink+g.links);}
        Check(faces<=7900000&&nlink<=42000000,"Topology capacity");
        coords=new double[p.nv*3];reader.Read(p.xyz,coords,coords.Length,8);
        first=new int[faces+1];links=new int[nlink];owner=new int[faces];other=new int[faces];
        heads=new int[p.nc+1];blockAt=new int[p.blocks.Length];
        int index=0,ptr=0,group=0;
        var widths=new int[Block];var nodes=new int[Block*128];
        foreach(var g in p.blocks){
            int begin=ptr;blockAt[group++]=index;
            for(int at=0;at<g.n;at+=Block){
                int n=Math.Min(Block,g.n-at),sum=0;
                reader.Read(g.counts+4L*at,widths,n,4);
                reader.Read(g.pairs+8L*at,pair,n*2,4);
                for(int j=0;j<n;j++){
                    int r=g.Rank(at+j),a=p.cellRanks.Global(r,pair[2*j]),b=g.boundary?pair[2*j+1]:p.cellRanks.Global(r,pair[2*j+1]),w=widths[j];
                    Check(w>=3&&w<=128&&a>=0&&a<p.nc&&(g.boundary?b==0:b>=0&&b<p.nc&&a!=b),"Face adjacency");
                    heads[a+1]++;if(!g.boundary)heads[b+1]++;
                    owner[index]=a;other[index]=g.boundary?-1:b;
                    sum+=w;first[++index]=ptr+sum;
                }
                Check(ptr+sum<=begin+g.links,"Invalid loop offsets");
                reader.Read(g.ids+4L*(ptr-begin),nodes,sum,4);
                int read=0;
                for(int t=0;t<n;t++){
                    int rank=g.Rank(at+t);
                    for(int j=0;j<widths[t];j++){
                        int id=p.vertexRanks.Global(rank,nodes[read++]);
                        Check(id>=0&&id<p.nv,"Loop node");links[ptr++]=id;
                    }
                }
            }
            Check(ptr==begin+g.links,"Dropped vertices");
        }
        for(int c=0;c<p.nc;c++){Check(heads[c+1]>=4&&heads[c+1]<=1024,"Broken cell");heads[c+1]+=heads[c];}
        var cursors=(int[])heads.Clone();incidence=new int[heads[p.nc]];
        for(int f=0;f<faces;f++){
            incidence[cursors[owner[f]]++]=f;
            if(other[f]>=0)incidence[cursors[other[f]]++]=f;
        }
        Tick(60,"adjacency");
        if(p.task=="quality")Quality();
        else if(p.task=="inspect")Inspect();
        else if(p.task=="traces")Traces();
        else if(p.task=="iso")Isosurface();
        else throw new InvalidDataException("Unknown operation");
        Tick(100,"complete");
    }
    V mean(int f){
        V u=new V();
        int a=first[f],b=first[f+1];
        for(int i=a;i<b;i++)u=u+coord(links[i]);
        return u*(1.0/(b-a));
    }
    V areaVector(int f,V u){
        V a=new V(),q=coord(links[first[f+1]-1])-u;
        for(int j=first[f];j<first[f+1];j++){V v=coord(links[j])-u;a=a+q.Cross(v);q=v;}
        return a*.5;
    }
    static V Unit(V v){
        double m=v.Mag();Check(m>0&&Finite(m),"Cannot normalize");return v*(1/m);
    }
    static double[] point(V v){return new double[]{v.x,v.y,v.z};}
    static double Clamp(double x,double a,double b){return Math.Max(a,Math.Min(b,x));}
    void WriteResult(object data){
        string buffer=new JavaScriptSerializer{MaxJsonLength=36*1024*1024,RecursionLimit=40}.Serialize(data);
        using(var stream=new FileStream(p.output,FileMode.CreateNew,FileAccess.Write,FileShare.None,262144))
        using(var w=new StreamWriter(stream,new System.Text.UTF8Encoding(false)))w.Write(buffer);
    }
    void Inspect(){
        int c=p.inspect;Check(c>=0&&c<p.nc,"Target cell index");
        var local=new List<int>{c};var boundary=new List<int>();
        for(int j=heads[c];j<heads[c+1];j++){
            int f=incidence[j],b=next(f,c);
            if(b<0)boundary.Add(patch(f));else if(!local.Contains(b))local.Add(b);
        }
        var result=new List<object>();
        foreach(int i in local){
            var poly=new List<object>();
            for(int j=heads[i];j<heads[i+1];j++){
                int f=incidence[j],n=sides(f);var ring=new double[n][];
                for(int k=0;k<n;k++)ring[owner[f]==i?k:n-1-k]=point(node(f,k));
                poly.Add(new{offset=f,neighbour=next(f,i),boundary=patch(f),vertices=ring});
            }
            result.Add(new{cell=i,center=point(cells3[i].p),volume=cells3[i].volume,faces=poly});
        }
        WriteResult(new{kind="inspect",target=c,adjacent=local.Count-1,patches=boundary,cells=result});
    }
}
