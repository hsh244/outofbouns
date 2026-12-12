"""2.47: 사용자가 만든 메뉴 아이콘 한 장(art/icons/menu-sheet.png, 'SPORTS MANAGEMENT GAME • SOLID ICON SET',
흰 카드 5개: 단장실 · 이적시장 · 시즌 · 선수단 · 구단)에서 그림만 잘라 src/icons.js(window.MenuIcon = {그룹: data URL})로 만든다.
- 카드 안에서 '잉크'(남색·주황) 부분의 경계 상자를 찾아 정사각형으로 자르고,
- 바깥과 이어진 흰 바탕만 투명하게 한다(달력 안쪽처럼 그림 속 흰색은 남김).
쓰는 법: python3 art/icons.py"""
import base64, io, json, os
import numpy as np
from PIL import Image
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'icons', 'menu-sheet.png')
OUT = os.path.join(HERE, '..', 'src', 'icons.js')
ORDER = ['home', 'market', 'season', 'team', 'club']   # 시트 왼쪽부터 (게임 메뉴 그룹 이름)
SIZE = 96   # 출력 한 변(px) — 화면에는 26~28px로 (고해상도 화면 대비)
PAD = 0.06  # 그림 둘레 여백 비율


def main():
    img = Image.open(SRC).convert('RGB')
    a = np.asarray(img).astype(int)
    H, W, _ = a.shape
    s = a.sum(2)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    ink = (s < 420) | ((r > 170) & (b < 90) & (r - b > 110))   # 남색 또는 주황
    y0, y1 = int(H * 0.35), int(H * 0.65)                    # 카드 줄
    res = {}
    for i, key in enumerate(ORDER):
        x0, x1 = int(W * (0.04 + i * 0.19)), int(W * (0.04 + i * 0.19 + 0.17))
        ys, xs = np.nonzero(ink[y0:y1, x0:x1])
        bx0, bx1, by0, by1 = xs.min() + x0, xs.max() + x0, ys.min() + y0, ys.max() + y0
        side = max(bx1 - bx0, by1 - by0) * (1 + 2 * PAD)
        cx, cy = (bx0 + bx1) / 2, (by0 + by1) / 2
        box = tuple(int(round(v)) for v in (cx - side / 2, cy - side / 2, cx + side / 2, cy + side / 2))
        crop = np.asarray(img.crop(box)).astype(int)
        white = crop.sum(2) > 690
        lab, _ = ndimage.label(white)
        edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        bg = np.isin(lab, list(edge))
        bg = ndimage.binary_erosion(bg, iterations=1, border_value=1)   # 가장자리 한 줄은 남겨 테두리가 덜 깨지게
        alpha = np.where(bg, 0, 255).astype(np.uint8)
        rgba = np.dstack([crop.astype(np.uint8), alpha])
        out = Image.fromarray(rgba, 'RGBA').resize((SIZE, SIZE), Image.LANCZOS)
        buf = io.BytesIO()
        out.save(buf, 'WEBP', quality=88, method=6)
        res[key] = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
        out.save(os.path.join(HERE, 'icons', f'{key}.png'))   # 확인용 (저장소에는 안 올려도 됨)
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('// 자동 생성: art/icons.py — 메뉴 아이콘 (사용자 제작 그림)\n')
        f.write('window.MenuIcon = ' + json.dumps(res, indent=0) + ';\n')
    print('icons', len(res), 'bytes', os.path.getsize(OUT))


if __name__ == '__main__':
    main()
