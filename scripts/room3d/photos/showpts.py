"""Draw refined line points (refined-<pid>.npy) on the photo. Usage: python3 -I showpts.py photo pts.npy out.png"""
import sys
import numpy as np
from PIL import Image, ImageDraw
im = Image.open(sys.argv[1]).convert('RGB'); d = ImageDraw.Draw(im)
for x, y in np.load(sys.argv[2]):
    d.ellipse([x - 4, y - 4, x + 4, y + 4], outline=(255, 0, 0), width=2)
im.thumbnail((1600, 1600)); im.save(sys.argv[3])
