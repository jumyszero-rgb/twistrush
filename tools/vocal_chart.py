import sys, json, numpy as np, librosa
A, B, OUT = sys.argv[1], sys.argv[2], sys.argv[3]   # vocal, inst, out json
sr=22050; hop=256
v,_=librosa.load(A,sr=sr); ins,_=librosa.load(B,sr=sr)
dur=len(v)/sr
# beat grid from instrumental
tempo,beats=librosa.beat.beat_track(y=ins,sr=sr,hop_length=hop,units='time')
tempo=float(np.atleast_1d(tempo)[0])
per=60/tempo
# refine: fit line through beats (constant tempo)
bt=np.array(beats); k=np.arange(len(bt)); p=np.polyfit(k,bt,1); per=p[0]; ph=p[1]%per
ie=librosa.onset.onset_strength(y=ins,sr=sr,hop_length=hop); fps=sr/hop
best=(-1,per,ph)
for bpm in np.arange(60/per-2,60/per+2,0.02):
    P=60/bpm
    for phs in np.arange(0,P,0.005):
        idx=((np.arange(phs,len(v)/sr,P))*fps).astype(int); idx=idx[idx<len(ie)]
        sc=ie[idx].sum()
        if sc>best[0]: best=(sc,P,phs)
_,per,ph=best
print('bpm',60/per,'phase',ph)
# vocal onsets
oenv=librosa.onset.onset_strength(y=v,sr=sr,hop_length=hop)
ons=librosa.onset.onset_detect(onset_envelope=oenv,sr=sr,hop_length=hop,backtrack=True,units='frames',delta=0.04,wait=3)
times=librosa.frames_to_time(ons,sr=sr,hop_length=hop)
strength=oenv[np.minimum(ons+2,len(oenv)-1)]
# vocal activity (rms)
rms=librosa.feature.rms(y=v,hop_length=hop)[0]; rthr=np.percentile(rms,60)*0.35
f0,vf,_=librosa.pyin(v,fmin=110,fmax=1100,sr=sr,hop_length=hop)
midi=librosa.hz_to_midi(f0)
def pitch_at(t):
    i=int(t*sr/hop); seg=midi[i:i+8]; seg=seg[~np.isnan(seg)]
    return float(np.median(seg)) if len(seg) else None
voc=[]
for t,s,f in zip(times,strength,ons):
    if rms[min(f+3,len(rms)-1)]<rthr: continue
    voc.append([float(t),float(s),pitch_at(t)])
print('vocal onsets',len(voc))
ps=np.array([x[2] for x in voc if x[2] is not None]); q=np.percentile(ps,[25,50,75]) if len(ps) else [60,62,64]
# instrument onsets (drums) for gaps
ienv=librosa.onset.onset_strength(y=ins,sr=sr,hop_length=hop,aggregate=np.median)
def snap(t,div):
    st=per/div; n=round((t-ph)/st); return ph+n*st, n
def lane_of(pt,prev):
    if pt is None: return (prev+1)%4
    return int(np.searchsorted(q,pt))
res={}
for name,div,keep in [('easy',1,0.45),('normal',2,0.8),('hard',4,1.0)]:
    cand={}
    sth=np.percentile([x[1] for x in voc],100*(1-keep)) if keep<1 else -1
    for t,s,pt in voc:
        if s<sth: continue
        tt,n=snap(t,div)
        if abs(tt-t)>per/div*0.5: continue
        if n not in cand or cand[n][1]<s: cand[n]=(tt,s,pt)
    vn=sorted(cand.values())
    # gaps: no vocal note for > 2 beats -> drum fill
    fill=[]; vt=[x[0] for x in vn]
    fdiv={'easy':1,'normal':1,'hard':2}[name]
    st=per/fdiv; x=ph
    while x<dur-1:
        if x>1.0:
            near=min([abs(x-y) for y in vt]) if vt else 99
            i=int(x*sr/hop)
            if near>per*1.5 and ienv[max(0,i-2):i+3].max()>np.percentile(ienv,70): fill.append((x,0,None))
        x+=st
    allN=sorted(vn+fill)
    notes=[]; prev=1; same=0; prevp=None
    for tt,s,pt in allN:
        l=lane_of(pt,prev)
        if pt is not None and prevp is not None and abs(pt-prevp)>=1 and l==prev: l=min(3,l+1) if pt>prevp else max(0,l-1)
        if l==prev:
            same+=1
            if same>=3: l=(l+1)%4 if l<3 else 2; same=0
        else: same=0
        notes.append([round(tt,3),l]); prev=l; prevp=pt if pt is not None else prevp
    res[name]=notes
    print(name,len(notes),'vocal',len(vn),'fill',len(fill),round(len(notes)/dur,2),'/s')
json.dump({'bpm':round(60/per,1),'dur':round(dur,2),'notes':res},open(OUT,'w'),separators=(',',':'))
