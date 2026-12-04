import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../web/rs_unified_camera.js", import.meta.url), "utf8")
    .replace(/^import[^\n]*\n/gm, "");
const extensions = [];
const calls = [];
const sandbox = {
    app: { registerExtension(extension) { extensions.push(extension); } },
    Symbol, Error, Math,
};
sandbox[Symbol.for("raspie.camera.addEditor")] = (node, mode) => {
    calls.push([node, mode]);
    node.rsCameraEditor = { render() {} };
};
vm.runInNewContext(source, sandbox);
class CameraNode {
    constructor() { this.size = [300, 100]; }
    onNodeCreated() { return "native callback"; }
    computeSize() { return [300, 650]; }
    setSize(value) { this.size = value; }
}
await extensions[0].beforeRegisterNodeDef(CameraNode, { name: "WildcardRSUnifiedCameraControl" });
const node = new CameraNode();
assert.equal(node.onNodeCreated(), "native callback");
assert.equal(calls[0][0], node);
assert.equal(calls[0][1], "unified");
assert.deepEqual(Array.from(node.size), [380, 650]);
assert.ok(node.rsCameraEditor);
class OriginalCamera extends CameraNode {}
const original = OriginalCamera.prototype.onNodeCreated;
await extensions[0].beforeRegisterNodeDef(OriginalCamera, { name: "RSUnifiedCameraControl" });
assert.equal(OriginalCamera.prototype.onNodeCreated, original);
console.log("Wildcard RS camera editor bridge attaches the original editor only to the new node.");
