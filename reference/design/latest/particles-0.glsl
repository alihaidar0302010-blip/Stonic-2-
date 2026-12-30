
vec3 rotY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
void main(){
 float r0=aRnd.x, r1=aRnd.y, sz=aRnd.z, hs=aRnd.w;
 vec3 cc=vec3(0.0,1.05,0.0);
 vec3 core=rotY(aCore.xyz-cc,uTime*0.16*uMotion)*(1.0+0.02*sin(uTime*1.3))+cc;
 vec3 male=aMale.xyz; vec3 fem=aFemale.xyz;
 float sw=pow(hs,1.4)*uMotion;
 fem.x+=sin(uTime*1.1-hs*5.5+r1*0.6)*0.045*sw;
 fem.z+=cos(uTime*0.8-hs*4.0+1.3)*0.03*sw;
 fem.y+=sin(uTime*0.9-hs*5.0)*0.012*sw;
 float mote=step(0.86,hs)*step(r0,0.2);
 float mt=fract(uTime*0.07+r1*7.0);
 fem+=mote*vec3(sin(r1*40.0)*0.28*mt,mt*0.85,cos(r1*31.0)*0.15*mt)*uMotion;
 vec3 from=core*uFromW.x+male*uFromW.y+fem*uFromW.z;
 vec3 to=core*uToW.x+male*uToW.y+fem*uToW.z;
 vec3 wv=vec3(aCore.w,aMale.w,aFemale.w);
 float wF=dot(wv,uFromW), wT=dot(wv,uToW);
 float dF=step(1.5,wF), dT=step(1.5,wT); wF-=dF*2.0; wT-=dT*2.0;
 float yF=clamp((from.y+0.25)/2.35,0.0,1.0), yT=clamp((to.y+0.25)/2.35,0.0,1.0);
 float delay=uType<0.5? yT*0.6 : (uType<1.5? (1.0-yT)*0.6 : yF*0.6);
 delay+=r0*0.25;
 float lt=clamp(uProg*1.85-delay,0.0,1.0);
 float e=lt<0.5? 4.0*lt*lt*lt : 1.0-pow(-2.0*lt+2.0,3.0)*0.5;
 float arc=sin(3.14159265*lt);
 vec3 p=mix(from,to,e);
 vec3 ctr=vec3(0.0,1.0,0.0);
 float swirl=(uType>0.5&&uType<1.5)? 1.1 : 2.8;
 float dir=uType>1.5? -1.0 : 1.0;
 vec3 q=rotY(p-ctr,arc*swirl*(0.45+r1)*dir);
 float rl=length(q.xz)+1e-4;
 q.xz+=q.xz/rl*arc*(0.1+0.3*r0);
 q.y+=arc*(uType<0.5? 0.18 : (uType>1.5? 0.12 : 0.0))*(r1-0.3);
 p=q+ctr;
 float dust=mix(dF,dT,e);
 vec3 np=p*1.1+vec3(0.0,uTime*0.12,0.0);
 vec3 n3=vec3(snoise(np),snoise(np+vec3(17.1,3.2,5.4)),snoise(np+vec3(-4.3,9.7,11.9)));
 p+=n3*(0.006*uMotion+arc*0.2+dust*0.07*uMotion+uVoice*0.012);
 // "Bahar" = dhar ki seedhi lakeer se door, aur sar ke upar sar ke markaz se
 // door. Samne wale zarre camera ki taraf uthte hain (chehra saaf rehta hai),
 // kinare wale bahar ki taraf. Zyada-tar zarre bas zara sa uthte hain taake
 // shakal ki lakeerein qaim rahein; thore se door tak jate hain, apni dheemi
 // lehar (1-2.4 Hz) par. lk poora adad hai: uBeat ke lipatne par lehar jurti hai.
 vec3 od=p-vec3(0.0,min(p.y,1.61),-0.04);
 float reach=fract(r0*7.31+r1*3.17);
 float lk=floor(8.0+r1*12.0);
 p+=od/(length(od)+1e-4)*uLift*(0.12+0.88*reach*reach*reach*(0.6+0.4*sin(uBeat*lk+r0*251.3)));
 // Ret: har zarre ka apna chakkar (4-7 s). st = 0 par apni jagah, phir bahar
 // aur zara upar ki taraf behta hai, hawa (n3) usay lehra deti hai.
 float grain=mix(dot(aEdge,uFromW.yz),dot(aEdge,uToW.yz),e);
 float st=fract(uTime*(0.14+0.11*r1)*uMotion+r0*17.0);
 float fly=pow(st,1.5)*grain*uSand*(0.55+0.45*reach);
 p+=vec3(sign(p.x),0.3,(r1-0.5)*0.8)*fly+n3*fly*0.3;
 float sandy=clamp(grain*3.0,0.0,1.0);
 float rise=fract(uTime*0.022*uMotion+r0*3.7);
 p.y+=dust*(rise-0.5)*1.3;
 float body=1.0-mix(uFromW.x,uToW.x,e);
 p.y+=sin(uTime*1.1)*0.008*body*smoothstep(1.3,0.4,p.y);
 vec3 mv=rotY(p,uRot)-vec3(0.0,uCam.x,uCam.y);
 float depth=-mv.z;
 gl_Position=vec4(mv.x*uProj.x,mv.y*uProj.y,0.0,depth);
 float blur=clamp(abs(depth-uFocus)*0.8,0.0,1.6);
 gl_PointSize=uPoint*sz*(7.5/depth)*(1.0+arc*0.3)*(1.0+blur*1.5)*(1.0-0.4*st*sandy)*uHalo;
 float bright=mix(wF,wT,e);
 vec3 col=mix(uDeep,uMid,r1*0.8);
 col=mix(col,uIce,smoothstep(0.22,0.95,bright)*0.92);
 col=mix(col,uIce,arc*0.28);
 float lum=dot(col,vec3(0.299,0.587,0.114));
 col=mix(vec3(lum)*vec3(0.78,0.86,0.92),col,uWake);
 float scanY=2.25-uScan*2.7;
 float band=exp(-pow((p.y-scanY)/0.05,2.0))*step(uScan,1.0);
 col+=uScanCol*band*1.4;
 float tw=0.6+0.4*sin(uTime*(0.8+r0*2.6)*uMotion+r1*50.0);
 float a=(0.14+1.25*bright)*tw;
 // Kinare ke zarre aksar madham hote hain; ret itni roshan ho ke urti nazar aaye.
 a=max(a,0.45*tw*sandy);
 a*=mix(1.0,0.55*sin(3.14159265*rise),dust);
 float femW=mix(uFromW.z,uToW.z,e);
 a*=mix(1.0,mix(1.0,(1.0-mt)*1.3,mote),femW);
 a*=1.0+arc*0.1+band*1.2;
 a*=mix(1.0,smoothstep(uFade.x,uFade.y,p.y),body);
 a*=mix(0.72,1.0,uWake);
 // Ret urte hue ghulti hai; canvas ke baayen/daayen kinare tak pohanchne se pehle sab ghul jata hai.
 a*=mix(1.0,smoothstep(0.0,0.08,st)*(1.0-smoothstep(0.35,1.0,st)),sandy);
 a*=smoothstep(1.0,0.86,abs(mv.x*uProj.x/depth));
 a/=(1.0+blur*2.2);
 a*=mix(1.0,smoothstep(0.12,0.7,bright)*(1.0-dust),step(1.5,uHalo));
 vCol=col; vA=a;
}