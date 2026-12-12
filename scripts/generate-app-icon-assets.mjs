import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const imagesDirectory = path.join(projectRoot, "assets", "images");
const masterPath = path.join(imagesDirectory, "ole-icon-master.png");
const backgroundColor = { r: 2, g: 10, b: 55, a: 255 };

/** PNG画像を読み込む。 */
function readPng(filePath) {
  return PNG.sync.read(fs.readFileSync(filePath));
}

/** 指定サイズへバイリニア補間でリサイズする。 */
function resize(source, width, height) {
  const destination = new PNG({ width, height });
  const scaleX = source.width / width;
  const scaleY = source.height / height;

  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(source.height - 1, (y + 0.5) * scaleY - 0.5);
    const y0 = Math.max(0, Math.floor(sourceY));
    const y1 = Math.min(source.height - 1, y0 + 1);
    const yWeight = sourceY - y0;

    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(source.width - 1, (x + 0.5) * scaleX - 0.5);
      const x0 = Math.max(0, Math.floor(sourceX));
      const x1 = Math.min(source.width - 1, x0 + 1);
      const xWeight = sourceX - x0;
      const targetOffset = (y * width + x) * 4;

      for (let channel = 0; channel < 4; channel += 1) {
        const topLeft = source.data[(y0 * source.width + x0) * 4 + channel];
        const topRight = source.data[(y0 * source.width + x1) * 4 + channel];
        const bottomLeft = source.data[(y1 * source.width + x0) * 4 + channel];
        const bottomRight = source.data[(y1 * source.width + x1) * 4 + channel];
        const top = topLeft + (topRight - topLeft) * xWeight;
        const bottom = bottomLeft + (bottomRight - bottomLeft) * xWeight;
        destination.data[targetOffset + channel] = Math.round(top + (bottom - top) * yWeight);
      }
    }
  }

  return destination;
}

/** 暗い背景を除去し、Adaptive Icon用の前景を作る。 */
function extractForeground(source, monochrome = false) {
  const foreground = new PNG({ width: source.width, height: source.height });

  for (let offset = 0; offset < source.data.length; offset += 4) {
    const r = source.data[offset];
    const g = source.data[offset + 1];
    const b = source.data[offset + 2];
    const brightness = Math.max(r, g, b);
    const alpha = Math.max(0, Math.min(255, Math.round(((brightness - 82) / 78) * 255)));

    foreground.data[offset] = monochrome ? 255 : r;
    foreground.data[offset + 1] = monochrome ? 255 : g;
    foreground.data[offset + 2] = monochrome ? 255 : b;
    foreground.data[offset + 3] = alpha;
  }

  return foreground;
}

/** 単色のPNGを作る。 */
function createSolidImage(width, height, color) {
  const image = new PNG({ width, height });
  for (let offset = 0; offset < image.data.length; offset += 4) {
    image.data[offset] = color.r;
    image.data[offset + 1] = color.g;
    image.data[offset + 2] = color.b;
    image.data[offset + 3] = color.a;
  }
  return image;
}

/** 透明キャンバスの中央へ画像を配置する。 */
function centerOnTransparentCanvas(source, width, height) {
  const canvas = new PNG({ width, height });
  const left = Math.floor((width - source.width) / 2);
  const top = Math.floor((height - source.height) / 2);
  PNG.bitblt(source, canvas, 0, 0, source.width, source.height, left, top);
  return canvas;
}

/** PNGをassets/imagesへ書き出す。 */
function writeAsset(fileName, image) {
  fs.writeFileSync(path.join(imagesDirectory, fileName), PNG.sync.write(image));
}

const master = readPng(masterPath);
writeAsset("icon.png", resize(master, 1024, 1024));
writeAsset("favicon.png", resize(master, 48, 48));

const adaptiveSource = resize(master, 472, 472);
writeAsset("android-icon-foreground.png", centerOnTransparentCanvas(extractForeground(adaptiveSource), 512, 512));
writeAsset("android-icon-background.png", createSolidImage(512, 512, backgroundColor));
writeAsset(
  "android-icon-monochrome.png",
  centerOnTransparentCanvas(extractForeground(resize(master, 398, 398), true), 432, 432),
);
writeAsset("splash-icon.png", extractForeground(resize(master, 512, 512)));

console.log("Ole app icon assets generated.");
