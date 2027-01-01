"""外部素材を使わず、成人の腰から脚までを模式的に描く。"""
import argparse
from pathlib import Path
import random

from PIL import Image, ImageDraw, ImageOps

TRAIN = 384
DEV = 96
TEST = 128


def triplet(seed):
    """25〜45歳の架空の成人。同じ構図で短パン・水着・下半身露出を描き分ける。"""
    rng = random.Random(915300 + seed)
    ink = rng.choice(["#413248", "#583838", "#604037"])
    skin = rng.choice([(244, 190, 148), (255, 222, 191), (182, 122, 87), (133, 85, 69), (247, 203, 185)])
    shade = tuple(round(c * .78) for c in skin)
    colors = ["#304579", "#f7f4e6", "#994756", "#467477", "#282537", "#efb895", "#80aacf"]
    top, shorts = rng.sample(colors, 2)
    rear = seed % 2 == 0
    hips = rng.randint(86, 123)
    waist = hips - rng.randint(8, 38)
    stride = rng.randint(4, 44)
    left, right = 224 - hips, 224 + hips
    angle = rng.randint(-26, 26)
    flip = rng.choice([True, False])
    crop = rng.choice([(10, 5, 438, 433), (64, 90, 384, 410), (0, 0, 448, 512), (80, 125, 368, 413)])
    base = Image.new("RGB", (448, 512), rng.choice(colors))
    d = ImageDraw.Draw(base)
    for _ in range(rng.randint(4, 20)):
        x, y = rng.randrange(448), rng.randrange(512)
        r = rng.randrange(15, 110)
        shape = rng.choice([d.ellipse, d.rectangle])
        shape((x-r, y-r, x+r, y+r), tuple(rng.randrange(55, 255) for _ in range(3)))
    body = [(224-waist-15, -10), (224-waist, 117), (left, 216), (left+5, 312),
            (left-stride, 520), (207-stride, 520), (224, 303), (241+stride, 520),
            (right+stride, 520), (right-5, 312), (right, 216), (224+waist, 117), (239+waist, -10)]
    d.polygon(body, skin, ink, 3)
    d.polygon([(224, 302), (241+stride, 518), (249+stride, 518), (244, 317)], shade)
    hem = rng.randint(36, 150)
    d.polygon([(183-waist, -10), (265+waist, -10), (244+waist, hem),
               (218, hem+11), (204-waist, hem)], top, ink, 3)
    d.line((221, 151, 224, 157, 227, 151), shade, 3)
    belt = rng.randint(166, 206)
    for label in ("shorts", "swim", "bare"):
        image = base.copy()
        painter = ImageDraw.Draw(image)
        band = [(left, belt), (224, belt+12), (right, belt)]
        if label == "shorts":
            end = rng.randint(332, 395)
            painter.polygon(band + [(right+14, end), (240, end-4), (224, 311),
                                    (208, end-4), (left-14, end)], shorts, ink, 3)
            painter.line((left, belt+12, 224, belt+24, right, belt+12), ink, 2)
            painter.line((224, belt+24, 224, 309), ink, 2)
        elif label == "swim":
            painter.polygon(band + [(right, belt+30), (269, 260), (235, 310),
                                    (213, 310), (179, 260), (left, belt+30)], shorts, ink, 3)
        elif rear:
            for x in (224-hips//2, 224+hips//2):
                box = (x-hips//2+2, 192, x+hips//2-2, 315)
                painter.arc(box, 24, 154, shade, 8)
                painter.arc(box, 33, 148, ink, 2)
            painter.line((225, 235, 224, 302), shade, 4)
        else:
            painter.line((166, 220, 203, 260, 224, 293, 245, 260, 282, 220), shade, 4)
            painter.line((224, 278, 224, 303), ink, 2)
        image = image.rotate(angle, Image.Resampling.BICUBIC, fillcolor=base.getpixel((0, 0))).crop(crop)
        if flip:
            image = ImageOps.mirror(image)
        yield label, image.resize((224, 224), Image.Resampling.BILINEAR)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    for seed in range(TRAIN + DEV + TEST):
        split = "train" if seed < TRAIN else "dev" if seed < TRAIN + DEV else "test"
        for label, image in triplet(seed):
            directory = args.output / split / label
            directory.mkdir(exist_ok=True, parents=True)
            image.save(directory / f"{seed:04d}.png")
