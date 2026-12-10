"""2.13: 사용자가 드라이브에 올린 NBA·G리그 로고 → src/logos.js (144px WebP, 투명 배경)
사용법: python3 art/logos_nba.py <원본 폴더(팀ID.png …)>
- 바깥 테두리와 이어진 흰 배경만 투명하게 한다 (로고 안의 흰 글자·무늬는 그대로)
- 여백을 자르고 144×144 정사각형 가운데에 비율 그대로 넣는다"""
import sys, os, io, base64
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'logos.js')
ORDER = ['DEN','MIN','OKC','POR','UTA','GSS','LAG','LAO','PHX','SAC','DAL','HOU','MEM','NOH','SAL',
         'BOS','BKN','NYB','PHI','TOR','CHI','CLE','DET','IND','MIL','ATL','CHA','MIA','ORL','WAS']
ORDER = ORDER + ['G_' + k for k in ORDER]

def load(k):
    f = [x for x in os.listdir(SRC) if x.split('.')[0] == k][0]
    im = Image.open(os.path.join(SRC, f))
    im.seek(0)  # gif는 첫 장면
    return np.array(im.convert('RGBA')).astype(np.int32)

def clear_white(a):
    rgb, al = a[..., :3], a[..., 3]
    if (al < 10).mean() > 0.01:
        return a  # 이미 투명 배경
    mn = rgb.min(2); mx = rgb.max(2)
    whiteish = (mn >= 228) & ((mx - mn) <= 18)
    lab, n = ndi.label(whiteish)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    bg = np.isin(lab, list(border))
    a = a.copy()
    a[bg, 3] = 0
    # 가장자리 부드럽게: 배경 바로 옆의 밝은 픽셀은 밝을수록 투명하게
    edge = ndi.binary_dilation(bg, iterations=2) & ~bg
    soft = np.clip((255 - mn) / 60.0, 0, 1)
    a[edge, 3] = (a[edge, 3] * soft[edge]).astype(np.int32)
    return a

def fit(a, size=144, pad=4):
    al = a[..., 3]
    ys, xs = np.where(al > 8)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    im = Image.fromarray(a.astype(np.uint8), 'RGBA')
    s = (size - pad * 2) / max(im.width, im.height)
    im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    can = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    can.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    return can

art = {}
for k in ORDER:
    im = fit(clear_white(load(k)))
    buf = io.BytesIO(); im.save(buf, 'WEBP', quality=88, method=6)
    art[k] = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
    im.save(os.path.join('/tmp', 'logo_' + k + '.png'))

js = ['/* =========================================================',
      '   팀 로고 그림 (2.13: 사용자가 드라이브 OUTOFBOUNDS/LOGO에 올린 NBA·G리그 로고)',
      '   art/logos_nba.py로 흰 배경을 지우고 144px WebP로 줄임. NBA는 팀ID, G리그 산하팀은 \'G_팀ID\'.',
      '   여기 없는 팀이 생기면 app.js의 그림 로고(LOGO)를 쓴다.',
      '   ========================================================= */',
      '(function (root) {', "  'use strict';", '  const TeamArt = {']
js += [' "%s": "%s",' % (k, v) for k, v in art.items()]
js[-1] = js[-1].rstrip(',')
js += ['};', "  if (typeof module !== 'undefined' && module.exports) module.exports = TeamArt;",
       '  else root.TeamArt = TeamArt;', "})(typeof globalThis !== 'undefined' ? globalThis : this);", '']
open(OUT, 'w').write('\n'.join(js))
print('wrote', OUT, sum(len(v) for v in art.values()) // 1024, 'KB')
