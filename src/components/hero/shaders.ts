// Shaders ported verbatim from reference/hero.html (do not "tidy": the look depends on them).
// Shared by the opaque layer (brain pixels) and the additive glow layer (sparkles, circuits, dust).

export const VERTEX_SHADER = `
attribute vec3 aText;attribute vec3 aTarget;attribute vec4 aInfo;attribute float aSize;attribute float aTone;
attribute vec3 aCol;attribute vec3 aTCol;attribute vec3 aEnd;attribute vec3 aECol;
uniform float uTime,uAssemble,uShatter,uSplit,uScale,uPx,uVisW,uSweep,uCell,uMono,uOpaque,uEnd,uLogoPx,uEndPx,uLogoKO,uLogoKG,uEndKO,uEndKG,uLogoFade,uEndFade,uDark;uniform mat3 uRot;
varying vec3 vCol;varying float vSq;varying float vRot;varying float vFade;
vec3 liftc(vec3 c){float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
  if(mx-mn<0.25*mx||mx<0.25)return vec3(0.78);if(c.b>c.r&&c.b>c.g)return vec3(c.r*.9+.06,c.g*.9+.16,min(1.,c.b*1.15+.18));return c;}
float ease(float x){x=clamp(x,0.,1.);return x<.5?4.*x*x*x:1.-pow(-2.*x+2.,3.)/2.;}
vec3 rotY(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z);}
void main(){
  float kind=aInfo.x,r=aInfo.y,side=aInfo.z,tt=aInfo.w;
  float pa=ease(uAssemble*1.4-r*0.4);
  float ps=ease(uShatter*1.35-r*0.35);
  vec3 jit=vec3(sin(uTime*.9+r*40.),cos(uTime*.7+r*71.),sin(uTime*.6+r*23.));
  vec3 p0=mix(position+jit*.3,aText+jit*.0015,pa);
  vec3 tgt;vec3 col=vec3(0.);float sz=uCell*uScale*aSize;
  float dis=ease(uSplit*1.7-r*0.7);
  if(kind<.5||kind>2.5){
    vec3 l=aTarget;
    l*=1.+0.012*sin(uTime*1.2);
    tgt=uRot*(l*uScale);
    vec3 fly=normalize(vec3(aTarget.xy+vec2(sin(r*61.),cos(r*37.))*0.6,0.4+fract(r*9.1)))*(1.2+2.6*fract(r*17.3))+vec3(0.,dis*0.8,0.);
    tgt+=fly*dis;
    if(kind<.5){
      float band=exp(-pow(dot(aTarget.xy,vec2(.93,.37))-(fract(uTime*0.11)*5.2-2.6),2.)*5.);
      float flash=pow(max(0.,sin(uTime*0.7+aTone*91.)),120.);
      float breath=0.95+0.07*sin(uTime*1.2);
      col=aCol*0.92*breath+vec3(band*0.1+flash*0.4);
      col=mix(col,mix(vec3(0.12),vec3(0.9),uDark),dis*0.7);
      sz*=1.-dis;
    }else{
      float tw=0.5+0.5*sin(uTime*2.3+r*70.);
      col=vec3(0.02+0.04*tw+0.35*sin(3.14159*dis));
    }
  }else if(kind<1.5){
    tgt=aTarget;
    float vis=1.-smoothstep(0.,0.35,uSplit);
    float d=fract(uTime*0.18+aTone)-tt;
    col=vec3(0.08+(tt>.99?0.1:0.)+exp(-d*d*900.)*0.6)*vis;
  }else{
    tgt=aTarget+vec3(sin(uTime*.08+r*30.),cos(uTime*.11+r*50.),0.)*0.4;
    col=vec3(0.022+0.015*sin(uTime+r*60.))*(1.-0.7*uSplit);
  }
  vec3 ex=normalize(vec3(sin(r*91.7+1.),cos(r*53.3+2.),sin(r*27.1+3.)))*(0.6+2.2*fract(r*13.7));
  float burst=sin(3.14159*ps);
  vec3 p=mix(p0,tgt,ps)+ex*burst;
  float sw=atan(p.y,p.x)+burst*1.2*(fract(r*3.1)-.5);float rr=length(p.xy);p.xy=vec2(cos(sw),sin(sw))*rr;
  float tw=0.8+0.2*sin(uTime*2.+r*30.);
  float sweep=exp(-pow(aText.x-uSweep,2.)*6.);
  vec3 tc0=mix(aTCol,liftc(aTCol),uDark);
  vec3 tcol=uOpaque>.5?tc0+vec3(sweep*0.3*uDark):tc0*0.035*tw+vec3(sweep*0.02);
  vCol=mix(mix(vec3(0.5),tcol,pa)*(0.15+0.85*pa),col,ps);
  float tsz=uLogoPx*(uOpaque>.5?uLogoKO:uLogoKG);
  sz=mix(tsz,sz,ps)*(1.+burst*0.6);
  // scroll: once the brain has dissolved, everything regroups into the end artwork
  float reg=ease(uEnd*1.6-r*0.6);
  vec3 jit2=vec3(sin(uTime*.9+r*40.),cos(uTime*.7+r*71.),0.)*0.0015;
  vec3 swirl=vec3(-aEnd.y,aEnd.x,0.)*sin(3.14159*reg)*0.25;
  p=mix(p,aEnd+jit2,reg)+swirl;
  vec3 ec0=mix(aECol,liftc(aECol),uDark);
  vec3 ecol=uOpaque>.5?ec0*(0.92+0.08*tw):ec0*0.02*tw;
  vCol=mix(vCol,ecol,reg);
  sz=mix(sz,uEndPx*(uOpaque>.5?uEndKO:uEndKG),reg);
  vSq=ps*(1.-reg);vRot=0.;
  // particles hand over to the sharp image once they have settled
  vFade=(1.-uLogoFade*(1.-ps))*(1.-uEndFade*reg);
  vec4 mv=modelViewMatrix*vec4(p,1.);
  gl_PointSize=sz<=0.?0.:max(1.,sz*uPx/-mv.z);
  gl_Position=projectionMatrix*mv;
}`;

export const FRAGMENT_SHADER = `
uniform float uOpaque,uDark;varying vec3 vCol;varying float vSq;varying float vRot;varying float vFade;
void main(){
  vec2 q=gl_PointCoord-.5;float c=cos(vRot),s=sin(vRot);q=vec2(c*q.x-s*q.y,s*q.x+c*q.y);
  float sq=max(abs(q.x),abs(q.y));
  if(uOpaque>.5){
    float rd=1.-smoothstep(.4,.5,length(q));
    float sqm=1.-smoothstep(.46,.5,sq);
    float a=mix(rd,sqm,vSq)*vFade;if(a<.01)discard;
    gl_FragColor=vec4(vCol,a);
  }else{
    float m=(1.-smoothstep(.15,.5,length(q)))*vFade;if(m<.01)discard;
    if(uDark>.5){gl_FragColor=vec4(vCol*m,1.);}
    else{ // light mode: glow can't add light on white, so draw ink (or the pixel's own hue) with alpha
      float l=max(vCol.r,max(vCol.g,vCol.b)),n=min(vCol.r,min(vCol.g,vCol.b));
      vec3 c=(l-n)<0.2*l?vec3(0.05,0.06,0.08):vCol/max(l,1e-4)*0.8;
      gl_FragColor=vec4(c,clamp(l*3.,0.,0.85)*m);}
  }
}`;
