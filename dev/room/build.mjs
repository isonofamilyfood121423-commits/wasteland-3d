// ふたりのタスクの「部屋」を作り直す。使い方：dev フォルダで npm install のあと npm run build
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const at = p => fileURLToPath(new URL(p, import.meta.url));
await build({ entryPoints: [at("room.js")], bundle: true, minify: true, format: "iife", globalName: "FutariRoom", target: "es2020", outfile: at("../../tasks/room.js"), legalComments: "inline" });
