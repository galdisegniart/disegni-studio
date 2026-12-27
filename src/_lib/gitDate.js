// Real dates for the sitemap and for video markup, taken from git history.
// The build date is not a substitute: it changes on every build, so search
// engines learn to ignore it. Returns "" when git has no answer.
const { execFileSync } = require("child_process");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const cache = new Map();

function git(args) {
  const key = args.join("\0");
  if (!cache.has(key)) {
    let out = "";
    try {
      out = execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch (e) {}
    cache.set(key, out);
  }
  return cache.get(key);
}

exports.lastChanged = (files) => git(["log", "-1", "--format=%cs", "--", ...files]);
exports.firstAdded = (file) =>
  git(["log", "--diff-filter=A", "--format=%cs", "--", file.replace(/^\//, "")]).split("\n").pop();
