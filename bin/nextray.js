#!/usr/bin/env node
"use strict";

const path = require("node:path");

const script = path.join(__dirname, "..", "skills", "nextray", "scripts", "nextray.js");

let cli;
try {
  cli = require(script);
} catch (error) {
  console.error(
    "nextray: scanner not found at " + script + ". Reinstall the package."
  );
  if (process.env.NEXTRAY_DEBUG) console.error(error);
  process.exit(1);
}

Promise.resolve(cli.main(process.argv.slice(2))).then((code) => {
  process.exitCode = code || 0;
});
