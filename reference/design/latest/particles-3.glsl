
precision mediump float;
uniform float uGain;
varying vec3 vCol; varying float vA;
void main(){
 vec2 c=gl_PointCoord-0.5; float r=length(c)*2.0;
 if(r>1.0) discard;
 float a=pow(1.0-r,1.8);
 gl_FragColor=vec4(vCol,vA*a*uGain);
}