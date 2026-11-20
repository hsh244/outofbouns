import numpy as np, sys
from PIL import Image
from scipy import ndimage as ndi
A='/mnt/user-data/attachments/215430aa-c19f-5eb1-87c2-cca2d0a3f546/'
files=[('41ab80a0',['UTA','OKC','POR','DEN','MIN']),('6697907f',['LAO','LAG','SAC','PHX','GSS']),('78a3b9e1',['SAL','NOH','DAL','MEM','HOU']),('3083ab9a',['BKN','BOS','PHI','TOR','NYB']),('64938d2f',['CHA','ORL','ATL','WAS','MIA']),('51a618bb',['DET','MIL','IND','CHI','CLE']),
  # G리그 산하팀 (1.44): 위 줄 3개, 아래 줄 2개, 왼쪽부터
  ('ed618cb2',['G_BOS','G_BKN','G_NYB','G_PHI','G_TOR']),('7bfe2fcf',['G_DET','G_MIL','G_IND','G_CHI','G_CLE']),('d3bd638c',['G_ATL','G_CHA','G_MIA','G_ORL','G_WAS']),
  ('97cc413f',['G_DEN','G_MIN','G_OKC','G_POR','G_UTA']),('193e0dc8',['G_GSS','G_LAG','G_SAC','G_LAO','G_PHX']),('74bfbf7c',['G_DAL','G_NOH','G_SAL','G_MEM','G_HOU'])]
import sys
if len(sys.argv)>1: files=[x for x in files if x[0] in sys.argv[1:]]
STICKER={'HOU','NOH'}
for f,ids in files:
    src=Image.open(A+f+'-image.png').convert('RGB')
    if src.width>1600: src=src.resize((src.width//2,src.height//2),Image.LANCZOS) # 큰 이미지는 반으로 줄여 같은 기준으로
    im=np.array(src).astype(int)
    mx=im.max(2); mn=im.min(2)
    bgish=(mn>=196)&((mx-mn)<=14)
    lab,n=ndi.label(bgish)
    border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    bg=np.isin(lab,list(border))
    fg=~bg
    fg=ndi.binary_opening(fg,iterations=2)
    # drop tiny specks
    l0,n0=ndi.label(fg); sz=ndi.sum(fg,l0,range(1,n0+1)); fg=np.isin(l0,[i+1 for i,v in enumerate(sz) if v>60])
    fg=ndi.binary_fill_holes(fg)
    l1,n1=ndi.label(fg); sz1=ndi.sum(fg,l1,range(1,n1+1))
    bigids=[i+1 for i,v in enumerate(sz1) if v>20000]
    seed=np.zeros_like(l1)
    for k,i in enumerate(bigids): seed[l1==i]=k+1
    d,(iy,ix)=ndi.distance_transform_edt(seed==0,return_indices=True)
    near=seed[iy,ix]
    lab2=np.zeros_like(l1)
    for i in range(1,n1+1):
        m=l1==i
        if seed[m].max()>0: lab2[m]=seed[m].max(); continue
        if d[m].min()<=45: lab2[m]=np.bincount(near[m]).argmax()
    big=list(range(1,len(bigids)+1))
    boxes=ndi.find_objects(lab2)
    comps=[(boxes[i-1],i) for i in big]
    # sort: rows by y center then x
    comps.sort(key=lambda c:((c[0][0].start+c[0][0].stop)/2>im.shape[0]/2, (c[0][1].start+c[0][1].stop)/2))
    print(f,len(comps),[ (c[0][0].start,c[0][0].stop,c[0][1].start,c[0][1].stop) for c in comps])
    rgb0=np.array(src)
    for (sl,i),tid in zip(comps,ids):
        m=(lab2==i); rgb=rgb0
        if tid in STICKER:
            # 속이 비친 로고(체크무늬가 안에 있던 것)는 흰 스티커 바탕을 깐다
            sil=ndi.binary_fill_holes(ndi.binary_closing(np.pad(m,40),iterations=30))[40:-40,40:-40]
            sil=ndi.binary_dilation(sil|m,iterations=5)
            inside=sil&~(m&~bgish)
            rgb=rgb.copy(); rgb[inside]=[250,250,247]
            m=sil
        alpha=ndi.gaussian_filter(m.astype(float),0.8)
        alpha=np.clip((alpha-0.15)/0.7,0,1)
        y0,y1,x0,x1=sl[0].start,sl[0].stop,sl[1].start,sl[1].stop
        rgba=np.dstack([rgb,(alpha*255).astype(np.uint8)])[y0:y1,x0:x1]
        out=Image.fromarray(rgba,'RGBA')
        w,h=out.size; s=max(w,h)
        sq=Image.new('RGBA',(s,s),(0,0,0,0)); sq.paste(out,((s-w)//2,(s-h)//2))
        sq.resize((144,144),Image.LANCZOS).save('out/'+tid+'.webp','WEBP',quality=86,method=6)
        sq.resize((300,300),Image.LANCZOS).save('out/'+tid+'_big.png')
