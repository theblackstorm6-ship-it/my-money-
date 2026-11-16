import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const dir = process.env.MY_MONEY_BUILD_DIR || "dist";
const assets = (await readdir(`${dir}/assets`))
  .filter((x) => /\.(js|css)$/.test(x))
  .sort()
  .map((x) => "/assets/" + x);
const id = createHash("sha256")
  .update(await readFile(`${dir}/index.html`))
  .update(await readFile("public/sw.js"))
  .digest("hex")
  .slice(0, 16);
let sw = await readFile("public/sw.js", "utf8");
sw = sw
  .replace("__BUILD_ID__", id)
  .replace(
    "/* BUILD_ASSETS */",
    assets.map((x) => JSON.stringify(x)).join(",") + ",",
  );
await writeFile(`${dir}/sw.js`, sw);
