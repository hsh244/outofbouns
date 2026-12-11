"""2.22: 사용자가 준 'NBA PLAYER PROFILE AVATAR SET' 한 장(art/avatars/sheet.png, 6열 × 5줄)에서
팀별 원형 아바타 30개를 잘라 src/avatars.js(window.TeamAvatar = {팀ID: data URL})로 만든다.
쓰는 법: python3 art/avatars.py  (원 위치는 바깥 테두리를 찾아 자동으로 맞춤)"""
import base64, io, json, os
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'avatars', 'sheet.png')
OUT = os.path.join(HERE, '..', 'src', 'avatars.js')
# 시트 순서 그대로 (게임 팀 ID: NYK→NYB, GSW→GSS, LAC→LAG, LAL→LAO, NOP→NOH, SAS→SAL)
IDS = [['BOS', 'BKN', 'NYB', 'PHI', 'TOR', 'CHI'],
       ['CLE', 'DET', 'IND', 'MIL', 'ATL', 'CHA'],
       ['MIA', 'ORL', 'WAS', 'DEN', 'MIN', 'OKC'],
       ['POR', 'UTA', 'GSS', 'LAG', 'LAO', 'PHX'],
       ['SAC', 'DAL', 'HOU', 'MEM', 'NOH', 'SAL']]
GUESS_X = [248.5, 609, 970, 1330, 1690.5, 2051.5]  # 2304×1728 시트 기준 대략의 원 중심
GUESS_Y = [399, 682, 966, 1249, 1532]
INNER = 0.885   # 바깥 테두리 반지름 대비 안쪽 그림 원 (흰 테두리 안쪽)
SIZE = 192      # 출력 한 변(px)


def main():
    img = Image.open(SRC).convert('RGB')
    sx, sy = img.width / 2304, img.height / 1728
    g = np.asarray(img).astype(int).sum(2)
    res = {}
    for ri, cy0 in enumerate(GUESS_Y):
        for ci, cx0 in enumerate(GUESS_X):
            cx0, cy0s = cx0 * sx, cy0 * sy
            y = int(cy0s); L, R = int(cx0 - 125 * sx), int(cx0 + 125 * sx)
            left = next(x for x in range(L, R) if g[y, x] < 640)
            right = next(x for x in range(R, L, -1) if g[y, x] < 640)
            cx, rad = (left + right) / 2, (right - left) / 2
            col = g[:, int(round(cx))]
            top = next(yy for yy in range(int(cy0s - 125 * sy), int(cy0s + 125 * sy)) if col[yy] < 640)
            cy = top + rad
            r = rad * INNER
            big = SIZE * 4
            crop = img.crop((int(round(cx - r)), int(round(cy - r)), int(round(cx + r)), int(round(cy + r)))).resize((big, big), Image.LANCZOS)
            mask = Image.new('L', (big, big), 0)
            ImageDraw.Draw(mask).ellipse((0, 0, big - 1, big - 1), fill=255)
            crop.putalpha(mask)
            crop = crop.resize((SIZE, SIZE), Image.LANCZOS)
            buf = io.BytesIO()
            crop.save(buf, 'WEBP', quality=82, method=6)
            res[IDS[ri][ci]] = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('// 자동 생성: art/avatars.py — 팀 유니폼 실루엣 아바타 (선수 프로필 사진)\n')
        f.write('window.TeamAvatar = ' + json.dumps(res, indent=0) + ';\n')
    print('avatars', len(res), 'bytes', os.path.getsize(OUT))


if __name__ == '__main__':
    main()
