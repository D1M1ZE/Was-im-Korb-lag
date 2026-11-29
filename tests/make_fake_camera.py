# Erzeugt ein Testvideo mit dem EAN-13-Barcode 4000417025005 für die simulierte
# Kamera im Browser-Test (Chromium: --use-file-for-fake-video-capture).
# Aufruf: python3 tests/make_fake_camera.py   (braucht Pillow und ffmpeg)
import os, subprocess
from PIL import Image, ImageDraw

L = ["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"]
G = ["0100111","0110011","0011011","0100001","0011101","0111001","0000101","0010001","0001001","0010111"]
R = ["1110010","1100110","1101100","1000010","1011100","1001110","1010000","1000100","1001000","1110100"]
P = ["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"]
code = "4000417025005"
bits = "101"
for i, ch in enumerate(code[1:7]):
    bits += (L if P[int(code[0])][i] == "L" else G)[int(ch)]
bits += "01010"
for ch in code[7:]:
    bits += R[int(ch)]
bits += "101"

out = os.path.join(os.path.dirname(__file__), '.cache')
os.makedirs(out, exist_ok=True)
m, W, H = 4, 1280, 720
img = Image.new('RGB', (W, H), (255, 255, 255))
d = ImageDraw.Draw(img)
x0 = (W - len(bits) * m) // 2
for i, b in enumerate(bits):
    if b == "1":
        d.rectangle([x0 + i * m, 250, x0 + i * m + m - 1, 470], fill=(0, 0, 0))
png = os.path.join(out, 'ean.png')
img.save(png)
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-loop', '1', '-i', png, '-t', '3',
                '-pix_fmt', 'yuv420p', '-r', '10', os.path.join(out, 'ean.y4m')], check=True)
print('ok:', os.path.join(out, 'ean.y4m'))
