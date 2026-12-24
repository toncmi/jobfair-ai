import numpy as np, wave
sr=44100
rng=np.random.default_rng(2570)
y=np.zeros((sr*63,2))
pi=np.pi
def add(at,dur,fn,pan=.5):
 i=int(at*sr); t=np.arange(int(dur*sr))/sr
 a=fn(t)*np.minimum(1,(dur-t)*40)
 y[i:i+len(a)]+=a[:,None]*np.sqrt([1-pan,pan])
def tone(s,n,d,k,p=.5,attack=.012,decay=2):
 f=440*2**((n-69)/12)
 def sound(t):
  w=2*pi*f*t
  return k*(np.sin(w)+.24*np.sin(w*2.002)+.11*np.sin(w*3.001))*np.exp(-decay*t)*(1-np.exp(-t/attack))
 add(s,d,sound,p)
chords=[(38,[57,61,64,66]),(33,[56,59,61,64]),(40,[56,59,64,66]),(35,[54,57,61,62])]
for b in range(30):
 start=b*2
 bass,ch=chords[b%4 if b<28 else 1]
 for j,n in enumerate(ch):
  tone(start+.018*j,n,2.6,.092,.15+.22*j,.13,.67)
 if b<29:
  for j in range(8):
   s=start+j*.25
   n=ch[([0,2,1,3,2,3,1,2] if b%2 else [3,2,1,0,2,1,3,1])[j]]+12
   if j in [0,3,6] or (b%4==3 and j==7) or (12<=b<21 and j%2==0):
    tone(s,n,.88,.104,.32+j*.05,.005,5)
    tone(s+.375,n,.59,.038,.85-j*.08,.01,5)
   if 2<=b<28:
    if j in [0,3,4,6]:tone(s,bass if j!=3 else bass+12,.45,.23,attack=.016,decay=4)
    if not j%2:
     add(s,.38,lambda t: .51*np.sin(2*pi*(51*t+2.35*(1-np.exp(-37*t))))*np.exp(-12*t))
    if j in [2,6]:add(s,.21,lambda t: (.12*rng.normal(size=len(t))+.11*np.sin(2*pi*183*t))*np.exp(-21*t))
    if j%2:add(s,.12,lambda t:.047*np.diff(rng.normal(size=len(t)+1))*np.exp(-47*t),.33+.32*(j%4==1))
for s in [4,8,18,24,38,42,56]:
 add(s-.73,1.25,lambda t: .04*np.diff(rng.normal(size=len(t)+1))*np.exp(-((t-.73)/.24)**2))
 tone(s,81,1.2,.11,.6,.003,3.2)
y=y[:60*sr];y[-sr:]*=np.linspace(1,0,sr)[:,None]
with wave.open("score.wav","wb") as f:
 f.setparams((2,2,sr,0,"NONE","NONE"));f.writeframes((np.tanh(y*1.48)*30500).astype("<i2").tobytes())
