import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

class FakeClassList {
    add() {}
    remove() {}
    toggle() {}
}

class FakeElement {
    constructor() {
        this.children = [];
        this.style = {};
        this.dataset = {};
        this.classList = new FakeClassList();
        this.value = "";
        this.checked = false;
    }

    append(...children) {
        this.children.push(...children);
    }

    appendChild(child) {
        this.children.push(child);
        return child;
    }

    replaceChildren(...children) {
        this.children = children;
    }

    addEventListener() {}
}

const storage = new Map();
const localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
};

let extension;
const animationFrameQueue = [];
const app = {
    registerExtension(value) {
        extension = value;
    },
};

let catalog = ["example.safetensors"];
let catalogRequests = 0;
const context = vm.createContext({
    app,
    api: { fetchApi: async (path, options) => {
        assert.equal(path, "/models/loras");
        assert.equal(options.cache, "no-store");
        catalogRequests++;
        return { ok: true, json: async () => [...catalog] };
    } },
    console,
    Date,
    JSON,
    Math,
    localStorage,
    location: { pathname: "/" },
    document: {
        createElement: () => new FakeElement(),
        head: new FakeElement(),
    },
    requestAnimationFrame: callback => {
        animationFrameQueue.push(callback);
        return animationFrameQueue.length;
    },
    structuredClone,
});

const sourcePath = new URL("../web/prompt_preset_library.js", import.meta.url);
const sourceCode = fs.readFileSync(sourcePath, "utf8")
    .replace(/^import .*?;\s*/gm, "");
new vm.Script(sourceCode, { filename: sourcePath.pathname }).runInContext(context);

assert.ok(extension, "Prompt Preset Library extension was not registered");

const defaultLibrary = JSON.stringify({
    version: 2,
    presets: [{ id: "preset-1", name: "Preset 1", prompt: "", pair_enabled: false, prompt_2: "" }],
    selected_id: "preset-1",
    updated_at: 0,
});

function createNode(id = -1) {
    const stateWidget = {
        name: "library_json",
        value: defaultLibrary,
        options: {},
    };
    const node = {
        id,
        type: "PromptPresetLibrary",
        comfyClass: "PromptPresetLibrary",
        properties: {},
        widgets: [stateWidget],
        widgets_values: [defaultLibrary],
        size: [540, 540],
        addDOMWidget(name, type, element) {
            this.ui = element;
            const widget = {};
            this.widgets.push(widget);
            return widget;
        },
        setSize(size) {
            this.size = [...size];
        },
        configure(info) {
            this.properties = structuredClone(info.properties || {});
            this.widgets_values = structuredClone(info.widgets_values || []);
            if (this.widgets_values[0] != null) stateWidget.value = this.widgets_values[0];
            this.onConfigure?.(info);
        },
        serialize() {
            const data = {
                id: this.id,
                type: this.type,
                properties: structuredClone(this.properties || {}),
                widgets_values: this.widgets.map(widget => widget.serialize === false ? undefined : (widget.value ?? null)),
            };
            this.onSerialize?.(data);
            return data;
        },
        clone() {
            const clone = createNode(-1);
            clone.configure(structuredClone(this.serialize()));
            return clone;
        },
    };
    extension.nodeCreated(node);
    return node;
}

const expectedState = {
    version: 2,
    presets: [
        { id: "one", name: "Profile One", prompt: "alpha prompt", pair_enabled: false, prompt_2: "" },
        { id: "two", name: "Profile Two", prompt: "beta prompt", pair_enabled: true, prompt_2: "beta second", lora_enabled: true, lora_name: "example.safetensors", lora_strength: 0.65, lora_video: 0.75, lora_audio: 0 },
    ],
    selected_id: "two",
    updated_at: 100,
};

const original = createNode(3009);
expectedState.presets[1].loras = [{ enabled: true, lora_name: "example.safetensors", lora_strength: 0.65, lora_video: 0.75, lora_audio: 0 }];
const configuredJson = JSON.stringify(expectedState);
original.configure({
    properties: { prompt_preset_library_state: configuredJson },
    widgets_values: [configuredJson],
});

// Stale data from an older extension version must not affect copy/duplicate.
const staleState = {
    ...expectedState,
    presets: [{ id: "stale", name: "Wrong Local State", prompt: "wrong", pair_enabled: false, prompt_2: "" }],
    selected_id: "stale",
    updated_at: 999999,
};
localStorage.setItem(
    "WildcardImageIterator.PromptPresetLibrary./.-1",
    JSON.stringify(staleState),
);

// ComfyUI 1.48.x: selected item -> item.clone() -> cloned.serialize().
const copiedData = original.clone().serialize();
const copiedWidgetState = JSON.parse(copiedData.widgets_values[0]);

assert.equal(copiedData.properties.prompt_preset_library_state, undefined);
assert.deepEqual(copiedWidgetState.presets, expectedState.presets);
assert.equal(copiedWidgetState.selected_id, "two");

// Paste creates another fresh node and configures it from the clipboard data.
const pasted = createNode(3011);
pasted.configure(structuredClone(copiedData));
const pastedData = pasted.serialize();
const pastedState = JSON.parse(pastedData.widgets_values[0]);
assert.deepEqual(pastedState.presets, expectedState.presets);
assert.equal(pastedState.selected_id, "two");
assert.equal(pastedData.properties.prompt_preset_library_state, undefined);
const reloaded = createNode(3012);
reloaded.configure(structuredClone(pastedData));
assert.deepEqual(JSON.parse(reloaded.serialize().widgets_values[0]).presets, expectedState.presets);
assert.equal(storage.get("WildcardImageIterator.PromptPresetLibrary./.-1"), JSON.stringify(staleState));

console.log("Prompt Preset Library copy/duplicate state test passed.");
await Promise.resolve();
await Promise.resolve();
await Promise.resolve();
function elements(root) { return [root, ...root.children.flatMap(elements)]; }
const search = elements(reloaded.ui).find(element => element.placeholder === "Search LoRA");
assert.ok(search);
search.value = "no match";
search.oninput();
const chooser = elements(reloaded.ui).find(element => element.title === "LoRA file");
assert.equal(chooser.children.length, 0);
search.value = "EXAMPLE";
search.oninput();
assert.ok(chooser.children.some(option => option.value === "example.safetensors"));
await new Promise(setImmediate);
search.value = "new-folder";
search.oninput();
assert.equal(chooser.children.length, 0);
catalog = ["example.safetensors", "new-folder/new.safetensors"];
const requestsBeforeReload = catalogRequests;
const beforeReload = reloaded.serialize().widgets_values[0];
elements(reloaded.ui).find(element => element.title === "Reload LoRA list").onclick({ stopPropagation() {} });
await new Promise(setImmediate);
assert.equal(catalogRequests, requestsBeforeReload + 1);
assert.equal(search.value, "new-folder");
assert.deepEqual(chooser.children.map(option => option.value), ["new-folder/new.safetensors"]);
assert.equal(reloaded.serialize().widgets_values[0], beforeReload);
const increase = elements(reloaded.ui).find(element => element.title === "Increase Video");
increase.onclick({ stopPropagation() {} });
assert.equal(JSON.parse(reloaded.serialize().widgets_values[0]).presets[1].loras[0].lora_video, 0.8);
assert.equal(JSON.parse(reloaded.clone().serialize().widgets_values[0]).presets[1].loras[0].lora_video, 0.8);
elements(reloaded.ui).find(element => element.title === "Add a LoRA").onclick({ stopPropagation() {} });
assert.equal(JSON.parse(reloaded.serialize().widgets_values[0]).presets[1].loras.length, 2);
elements(reloaded.ui).find(element => element.title === "Remove LoRA").onclick({ stopPropagation() {} });
assert.equal(JSON.parse(reloaded.serialize().widgets_values[0]).presets[1].loras.length, 1);
console.log("Prompt preset LoRA search and weight controls tests passed.");

// Large libraries must scroll rather than making the entire node taller.
const longLibrary = createNode(3013);
function configureProfiles(count) {
    const presets = Array.from({ length: count }, (_, index) => ({
        id: `scroll-${index}`, name: `Profile ${index}`, prompt: `Prompt ${index}`,
        pair_enabled: false, prompt_2: "",
    }));
    longLibrary.configure({ widgets_values: [JSON.stringify({
        version: 2, presets, selected_id: presets[0].id, updated_at: 100,
    })] });
}
configureProfiles(20);
const cappedHeight = longLibrary.size[1];
configureProfiles(200);
assert.equal(longLibrary.size[1], cappedHeight, "Profile count must not increase node height beyond the list cap");
let profileList = elements(longLibrary.ui).find(element => element.className === "ppl-list");
assert.equal(profileList.children.length, 200, "All profiles must remain accessible");
assert.ok(parseFloat(profileList.style.height) <= 208);
profileList.scrollTop = 300;
profileList.children[15].onclick({ stopPropagation() {} });
profileList = elements(longLibrary.ui).find(element => element.className === "ppl-list");
assert.equal(profileList.scrollTop, 300, "Selecting a profile must preserve the list scroll position");
assert.equal(JSON.parse(longLibrary.serialize().widgets_values[0]).selected_id, "scroll-15");
console.log("Prompt preset bounded list and scroll preservation tests passed.");

const categorized = createNode(3014);
categorized.configure({ widgets_values: [configuredJson] });
const findCategory = name => elements(categorized.ui).find(element => element.className?.includes("ppl-category-tab") && element.textContent === name);
assert.ok(findCategory("기본"), "Legacy profiles must appear in the default category");
const categoryInput = elements(categorized.ui).find(element => element.placeholder === "새 카테고리 이름");
assert.ok(categoryInput, "Category creation input must be available");
categoryInput.value = "액션";
elements(categorized.ui).find(element => element.title === "Add category").onclick({ stopPropagation() {} });
let categoryState = JSON.parse(categorized.serialize().widgets_values[0]);
assert.equal(categoryState.categories.length, 2);
const actionCategory = categoryState.categories.find(category => category.name === "액션");
assert.equal(categoryState.active_category_id, actionCategory.id);
assert.equal(elements(categorized.ui).find(element => element.className === "ppl-list").children.length, 1);
findCategory("기본").onclick({ stopPropagation() {} });
assert.equal(elements(categorized.ui).find(element => element.className === "ppl-list").children.length, 2);
assert.equal(JSON.parse(categorized.serialize().widgets_values[0]).selected_id, "two");
const moveCategory = elements(categorized.ui).find(element => element.title === "Move selected profile to category");
moveCategory.value = actionCategory.id;
moveCategory.onchange();
categoryState = JSON.parse(categorized.serialize().widgets_values[0]);
assert.equal(categoryState.presets.find(item => item.id === "two").category_id, actionCategory.id);
assert.equal(categoryState.presets.find(item => item.id === "two").prompt_2, "beta second");
findCategory("액션").onclick({ stopPropagation() {} });
assert.equal(elements(categorized.ui).find(element => element.className === "ppl-list").children.length, 2);
const categoryClone = categorized.clone();
assert.deepEqual(JSON.parse(categoryClone.serialize().widgets_values[0]), JSON.parse(categorized.serialize().widgets_values[0]));
findCategory("기본").onclick({ stopPropagation() {} });
assert.equal(elements(categorized.ui).find(element => element.className === "ppl-list").children.length, 1);
console.log("Prompt preset category migration, creation, switching, moving and copy tests passed.");

const multi = createNode(3015);
const multiPresets = Array.from({ length: 8 }, (_, i) => ({ id: `multi-${i}`, name: `Multi ${i}`, prompt: `Text ${i}`, pair_enabled: false, prompt_2: "" }));
multi.configure({ widgets_values: [JSON.stringify({ version: 2, presets: multiPresets, selected_id: "multi-0", updated_at: 1,
    categories: [{ id: "category-default", name: "기본" }, { id: "target", name: "Target" }], active_category_id: "category-default" })] });
const rows = () => elements(multi.ui).find(element => element.className === "ppl-list").children;
const picked = () => rows().filter(row => row.dataset.selected === "true").map(row => row.dataset.id);
const clickRow = (index, modifiers = {}) => rows()[index].onclick({ stopPropagation() {}, ...modifiers });
clickRow(0);
clickRow(3, { shiftKey: true });
assert.deepEqual(picked(), ["multi-0", "multi-1", "multi-2", "multi-3"]);
clickRow(6, { ctrlKey: true });
assert.deepEqual(picked(), ["multi-0", "multi-1", "multi-2", "multi-3", "multi-6"]);
clickRow(1, { ctrlKey: true });
assert.deepEqual(picked(), ["multi-0", "multi-2", "multi-3", "multi-6"]);
const dragData = new Map();
const dataTransfer = { setData: (key, value) => dragData.set(key, value), getData: key => dragData.get(key) || "" };
rows()[0].ondragstart({ stopPropagation() {}, dataTransfer });
const targetTab = elements(multi.ui).find(element => element.dataset.categoryId === "target");
assert.ok(targetTab.ondrop, "Category buttons must accept dragged profiles");
targetTab.ondrop({ preventDefault() {}, stopPropagation() {}, dataTransfer });
let multiState = JSON.parse(multi.serialize().widgets_values[0]);
assert.deepEqual(multiState.presets.filter(item => item.category_id === "target" && item.id.startsWith("multi-")).map(item => item.id), ["multi-0", "multi-2", "multi-3", "multi-6"]);
assert.equal(rows().length, 4);
// Range duplicate/delete operate on the full selection, not just the editor item.
clickRow(0);
clickRow(1, { shiftKey: true });
elements(multi.ui).find(element => element.title === "Duplicate the selected profile").onclick({ stopPropagation() {} });
assert.equal(rows().length, 6);
assert.equal(picked().length, 2);
elements(multi.ui).find(element => element.title === "Delete the selected profile").onclick({ stopPropagation() {} });
assert.equal(rows().length, 4);
// Reorder selected rows together, preserving their relative order.
clickRow(0);
clickRow(1, { ctrlKey: true });
rows()[0].ondragstart({ stopPropagation() {}, dataTransfer });
rows()[3].ondrop({ preventDefault() {}, stopPropagation() {}, dataTransfer });
assert.deepEqual(rows().map(row => row.dataset.id), ["multi-5", "multi-7", "multi-1", "multi-4"]);
console.log("Prompt preset Shift/Ctrl selection, bulk category drop, duplicate/delete and reorder tests passed.");
const listForMulti = () => elements(multi.ui).find(element => element.className === "ppl-list");
listForMulti().onkeydown({ key: "a", ctrlKey: true, preventDefault() {}, stopPropagation() {} });
assert.equal(picked().length, 4);
listForMulti().onkeydown({ key: "Delete", preventDefault() {}, stopPropagation() {} });
assert.equal(rows().length, 1, "Deleting every profile must leave an editable blank profile");
assert.equal(JSON.parse(multi.serialize().widgets_values[0]).presets.filter(item => item.category_id === "target").length, 5, "Bulk deletion must not affect other categories");
const foreignDrop = { getData: () => JSON.stringify({ owner: "another-node", ids: [rows()[0].dataset.id] }) };
const beforeForeignDrop = multi.serialize().widgets_values[0];
elements(multi.ui).find(element => element.dataset.categoryId === "target").ondrop({ preventDefault() {}, stopPropagation() {}, dataTransfer: foreignDrop });
assert.equal(multi.serialize().widgets_values[0], beforeForeignDrop, "Foreign node drags must not mutate this library");
console.log("Prompt preset select-all, last-profile deletion and foreign-drag isolation tests passed.");
