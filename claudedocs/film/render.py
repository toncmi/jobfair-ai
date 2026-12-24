import subprocess as sp,json,os
clips=json.load(open('cuts.json',encoding='utf8'))
def ff(*args):
 sp.run(['ffmpeg','-nostdin','-y','-v','error','-filter_complex_threads','3',*map(str,args)],check=True)
start=0
for i,c in enumerate(clips):
 d,s=c[:2]
 inp=['-i','bg%d.png'%i]
 if len(c)>2:
  a,l=c[2:4]
  inp+=['-ss',a,'-t',l,'-i',s+'.webm']
  chain=f"[0]loop=loop=-1:size=1:start=0,setpts=N/25/TB,format=yuv420p[bg];[1]setpts=(PTS-STARTPTS)*{d/l},fps=25,tpad=stop_mode=clone:stop_duration=1[ui];[bg][ui]overlay=160:74:shortest=1"
 else:
  z=f"1+0.032*on/{d*25}" if s!='close' else f"1.032-0.032*on/{d*25}"
  chain=f"[0]scale=3840:2160,zoompan=z='{z}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d={d*25}:s=1920x1080:fps=25,format=yuv420p"
 if i in [1,2,6,7,12,17]:
  chain+=f"[base];color=c=0x41edff:s=75x1080:r=25:d=0.28,format=yuva420p,colorchannelmixer=aa=0.75[beam];[base][beam]overlay=x='-80+8300*t':y=0:eof_action=pass"
 if i:chain+=",fade=in:nb_frames=4:color=0x06112a"
 if i==17:chain+=",fade=out:start_frame=90:nb_frames=10:color=0x06112a"
 chain+=f"[edit];color=c=0x4fefff:s=1920x6:r=25:d={d}[bar];[edit][bar]overlay=x='-1920+32*({start}+t)':y=1074:shortest=1,setsar=1,format=yuv420p"
 if not os.path.exists(f'cut{i}.mp4'):
  ff(*inp,'-filter_complex',chain,'-frames:v',d*25,'-an','-c:v','libx264','-preset','veryfast','-crf','16','-threads','5','-g','50',f'cut{i}.mp4')
 print(i,s,flush=True)
 start+=d
open('playlist.txt','w').writelines("file 'cut%d.mp4'\n"%i for i in range(len(clips)))
os.makedirs('export',exist_ok=True)
ff('-f','concat','-safe',0,'-i','playlist.txt','-c','copy','-movflags','+faststart','export/JobFair-2570-Silent.mp4')
ff('-i','export/JobFair-2570-Silent.mp4','-i','score.wav','-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','224k','-movflags','+faststart','export/JobFair-2570.mp4')

