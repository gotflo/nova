import sharp from "sharp";
for (const size of [180, 192, 512]) {
  await sharp("public/brand.svg").resize(size, size).png().toFile(`public/nova-${size}.png`);
}
