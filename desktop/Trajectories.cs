// Real volume trajectories. Each straight sub-step is walked across the
// stored face neighbours. A boundary, ambiguity or missing owner stops it.
using System;
using System.Collections.Generic;
using System.IO;
public sealed partial class Stencil {
    double[] ux,uy,uz,pres,temp,den;
    double[] Column(long loc){
        Check(loc>0,"Missing raw scalar");var result=new double[p.nc];
        reader.Read(loc,result,p.nc,8);
        for(int c=0;c<p.nc;c++)Check(Finite(result[c])&&Math.Abs(result[c])<1e55,"Unavailable volume scalar");
        return result;
    }
    V velocity(int i){return new V(ux[i],uy[i],uz[i]);}
    void Velocity(){
        if(ux!=null)return;
        ux=Column(p.variables[2]);uy=Column(p.variables[3]);uz=Column(p.variables[4]);
    }
    bool Inside(int c,V x){
        if(cells3[c].volume<=0)return false;
        double sum=0;
        for(int i=heads[c];i<heads[c+1];i++){
            int f=incidence[i],s=owner[f]==c?1:-1;
            V a=mean(f)-x,b=coord(links[first[f+1]-1])-x;
            for(int j=first[f];j<first[f+1];j++){
                V d=coord(links[j])-x;
                double h=a.Mag(),u=b.Mag(),v=d.Mag();
                if(Math.Min(h,Math.Min(u,v))<1e-14)return false;
                double bot=h*u*v+h*b.Dot(d)+u*d.Dot(a)+v*a.Dot(b);
                sum+=s*2*Math.Atan2(a.Dot(b.Cross(d)),bot);
                b=d;
            }
        }
        return Math.Abs(Math.Abs(sum)-4*Math.PI)<1e-5;
    }
    int[] Locate(){
        var ids=new int[p.seeds.Length];var pts=new V[ids.Length];
        for(int i=0;i<pts.Length;i++){
            var z=p.seeds[i];Check(z.Length==3,"Seed shape");
            pts[i]=new V(z[0],z[1],z[2]);Check(pts[i].Valid(),"Bad seed");ids[i]=-1;
        }
        for(int c=0;c<p.nc;c++){
            double x0=double.MaxValue,y0=x0,z0=x0,x1=-x0,y1=-x0,z1=-x0;
            for(int j=heads[c];j<heads[c+1];j++){
                int face=incidence[j];
                for(int v=first[face];v<first[face+1];v++){
                   V t=coord(links[v]);
                   if(t.x<x0)x0=t.x;if(t.y<y0)y0=t.y;if(t.z<z0)z0=t.z;
                   if(t.x>x1)x1=t.x;if(t.y>y1)y1=t.y;if(t.z>z1)z1=t.z;
                }
            }
            for(int i=0;i<pts.Length;i++){
                V t=pts[i];
                if(t.x<x0||t.x>x1||t.y<y0||t.y>y1||t.z<z0||t.z>z1)continue;
                if(Inside(c,t))ids[i]=ids[i]==-1?c:-2;
            }
        }
        return ids;
    }
    struct FlowSample {public V v;public double p,t;}
    FlowSample Interpolate(int c,V x){
        var a=new FlowSample();double sum=0;
        for(int j=heads[c]-1;j<heads[c+1];j++){
           int cell=j<heads[c]?c:next(incidence[j],c);
           if(cell<0||cells3[cell].volume<=0)continue;
           V d=x-cells3[cell].p;
           double w=1.0/Math.Max(d.Dot(d),1e-30);
           sum+=w;a.v=a.v+velocity(cell)*w;
           if(pres!=null)a.p+=pres[cell]*w;
           if(temp!=null)a.t+=temp[cell]*w;
        }
        Check(sum>0,"No sample support");
        a.v=a.v*(1/sum);a.p/=sum;a.t/=sum;
        return a;
    }
    // Return the first exit from the actual polygon fan, not the nearest
    // centroid. Neighbours are the only legal transition; wall gaps cannot jump.
    bool Walk(ref int c,V a,V b,out V stop,out string why,out int boundary){
        V ray=b-a;double t0=-1e-11;int entry=-1;stop=a;why=null;boundary=0;
        for(int guard=0;guard<128;guard++){
            double best=double.PositiveInfinity;int crossed=-1;bool edge=false;
            for(int j=heads[c];j<heads[c+1];j++){
                int f=incidence[j];if(f==entry)continue;
                V center=mean(f),q=coord(links[first[f+1]-1])-center;
                int s=owner[f]==c?1:-1;
                for(int k=first[f];k<first[f+1];k++){
                    V t=coord(links[k])-center,n=q.Cross(t);double dir=n.Dot(ray);
                    if(s*dir>1e-14*n.Mag()*ray.Mag()){
                        double r=n.Dot(center-a)/dir;
                        if(r>t0+1e-12&&r<=1+1e-11&&r<=best+1e-10){
                            V x=(a-center)+ray*r;
                            double nn=n.Dot(n),u=x.Cross(t).Dot(n)/nn,v=q.Cross(x).Dot(n)/nn;
                            if(u>=-1e-8&&v>=-1e-8&&u+v<=1+1e-8){
                                if(r<best-1e-10){best=r;crossed=f;edge=false;}
                                else if(f!=crossed)edge=true;
                            }
                        }
                    }
                    q=t;
                }
            }
            if(crossed<0){
                if(!Inside(c,b)){why="outside_or_degenerate";return false;}
                stop=b;return true;
            }
            stop=a+ray*Clamp(best,0,1);
            if(edge){why="edge_ambiguity";return false;}
            int dest=next(crossed,c);
            if(dest<0){boundary=patch(crossed);why="boundary";return false;}
            if(cells3[dest].volume<=0){why="invalid_volume";return false;}
            c=dest;entry=crossed;t0=best;
            if(t0>=1-1e-12)return true;
        }
        why="crossing_limit";return false;
    }
    object SamplePoint(int c,V x,FlowSample u){
        double speed=u.v.Mag();
        double? ma=null,t=null,pressure=null;
        if(temp!=null&&u.t>0){
            t=u.t;
            if(p.thermo[0]>1&&p.thermo[1]>0)ma=speed/Math.Sqrt(p.thermo[0]*p.thermo[1]*u.t);
        }
        if(pres!=null)pressure=u.p;
        return new object[]{x.x,x.y,x.z,c,speed,pressure,t,ma};
    }
    object TraceOne(int index,int cell,int sign){
        var seed=p.seeds[index];var points=new List<object>();int boundary=0;
        string why=cell==-1?"outside_seed":cell==-2?"ambiguous_seed":"step_limit";
        V x=new V(seed[0],seed[1],seed[2]);double length=0;
        if(cell>=0)points.Add(SamplePoint(cell,x,Interpolate(cell,x)));
        for(int it=0;it<p.maxSteps&&cell>=0;it++){
            V v=Interpolate(cell,x).v;
            if(v.Mag()<1e-9){why="stagnation";break;}
            double h=Math.Min(p.length-length,p.step);
            if(h<=1e-12){why="length_limit";break;}
            V end=x;int dest=cell;string issue=null;bool accepted=false;
            for(int attempt=0;attempt<9;attempt++){
                int half=cell;V mid;
                if(!Walk(ref half,x,x+Unit(v)*(.5*h*sign),out mid,out issue,out boundary)){
                    end=mid;dest=half;
                }else{
                    V k=Interpolate(half,mid).v;
                    if(k.Mag()<1e-9){issue="stagnation";break;}
                    dest=cell;
                    if(Walk(ref dest,x,x+Unit(k)*(h*sign),out end,out issue,out boundary)){
                        accepted=true;break;
                    }
                }
                if(issue=="boundary"||h<1e-10)break;
                h*=.5;
            }
            if(!accepted){
                if(issue=="boundary"&&(end-x).Mag()>1e-12){
                    length+=(end-x).Mag();points.Add(SamplePoint(dest,end,Interpolate(dest,end)));
                }
                why=issue;break;
            }
            cell=dest;
            double ds=(end-x).Mag();
            if(ds<1e-13){why="step_underflow";break;}
            length+=ds;x=end;points.Add(SamplePoint(cell,x,Interpolate(cell,x)));
            if(length>=p.length-1e-11){why="length_limit";break;}
        }
        return new{index,seed,sign,count=points.Count,points,reason=why,boundary,length};
    }
    void Traces(){
        Check(p.seeds!=null&&p.seeds.Length>=1&&p.seeds.Length<=192&&p.step>0&&p.length>0&&p.maxSteps>=1&&p.maxSteps<=10000&&
              p.maxSteps*(long)p.seeds.Length*(p.sign==0?2:1)<=90000&&Math.Abs(p.sign)<=1,"Seed budget");
        Velocity();
        if(p.variables[0]>0)pres=Column(p.variables[0]);
        if(p.temperature>0)temp=Column(p.temperature);
        Tick(68,"locate");
        var ids=Locate();var paths=new List<object>();
        for(int i=0;i<ids.Length;i++){
            if(p.sign>=0)paths.Add(TraceOne(i,ids[i],1));
            if(p.sign<=0)paths.Add(TraceOne(i,ids[i],-1));
            if(i%8==0)Tick(72+(int)(23.0*i/ids.Length),"rk2");
        }
        WriteResult(new{kind="traces",paths,columns=new[]{"x","y","z","cell","speed","pressure","temperature","mach"},
          step=p.step,maxLength=p.length,maxSteps=p.maxSteps,method="RK2 / normalized V / adaptive face check / IDW cell + face neighbours / polygon visits"});
    }
}
