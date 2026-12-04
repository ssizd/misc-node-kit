import { app } from "../../scripts/app.js";

app.registerExtension({
    name: "Wildcard.RSUnifiedCameraControl",
    async beforeRegisterNodeDef(nodeType, nodeData) {
        if (nodeData.name !== "WildcardRSUnifiedCameraControl") return;
        const created = nodeType.prototype.onNodeCreated;
        nodeType.prototype.onNodeCreated = function () {
            const result = created?.apply(this, arguments);
            const addEditor = globalThis[Symbol.for("raspie.camera.addEditor")];
            if (typeof addEditor !== "function") {
                throw new Error("RS 카메라 그림 편집기를 불러오지 못했습니다. RS 패키지 설치 후 페이지를 새로고침하세요.");
            }
            addEditor(this, "unified");
            this.setSize?.([Math.max(380, this.size[0]), this.computeSize()[1]]);
            return result;
        };
    },
});
