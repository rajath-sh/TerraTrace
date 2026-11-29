const { basename } = require("node:path");

// Preserve the Vite ?worker imports when Next.js builds with webpack.
module.exports = function wrapWorker() {
  const worker = JSON.stringify("./" + basename(this.resourcePath));
  return `export default function WorkerEntry() {
    return new Worker(new URL(${worker}, import.meta.url), { type: "module" });
  }`;
};
