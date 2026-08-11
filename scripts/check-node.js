/* eslint-disable no-var -- must run on very old Node for a clear error */
var fs = require("fs");
var path = require("path");
var major = parseInt(process.version.replace(/^v/, "").split(".")[0], 10);
if (major < 18) {
  var bundled = path.join(__dirname, "..", ".tools", "node", "bin", "node");
  var hasBundled = fs.existsSync(bundled);
  console.error("");
  console.error("  This app needs Node.js 18 or newer (LTS 20 or 22 is ideal).");
  console.error("  Your current version: " + process.version);
  console.error("");
  if (hasBundled) {
    console.error("  This project includes Node 20 under .tools/node, but your shell is");
    console.error("  still picking up the old system Node. From the job-match-app folder run:");
    console.error("");
    console.error("    bash scripts/with-bundled-node.sh npm install");
    console.error("    npm run dev");
    console.error("");
  } else {
    console.error("  Easiest on this machine (no Homebrew write access required):");
    console.error("    bash scripts/setup-bundled-node.sh");
    console.error("    bash scripts/with-bundled-node.sh npm install");
    console.error("    npm run dev");
    console.error("");
    console.error("  Or install Node 18+ globally (nodejs.org, brew, or nvm), then:");
    console.error("    npm install && npm run dev");
    console.error("");
  }
  process.exit(1);
}
