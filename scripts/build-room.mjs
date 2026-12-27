// ふたりのタスクの「部屋」用。使い方：node scripts/build-room.mjs
import { build } from "esbuild";
await build({ entryPoints: ["tasks/src/room.js"], bundle: true, minify: true, format: "iife", globalName: "FutariRoom", target: "es2020", outfile: "tasks/room.js", legalComments: "inline" });
