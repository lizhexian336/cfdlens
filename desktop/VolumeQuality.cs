// Geometry diagnostics. Defined metrics have their own names, not solver labels.
using System;
using System.IO;
using System.Collections.Generic;
public sealed partial class Stencil {
    bool overlap(int a,int b){
        for(int i=first[a];i<first[a+1];i++)
            for(int j=first[b];j<first[b+1];j++)if(links[i]==links[j])return true;
        return false;
    }
    // A one-to-one prism column must have two disjoint, equally sized end
    // polygons. Each side is a quadrilateral connecting both end loops.
    int across(int c,int inlet){
        int m=sides(inlet),end=-1;
        if(heads[c+1]-heads[c]!=m+2)return -1;
        for(int i=heads[c];i<heads[c+1];i++){
            int f=incidence[i];if(f==inlet)continue;
            if(!overlap(inlet,f)){
                if(end>=0||sides(f)!=m)return -1;
                end=f;
            }else if(sides(f)!=4)return -1;
        }
        if(end<0)return -1;
        for(int i=heads[c];i<heads[c+1];i++){
            int f=incidence[i];if(f==inlet||f==end)continue;
            int mask=0,num=0;
            for(int j=0;j<4;j++){
                int v=links[first[f]+j];bool a=false,b=false;
                for(int k=0;k<m;k++){
                    a|=links[first[inlet]+k]==v;
                    b|=links[first[end]+k]==v;
                }
                if(a==b)return -1;
                if(a){mask|=1<<j;num++;}
            }
            if(num!=2||mask==5||mask==10)return -1;
        }
        return end;
    }
    void Quality(){
        int[] marker=null;
        if(p.markers>0){marker=new int[p.nc];reader.Read(p.markers,marker,p.nc,4);}
        var flag=new int[p.nc];int wallCount=0;
        foreach(FaceRange b in p.blocks)if(b.wallStart>=0&&b.boundary)wallCount+=b.n;
        var ownerVolumes=new List<int>();var stack=new int[1024];int overlaps=0;
        using(var w=new BinaryWriter(new FileStream(p.output,FileMode.CreateNew,FileAccess.Write,FileShare.None,262144))){
          w.Write(0x43465132);w.Write(p.nc);w.Write(wallCount);w.Write(marker==null?0:1);
          int ordinal=0;
          for(int j=0;j<p.blocks.Length;j++){
            var b=p.blocks[j];if(!b.boundary||b.wallStart<0)continue;
            for(int i=0;i<b.n;i++){
                int entry=blockAt[j]+i,cell=owner[entry],n=0,code=0;
                V basePt=mean(entry),norm=Unit(areaVector(entry,basePt))*(-1);
                double h1=0,H=0,last=0,hprev=0,maxGrowth=0;
                if(marker==null)code=4;
                else while(cell>=0&&marker[cell]>0){
                    if(n>=1024||cells3[cell].volume<=0){code=2;break;}
                    int end=across(cell,entry);
                    if(end<0){code=2;break;}
                    V to=mean(end);double proj=norm.Dot(to-basePt);
                    if(!Finite(proj)||proj<=H){code=2;break;}
                    last=proj-H;
                    if(n==0)h1=proj;else maxGrowth=Math.Max(maxGrowth,last/hprev);
                    hprev=last;H=proj;stack[n++]=cell;
                    cell=next(end,cell);entry=end;
                }
                if(code==0)code=n==0?1:cell<0?3:0;
                if(code==0){
                   for(int k=0;k<n;k++){
                     int c=stack[k];
                     if(flag[c]!=0){overlaps++;flag[c]=-1;}else flag[c]=ordinal+1;
                   }
                }
                w.Write(b.wallStart+i);w.Write(b.tag);w.Write(owner[blockAt[j]+i]);
                w.Write(n);w.Write(code);w.Write(h1);w.Write(H);w.Write(last);w.Write(maxGrowth);
                ordinal++;
            }
          }
          Check(ordinal==wallCount,"Prism group registration");
          Tick(72,"columns");
          var invalid=new HashSet<int>();
          if(overlaps>0){
             for(int c=0;c<p.nc;c++)if(flag[c]<0)invalid.Add(c);
          }
          int marked=0,claimed=0;
          // Each face is processed once. Retain only per-cell reductions.
          double[] total=new double[p.nc],good=new double[p.nc],low=new double[p.nc],high=new double[p.nc];
          double[] ortho=new double[p.nc],change=new double[p.nc],signed=new double[p.nc];
          for(int c=0;c<p.nc;c++){low[c]=double.PositiveInfinity;ortho[c]=change[c]=1;}
          for(int f=0;f<faces;f++){
             V mid=mean(f),area=areaVector(f,mid);
             double mag=area.Mag();Check(Finite(mag)&&mag>0,"Face area");
             int a=owner[f],b=other[f];
             V d=(b<0?mid:cells3[b].p)-cells3[a].p;
             double len=d.Mag(),chi=len>0?Clamp(area.Dot(d)/(len*mag),-1,1):-1;
             for(int k=0;k<(b<0?1:2);k++){
                int c=k==0?a:b,nb=k==0?b:a;V radius=mid-cells3[c].p;
                double volume=area.Dot(radius)*(k==0?1:-1);
                total[c]+=mag;if(volume>0)good[c]+=mag;
                signed[c]+=volume/3.0;
                low[c]=Math.Min(low[c],Math.Abs(volume)/mag);
                high[c]=Math.Max(high[c],radius.Mag());
                ortho[c]=Math.Min(ortho[c],chi);
                if(nb>=0&&cells3[nb].volume>0)change[c]=Math.Min(change[c],cells3[c].volume/cells3[nb].volume);
             }
          }
          for(int c=0;c<p.nc;c++){
             if(marker!=null&&marker[c]>0)marked++;
             if(flag[c]>0)claimed++;
             w.Write(cells3[c].volume);
             w.Write(ortho[c]);w.Write(Math.Acos(ortho[c])*180/Math.PI);
             w.Write(good[c]/total[c]);w.Write(change[c]);
             w.Write(low[c]>0?high[c]/low[c]:double.NaN);
             w.Write(signed[c]);w.Write(flag[c]);w.Write(marker==null?-1:marker[c]);
          }
          w.Write(overlaps);w.Write(marked);w.Write(claimed);
        }
        Tick(97,"quality");
    }
}
