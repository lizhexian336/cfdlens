// Linear isosurfaces of a cell-centre / shared-face / edge tetrahedralization.
// Cell-centred values are kept immutable. Interpolation is for display only.
using System;
using System.Collections.Generic;
using System.IO;
public sealed partial class Stencil {
    public double[] Derivative(string name){
        bool flow=name=="qcriterion"||name=="vort"||name=="grad_v"||name.Length==3&&"uvw".IndexOf(name[0])>=0;
        bool density=name=="grad_rho"||name.StartsWith("rho_");
        bool mag=name=="grad_p"||name=="grad_rho";
        int col=density?1:0;
        double[] raw=flow?null:Column(p.variables[col]);
        if(flow)Velocity();
        var mat=new Matrix[p.nc];var rhs=new V[p.nc*(flow?3:1)];
        for(int f=0;f<faces;f++){
            int a=owner[f],b=other[f];
            if(b<0||cells3[a].volume<=0||cells3[b].volume<=0)continue;
            V delta=cells3[b].p-cells3[a].p;
            double d2=delta.Dot(delta);if(!(d2>0))continue;
            V w=delta*(1/d2);
            for(int n=0;n<2;n++){
                int i=n==0?a:b;
                mat[i].n++;
                mat[i].xx+=w.x*delta.x;mat[i].xy+=w.x*delta.y;mat[i].xz+=w.x*delta.z;
                mat[i].yy+=w.y*delta.y;mat[i].yz+=w.y*delta.z;mat[i].zz+=w.z*delta.z;
                if(flow){
                   int j=i*3;
                   rhs[j]=rhs[j]+w*(ux[b]-ux[a]);rhs[j+1]=rhs[j+1]+w*(uy[b]-uy[a]);rhs[j+2]=rhs[j+2]+w*(uz[b]-uz[a]);
                }else rhs[i]=rhs[i]+w*(raw[b]-raw[a]);
            }
        }
        var output=new double[p.nc];
        for(int c=0;c<p.nc;c++){
            V x,y,z;double rank;
            if(!mat[c].Invert(out x,out y,out z,out rank)){output[c]=double.NaN;continue;}
            if(!flow){
                V t=new V(x.Dot(rhs[c]),y.Dot(rhs[c]),z.Dot(rhs[c]));
                output[c]=mag?t.Mag():name.EndsWith("_x")?t.x:name.EndsWith("_y")?t.y:t.z;continue;
            }
            V a=rhs[c*3],b=rhs[c*3+1],d=rhs[c*3+2];
            V u=new V(x.Dot(a),y.Dot(a),z.Dot(a)),v=new V(x.Dot(b),y.Dot(b),z.Dot(b)),w=new V(x.Dot(d),y.Dot(d),z.Dot(d));
            V curl=new V(w.y-v.z,u.z-w.x,v.x-u.y);
            if(name=="vort")output[c]=curl.Mag();
            else if(name=="grad_v")output[c]=Math.Sqrt(u.Dot(u)+v.Dot(v)+w.Dot(w));
            else if(name=="qcriterion")output[c]=-.5*(u.x*u.x+v.y*v.y+w.z*w.z+2*(u.y*v.x+u.z*w.x+v.z*w.y));
            else {
                V t=name[0]=='u'?u:name[0]=='v'?v:w;
                output[c]=name[2]=='x'?t.x:name[2]=='y'?t.y:t.z;
            }
        }
        return output;
    }
    double[] Scalars(){
       string k=p.field;
       if(k=="grad_p"||k=="grad_rho"||k=="grad_v"||k=="vort"||k=="qcriterion"||k.StartsWith("rho_")||
           (k.Length==3&&k[1]=='_'&&"puvw".IndexOf(k[0])>=0))return Derivative(k);
       if(p.rawColumn>0)return Column(p.rawColumn);
       if(k=="pressure")return Column(p.variables[0]);
       if(k=="density")return Column(p.variables[1]);
       if(k=="temperature")return Column(p.temperature);
       if(k=="wall_distance")return Column(p.wallDistance);
       if(k=="mu_t")return Column(p.mut);
       Velocity();var z=new double[p.nc];
       if(p.temperature>0)temp=Column(p.temperature);
       if(p.variables[0]>0)pres=Column(p.variables[0]);
       if(p.variables[1]>0)den=Column(p.variables[1]);
       var r=p.thermo;
       for(int c=0;c<p.nc;c++){
          V v=velocity(c);double speed=v.Mag();
          double T=temp==null?double.NaN:temp[c];
          double ma=r[0]>1&&r[1]>0&&T>0?speed/Math.Sqrt(r[0]*r[1]*T):double.NaN;
          double p0=pres==null?double.NaN:pres[c]+r[2];
          double factor=1+.5*(r[0]-1)*ma*ma;
          double pt=p0>0?p0*Math.Pow(factor,r[0]/(r[0]-1)):double.NaN;
          switch(k){
            case "u":z[c]=v.x;break;case "v":z[c]=v.y;break;case "w":z[c]=v.z;break;
            case "speed":z[c]=speed;break;case "mach":z[c]=ma;break;
            case "p_abs":z[c]=p0;break;case "cp":z[c]=(pres[c]-r[3])/r[4];break;
            case "dynamic":z[c]=.5*den[c]*speed*speed;break;
            case "tt":z[c]=T*factor;break;case "pt":z[c]=pt;break;case "pt_gauge":z[c]=pt-r[2];break;
            case "pt_recovery":z[c]=pt/r[8];break;case "pt_loss":z[c]=(r[8]-pt)/r[4];break;
            case "delta_s":z[c]=r[10]*Math.Log(T/r[5])-r[1]*Math.Log(p0/r[9]);break;
            case "re_ref":z[c]=den[c]*speed*r[6]/r[7];break;
            default:throw new InvalidDataException("No supported scalar source");
          }
       }
       return z;
    }
    bool InBox(V x){
        var b=p.box;
        return b==null||b.Length==0||(b.Length==6&&x.x>=b[0]&&x.x<=b[1]&&x.y>=b[2]&&x.y<=b[3]&&x.z>=b[4]&&x.z<=b[5]);
    }
    int isocount=0,skipTets=0;
    BinaryWriter faithful;
    const int MaxFull=775000;
    double surfaceArea=0;
    readonly V[] corners=new V[4];
    readonly double[] values=new double[4];
    readonly int[] positive=new int[4],negative=new int[4];
    readonly List<double[]> triangles3=new List<double[]>();
    V Crossing(int a,int b){
        double w=(p.iso-values[a])/(values[b]-values[a]);
        return corners[a]+(corners[b]-corners[a])*w;
    }
    void AddIso(int c,V a,V b,V d){
        double area=.5*(b-a).Cross(d-a).Mag();
        if(!(area>1e-28)||!Finite(area))return;
        surfaceArea+=area;isocount++;
        if(isocount<=MaxFull){
            faithful.Write(c);
            foreach(V v in new V[]{a,b,d}){faithful.Write((float)v.x);faithful.Write((float)v.y);faithful.Write((float)v.z);}
        }
        // Deterministic display subset. Neither the full area nor cell-based
        // engineering statistics depend on this rendering limit.
        int at=isocount-1;
        if(at>=p.limit){
            uint code=(uint)isocount;
            unchecked{code=(code^61)^(code>>16);code*=9;code^=code>>4;code*=0x27d4eb2d;code^=code>>15;}
            at=(int)(code%(uint)isocount);
            if(at>=p.limit)return;
        }
        double[] row=new[]{(double)c,a.x,a.y,a.z,b.x,b.y,b.z,d.x,d.y,d.z};
        if(triangles3.Count<=at)triangles3.Add(row);else triangles3[at]=row;
    }
    void March(int c,int sign){
       int np=0,nn=0;
       for(int j=0;j<4;j++){
           if(!Finite(values[j])){skipTets++;return;}
           if(values[j]>=p.iso)positive[np++]=j;else negative[nn++]=j;
       }
       if(nn==0||np==0)return;
       double v6=(corners[1]-corners[0]).Dot((corners[2]-corners[0]).Cross(corners[3]-corners[0]));
       if(sign*v6<=1e-30){skipTets++;return;}
       if(np==2){
           int i=positive[0],j=positive[1],a=negative[0],b=negative[1];
           V x=Crossing(i,a),y=Crossing(i,b),z=Crossing(j,a),w=Crossing(j,b);
           AddIso(c,x,y,w);AddIso(c,x,w,z);
       }else{
           int m=np==1?positive[0]:negative[0];var other3=np==1?negative:positive;
           AddIso(c,Crossing(m,other3[0]),Crossing(m,other3[1]),Crossing(m,other3[2]));
       }
    }
    void Isosurface(){
       Check(p.limit>=500&&p.limit<=110000&&Finite(p.iso),"Surface budget");
       double[] cellValue=Scalars();
       GC.Collect();Tick(77,"vertex");
       var vs=new double[p.nv];var weights=new double[p.nv];var seen=new int[p.nv];
       int inactive=0,inside=0;double min=double.MaxValue,max=-double.MaxValue;
       for(int c=0;c<p.nc;c++){
          bool valid=Finite(cellValue[c])&&cells3[c].volume>0;
          if(!valid)inactive++;
          else if(InBox(cells3[c].p)){inside++;min=Math.Min(min,cellValue[c]);max=Math.Max(max,cellValue[c]);}
          for(int h=heads[c];h<heads[c+1];h++){
             int f=incidence[h];
             for(int i=first[f];i<first[f+1];i++){
                int v=links[i];if(seen[v]==c+1)continue;
                seen[v]=c+1;
                if(!valid){vs[v]=double.NaN;continue;}
                double w=1.0/Math.Max((coord(v)-cells3[c].p).Mag(),1e-18);
                vs[v]+=w*cellValue[c];weights[v]+=w;
             }
          }
       }
       Check(inside>0,"No cell centers in selected volume");
       for(int i=0;i<p.nv;i++)vs[i]=weights[i]>0?vs[i]/weights[i]:double.NaN;
       Tick(87,"march");
       using(faithful=new BinaryWriter(new FileStream(p.output+".mesh",FileMode.CreateNew,FileAccess.Write,FileShare.None,262144))){
       for(int f=0;f<faces;f++){
         int a=owner[f],b=other[f];
         bool oa=InBox(cells3[a].p),ob=b>=0&&InBox(cells3[b].p);
         if(!oa&&!ob)continue;
         double low=cellValue[a],high=low,sum=0;
         if(b>=0){low=Math.Min(low,cellValue[b]);high=Math.Max(high,cellValue[b]);}
         for(int j=first[f];j<first[f+1];j++){double t=vs[links[j]];sum+=t;low=Math.Min(low,t);high=Math.Max(high,t);}
         if(!Finite(sum)||low>=p.iso||high<p.iso)continue;
         corners[1]=mean(f);values[1]=sum/sides(f);
         for(int side=0;side<=1;side++){
            if(side==0?!oa:!ob)continue;
            int cell=side==0?a:b;
            corners[0]=cells3[cell].p;values[0]=cellValue[cell];
            int prior=links[first[f+1]-1];
            for(int j=first[f];j<first[f+1];j++){
              int t=links[j];corners[2]=coord(prior);corners[3]=coord(t);
              values[2]=vs[prior];values[3]=vs[t];
              March(cell,side==0?1:-1);prior=t;
            }
         }
       }
       }
       bool full=isocount<=MaxFull;
       WriteResult(new{kind="iso",field=p.field,level=p.iso,fullCount=isocount,shown=full?isocount:triangles3.Count,area=surfaceArea,inside,
            min,max,missingCells=inactive,omitted=skipTets,subset=!full,binary=full,
            method="Shared IDW vertices; face-centre fan; piecewise linear tetrahedra",triangles=full?null:triangles3});
    }
}
public sealed partial class Plan { public long rawColumn; }
