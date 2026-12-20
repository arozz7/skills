import sys, glob, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
names = ['01-architecture', '03-module', '04-trace', '05-state-machine', '06-changes', '07-erd', '08-story-builder']
frames = []
for n in names:
    im = Image.open(os.path.join(src, n + '.png')).convert('RGB')
    w = 960; im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)
    frames.append(im.quantize(colors=96, method=Image.MEDIANCUT, dither=Image.NONE))
frames[0].save(dst, save_all=True, append_images=frames[1:], duration=[2200]*len(frames), loop=0, optimize=True, disposal=2)
print(os.path.getsize(dst) // 1024, 'KB,', len(frames), 'frames')
