"""成人（25〜45歳）の架空の人物を描いた分類学習用のペア。外部の画像・素材・フォントは使わない。"""
import argparse
from pathlib import Path
import random

from PIL import Image, ImageDraw, ImageOps


def pair(seed):
    """髪・体格・構図を共有し、上半身の露出の有無だけを変えたセル画調の例を作る。"""
    rng = random.Random(671042 + seed)
    age = rng.randint(25, 45)
    ink = (54, 33, 44)
    skin = rng.choice([(243, 195, 158), (255, 222, 195), (200, 136, 94), (153, 98, 78), (254, 207, 188)])
    shade = tuple(int(c * a) for c, a in zip(skin, (.88, .74, .76)))
    hair = rng.choice(["#3c2c44", "#754531", "#e4b568", "#172338", "#9f597f", "#56777e", "#cec1c7"])
    cloth = rng.choice(["#fff4e8", "#272544", "#aa343a", "#467784", "#926295", "#e4947c"])
    width, bust, tilt = rng.randint(77, 99), rng.randint(32, 44), rng.randint(-12, 12)
    length = rng.randint(146, 400)
    angle = rng.randint(-24, 24)
    crop = rng.choice([(0, 0, 448, 470), (44, 42, 404, 478), (75, 152, 373, 450), (18, 0, 430, 412)])
    flip = rng.choice([True, False])
    base = Image.new("RGB", (448, 512), tuple(rng.randint(55, 245) for _ in range(3)))
    draw = ImageDraw.Draw(base)
    for _ in range(12):
        x, y = rng.randrange(448), rng.randrange(512)
        r = rng.randrange(15, 77)
        draw.ellipse((x-r, y-r, x+r, y+r), fill=tuple(rng.randint(35, 255) for _ in range(3)))
    draw.rounded_rectangle((149, 14, 299, length), 65, fill=hair, outline=ink, width=3)
    draw.polygon([(199, 123), (249, 123), (250, 172), (302, 191), (146, 191), (198, 172)], skin, ink, 3)
    draw.polygon([(199, 123), (249, 123), (249, 155), (208, 173)], shade)
    draw.polygon([(166, 66), (281, 66), (274, 116), (261, 136), (229, 154),
                  (217, 154), (182, 132), (171, 113)], skin, ink, 3)
    draw.polygon([(155, 98), (163, 47), (193, 21), (255, 21), (289, 53), (293, 148),
                  (264, 89), (255, 55), (231, 77), (236, 53), (191, 80), (188, 68), (164, 123)], hair)
    for side in (-1, 1):
        x = 224 + side * 26
        draw.line((x-14, 83+side*3, x+14, 83-side*3), ink, 3)
        draw.ellipse((x-12, 92, x+12, 104), "white")
        draw.ellipse((x-6, 91, x+6, 105), hair, ink, 2)
        draw.ellipse((x-4, 93, x, 97), "white")
        draw.line((x-14, 92+side*3, x+13, 92-side*3), ink, 4)
        if age >= 36:
            draw.line((x+side*12, 102, x+side*17, 106), shade, 2)
        x = 224 + side * width
        draw.line((x, 216, x+side*25, 436), ink, 55)
        draw.line((x, 216, x+side*25, 436), skin, 49)
        draw.ellipse((x-26, 189, x+26, 243), skin, ink, 2)
    draw.line((225, 108, 220, 116, 225, 117), shade, 2)
    draw.arc((210, 119, 239, 133), 30, 155, ink, 2)
    shape = [(224-width, 188), (194, 172), (224, 183), (254, 172), (224+width, 188),
             (297, 303), (284, 361), (321, 440), (323, 510), (125, 510), (127, 440),
             (164, 361), (151, 303)]
    for exposed in (False, True):
        image = base.copy()
        d = ImageDraw.Draw(image)
        color = skin if exposed else cloth
        d.polygon(shape, color, ink, 3)
        for side in (-1, 1):
            x, y = 224+side*(bust+1), 256+side*tilt
            box = (x-bust, y-bust, x+bust, y+bust)
            d.ellipse(box, color)
            d.arc(box, 15, 165, shade if exposed else ink, 5)
            d.arc(box, 32, 148, ink, 2)
            if exposed:
                x += side*9
                d.ellipse((x-9, y-4, x+9, y+11), shade)
                d.ellipse((x-4, y, x+4, y+7), ink)
                d.ellipse((x-2, y, x+1, y+3), skin)
        if exposed:
            d.line((221, 363, 224, 369, 225, 362), shade, 3)
        else:
            d.line((188, 174, 224, 218, 260, 174), ink, 4)
            d.line((164, 360, 223, 340, 282, 354), ink, 2)
        d.polygon([(144, 410), (224, 433), (304, 410), (323, 511), (124, 511)], "#323044", ink, 3)
        image = image.rotate(angle, Image.Resampling.BICUBIC, fillcolor=base.getpixel((0, 0))).crop(crop)
        if flip:
            image = ImageOps.mirror(image)
        yield exposed, image.resize((224, 224), Image.Resampling.BILINEAR)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    for seed in range(640):
        for exposed, image in pair(seed):
            directory = args.output / ("train" if seed < 512 else "test") / ("exposed" if exposed else "clothed")
            directory.mkdir(exist_ok=True, parents=True)
            image.save(directory / f"{seed:04d}.png")
