import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

let stylesInstalled = false;
let legacyStorageCleared = false;
const STATE_PROPERTY = "prompt_preset_library_state";
const LEGACY_STORAGE_PREFIX = "WildcardImageIterator.PromptPresetLibrary.";
const MAX_PROFILE_LIST_HEIGHT = 208;
const DEFAULT_CATEGORY_ID = "category-default";
const categoryOf = item => item.category_id || DEFAULT_CATEGORY_ID;

function clearLegacyStoredStates() {
    if (legacyStorageCleared) return;
    legacyStorageCleared = true;
    try {
        for (let index = localStorage.length - 1; index >= 0; index -= 1) {
            const key = localStorage.key(index);
            if (key?.startsWith(LEGACY_STORAGE_PREFIX)) localStorage.removeItem(key);
        }
    } catch {
        // Workflow serialization remains authoritative when storage is unavailable.
    }
}

function uid() {
    return `preset-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultState() {
    return {
        version: 2,
        presets: [{ id: "preset-1", name: "Preset 1", prompt: "", pair_enabled: false, prompt_2: "" }],
        selected_id: "preset-1",
        updated_at: 0,
        categories: [{ id: DEFAULT_CATEGORY_ID, name: "기본" }],
        active_category_id: DEFAULT_CATEGORY_ID,
    };
}

function parseState(value) {
    let state;
    try {
        state = JSON.parse(value || "{}");
    } catch {
        return defaultState();
    }

    // Migrate the first version by flattening each profile/variant pair.
    if ((!Array.isArray(state.presets) || !state.presets.length) && Array.isArray(state.groups)) {
        state.presets = state.groups.flatMap(group => {
            const variants = Array.isArray(group?.variants) ? group.variants : [];
            return variants.map(variant => ({
                id: uid(),
                name: variants.length > 1
                    ? `${String(group?.name || "Preset")} - ${String(variant?.name || "Variant")}`
                    : String(group?.name || "Preset"),
                prompt: String(variant?.prompt || ""),
                pair_enabled: false,
                prompt_2: "",
            }));
        });
    }
    if (!Array.isArray(state.presets) || !state.presets.length) return defaultState();

    state.presets = state.presets.filter(item => item && typeof item === "object").map((item, index) => ({
        id: String(item.id || uid()),
        name: String(item.name || `Preset ${index + 1}`),
        prompt: String(item.prompt || ""),
        pair_enabled: item.pair_enabled === true,
        prompt_2: String(item.prompt_2 || ""),
        ...(item.category_id ? { category_id: String(item.category_id) } : {}),
        ...(Array.isArray(item.loras) ? { loras: item.loras.filter(lora => lora && typeof lora === "object").map(lora => ({ ...lora })) } : {}),
        ...(Object.hasOwn(item, "lora_enabled") || Object.hasOwn(item, "lora_name") ? {
            lora_enabled: item.lora_enabled === true,
            lora_name: String(item.lora_name || ""),
            lora_strength: Number.isFinite(Number(item.lora_strength)) ? Number(item.lora_strength) : 1,
            ...(Object.hasOwn(item, "lora_video") ? { lora_video: Number.isFinite(Number(item.lora_video)) ? Number(item.lora_video) : 1 } : {}),
            ...(Object.hasOwn(item, "lora_audio") ? { lora_audio: Number.isFinite(Number(item.lora_audio)) ? Number(item.lora_audio) : 1 } : {}),
        } : {}),
    }));
    if (!state.presets.length) return defaultState();
    const savedCategories = Array.isArray(state.categories) ? state.categories : [];
    const savedDefault = savedCategories.find(category => category?.id === DEFAULT_CATEGORY_ID);
    const seenCategories = new Set([DEFAULT_CATEGORY_ID]);
    state.categories = [{ id: DEFAULT_CATEGORY_ID, name: "기본", ...(savedDefault?.selected_id ? { selected_id: String(savedDefault.selected_id) } : {}) }, ...savedCategories.filter(category => {
        if (!category?.id || seenCategories.has(String(category.id))) return false;
        seenCategories.add(String(category.id));
        return true;
    }).map(category => ({ id: String(category.id), name: String(category.name || "Category"), selected_id: String(category.selected_id || "") }))];
    for (const item of state.presets) {
        if (!seenCategories.has(categoryOf(item))) delete item.category_id;
    }
    if (!seenCategories.has(state.active_category_id)) state.active_category_id = DEFAULT_CATEGORY_ID;
    for (const category of state.categories) {
        if (!state.presets.some(item => categoryOf(item) === category.id)) {
            state.presets.push({ id: uid(), name: "Preset 1", prompt: "", pair_enabled: false, prompt_2: "", category_id: category.id });
        }
    }
    if (!state.presets.some(item => item.id === state.selected_id)) {
        state.selected_id = state.presets[0].id;
    }
    state.version = 2;
    if (categoryOf(state.presets.find(item => item.id === state.selected_id)) !== state.active_category_id) {
        const candidates = state.presets.filter(item => categoryOf(item) === state.active_category_id);
        const category = state.categories.find(category => category.id === state.active_category_id);
        state.selected_id = candidates.find(item => item.id === category.selected_id)?.id || candidates[0].id;
    }
    state.updated_at = Number.isFinite(Number(state.updated_at)) ? Number(state.updated_at) : 0;
    delete state.groups;
    delete state.output_a;
    delete state.output_b;
    delete state.editor;
    return state;
}

function workflowWidgetValue(node, index = 0) {
    if (Array.isArray(node?.widgets_values) && node.widgets_values[index] != null) {
        return node.widgets_values[index];
    }
    return undefined;
}

function workflowWidgetValues(source) {
    return Array.isArray(source?.widgets_values) ? source.widgets_values : [];
}

function stateScore(state) {
    if (!state || !Array.isArray(state.presets)) return -1;
    let score = state.presets.length;
    for (const preset of state.presets) {
        if (String(preset?.name || "").trim()) score += 1;
        if (String(preset?.prompt || "").trim()) score += 20;
        if (preset?.pair_enabled === true) score += 2;
        if (String(preset?.prompt_2 || "").trim()) score += 20;
    }
    return score;
}

function bestState(...values) {
    let best = null;
    let bestScore = -1;
    let bestUpdatedAt = -1;
    for (const value of values) {
        if (value == null || String(value).trim() === "") continue;
        const state = parseState(value);
        const updatedAt = Number(state.updated_at || 0);
        const score = stateScore(state);
        if (updatedAt > bestUpdatedAt || (updatedAt === bestUpdatedAt && score > bestScore)) {
            best = state;
            bestScore = score;
            bestUpdatedAt = updatedAt;
        }
    }
    return best || defaultState();
}

function hasSavedPresetState(value) {
    if (value == null || String(value).trim() === "") return false;
    try {
        const state = parseState(value);
        if (Number(state.updated_at || 0) > 0) return true;
        if (!Array.isArray(state.presets) || state.presets.length !== 1) return state.presets.length > 1;
        const only = state.presets[0] || {};
        return String(only.name || "") !== "Preset 1"
            || String(only.prompt || "").trim() !== ""
            || String(only.prompt_2 || "").trim() !== ""
            || only.pair_enabled === true
            || only.lora_enabled === true
            || Boolean(only.lora_name);
    } catch {
        return false;
    }
}

function installStyles() {
    if (stylesInstalled) return;
    stylesInstalled = true;
    const style = document.createElement("style");
    style.textContent = `
        .ppl-root{box-sizing:border-box;width:100%;height:100%;padding:8px;display:flex;flex-direction:column;gap:7px;color:#ddd;font:12px system-ui,sans-serif;overflow:hidden}
        .ppl-toolbar{display:grid;grid-template-columns:auto auto auto;gap:5px}
        .ppl-category-add{display:flex;gap:5px;flex:none}
        .ppl-category-add input{min-width:0;flex:1}
        .ppl-categories{display:flex;flex-wrap:wrap;align-content:flex-start;gap:4px;height:62px;flex:none;overflow-y:auto;overscroll-behavior:contain}
        .ppl-root .ppl-category-tab.active{background:#31577a;border-color:#5f8fb7;color:#fff}
        .ppl-root .ppl-category-tab.drag-over{border-color:#d0b46a;background:#51452b}
        .ppl-move-category{height:28px;width:100%;flex:none}
        .ppl-root input,.ppl-root select,.ppl-root textarea,.ppl-root button{box-sizing:border-box;background:#202020;color:#ddd;border:1px solid #555;border-radius:4px;font:12px system-ui,sans-serif}
        .ppl-root input{width:100%;height:28px;padding:4px 7px}
        .ppl-root input[type=checkbox]{width:16px;height:16px;margin:0}
        .ppl-root button{height:28px;padding:3px 9px;cursor:pointer}
        .ppl-root button:hover{background:#303030;border-color:#777}
        .ppl-list{box-sizing:border-box;width:100%;padding:3px;flex:none;display:flex;flex-direction:column;gap:2px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;border:1px solid #555;border-radius:4px;background:#202020}
        .ppl-profile-row{box-sizing:border-box;width:100%;height:23px;flex-shrink:0;display:grid;grid-template-columns:24px minmax(0,1fr);align-items:center;padding:0 6px;border:1px solid transparent;border-radius:3px;cursor:grab;user-select:none}
        .ppl-profile-row>span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .ppl-profile-row:hover{background:#303030}
        .ppl-profile-row.selected{background:#31577a;border-color:#5f8fb7;color:#fff}
        .ppl-profile-row.editing{box-shadow:inset 3px 0 #9bcfff}
        .ppl-profile-row.drag-over{border-color:#d0b46a}
        .ppl-drag-handle{color:#999;font-family:monospace}
        .ppl-prompt{width:100%;min-height:220px;flex:1;padding:8px;resize:none;line-height:1.4}
        .ppl-pair-row{display:flex;align-items:center;gap:7px;height:24px}
        .ppl-root .ppl-lora-reload{margin-left:auto;width:26px;height:24px;padding:0}
        .ppl-lora-controls{display:flex;flex-direction:column;gap:5px;flex:none;min-width:0}
        .ppl-lora-controls select{width:100%;min-width:0;height:80px}
        .ppl-lora-weights{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        .ppl-lora-stepper{display:grid;grid-template-columns:25px minmax(0,1fr) 25px;align-items:center}
        .ppl-lora-stepper input{text-align:center;padding:2px;appearance:textfield}
        .ppl-lora-stepper input::-webkit-inner-spin-button{appearance:none}
        .ppl-lora-stepper button{padding:0;height:28px}
        .ppl-label{color:#aaa;font-weight:600}
        .ppl-status{height:16px;color:#9bbf9b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .ppl-status.error{color:#e6a0a0}
    `;
    document.head.appendChild(style);
}

function install(node) {
    if (node.__promptPresetLibraryInstalled) return;
    node.__promptPresetLibraryInstalled = true;
    clearLegacyStoredStates();
    installStyles();

    const stateWidget = node.widgets?.find(widget => widget.name === "library_json");
    if (!stateWidget) return;
    node.serialize_widgets = true;
    stateWidget.hidden = true;
    stateWidget.serialize = true;
    stateWidget.options = { ...(stateWidget.options || {}), hidden: true, serialize: true };
    stateWidget.draw = () => {};
    stateWidget.computeSize = () => [0, -4];

    node.properties = node.properties || {};
    let state = bestState(
        node.properties[STATE_PROPERTY],
        ...workflowWidgetValues(node),
        stateWidget.value,
    );
    const persistState = () => {
        const value = JSON.stringify(state);
        stateWidget.value = value;
        // library_json is the single persisted source of truth. Older versions
        // duplicated this large value in properties and localStorage, which
        // exhausted browser storage and produced cross-workflow ID collisions.
        delete node.properties[STATE_PROPERTY];
        node.widgets_values = Array.isArray(node.widgets_values) ? node.widgets_values : [];
        node.widgets_values[0] = value;
        return value;
    };
    stateWidget.serializeValue = () => persistState();
    const touch = () => {
        state.updated_at = Date.now();
    };
    const root = document.createElement("div");
    root.className = "ppl-root";
    const stop = element => {
        ["pointerdown", "mousedown", "keydown", "keypress", "keyup", "copy", "cut", "paste"]
            .forEach(type => element.addEventListener(type, event => event.stopPropagation()));
        return element;
    };
    const status = document.createElement("div");
    status.className = "ppl-status";
    const setStatus = (message, error = false) => {
        status.textContent = message;
        status.classList.toggle("error", error);
    };
    const selected = () => state.presets.find(item => item.id === state.selected_id) || state.presets[0];
    const visiblePresets = () => state.presets.filter(item => categoryOf(item) === state.active_category_id);
    const activeCategory = () => state.categories.find(category => category.id === state.active_category_id);
    let selectedIds = new Set([state.selected_id]);
    let selectionAnchor = state.selected_id;
    const dragOwner = uid();
    const dragType = "application/x-prompt-preset-library";
    const resetSelection = () => { selectedIds = new Set([state.selected_id]); selectionAnchor = state.selected_id; };
    const selectedProfiles = () => visiblePresets().filter(item => selectedIds.has(item.id));
    const draggedIds = event => {
        try {
            const payload = JSON.parse(event.dataTransfer.getData(dragType));
            return payload.owner === dragOwner && Array.isArray(payload.ids)
                ? payload.ids.filter(id => visiblePresets().some(item => item.id === id)) : [];
        } catch { return []; }
    };
    const rememberSelection = () => { activeCategory().selected_id = state.selected_id; };
    const newProfile = (categoryId, name = "Preset 1") => ({ id: uid(), name, prompt: "", pair_enabled: false, prompt_2: "", category_id: categoryId });
    const ensureCategoryProfile = id => {
        if (!state.presets.some(item => categoryOf(item) === id)) state.presets.push(newProfile(id));
    };
    const switchCategory = id => {
        rememberSelection();
        state.active_category_id = id;
        const items = visiblePresets();
        state.selected_id = items.find(item => item.id === activeCategory().selected_id)?.id || items[0].id;
        resetSelection();
        renderedList = null;
        sync(); render();
    };
    const moveProfiles = (ids, targetId) => {
        if (!state.categories.some(category => category.id === targetId)) return;
        const moving = state.presets.filter(item => ids.includes(item.id) && categoryOf(item) !== targetId);
        if (!moving.length) return;
        for (const item of moving) item.category_id = targetId;
        ensureCategoryProfile(state.active_category_id);
        if (!visiblePresets().some(item => item.id === state.selected_id)) state.selected_id = visiblePresets()[0].id;
        rememberSelection();
        resetSelection();
        sync(); render(); setStatus(`${moving.length}개 프리셋 이동 완료.`);
    };
    const duplicateSelected = () => {
        const copies = selectedProfiles().map(item => ({ ...structuredClone(item), id: uid(), name: `${item.name} Copy` }));
        if (!copies.length) return;
        state.presets.push(...copies);
        state.selected_id = copies[copies.length - 1].id;
        selectedIds = new Set(copies.map(item => item.id));
        selectionAnchor = copies[0].id;
        rememberSelection();
        sync(); render(); setStatus(`${copies.length}개 프리셋 복제 완료.`);
    };
    const deleteSelected = () => {
        const items = selectedProfiles();
        if (!items.length) return;
        const index = visiblePresets().findIndex(item => selectedIds.has(item.id));
        state.presets = state.presets.filter(item => !items.includes(item));
        ensureCategoryProfile(state.active_category_id);
        const remaining = visiblePresets();
        state.selected_id = remaining[Math.min(Math.max(0, index), remaining.length - 1)].id;
        rememberSelection(); resetSelection();
        sync(); render(); setStatus(`${items.length}개 프리셋 삭제 완료.`);
    };
    let loraNames = [];
    let loraRequest;
    let lorasLoaded = false;
    let refreshChoices = [];
    const loadLoras = (reload = false) => {
        if (loraRequest) return loraRequest;
        if (lorasLoaded && !reload) return;
        loraRequest = api.fetchApi("/models/loras", { cache: "no-store" })
            .then(response => {
                if (!response.ok) throw new Error("Could not load LoRA list");
                return response.json();
            })
            .then(names => {
                if (!Array.isArray(names)) throw new Error("Invalid LoRA list");
                loraNames = names.filter(name => typeof name === "string");
                lorasLoaded = true;
                refreshChoices.forEach(fill => fill());
                if (reload) setStatus(`LoRA list refreshed (${loraNames.length}).`);
            })
            .catch(error => setStatus(error.message, true))
            .finally(() => { loraRequest = null; });
        return loraRequest;
    };
    const sync = () => {
        touch();
        persistState();
        stateWidget.callback?.(stateWidget.value);
        node.graph?.setDirtyCanvas(true, true);
    };
    const button = (label, title, handler) => {
        const element = document.createElement("button");
        element.textContent = label;
        element.title = title;
        element.onclick = event => {
            event.stopPropagation();
            handler();
        };
        return element;
    };

    let renderedList;
    const render = () => {
        const scrollTop = renderedList?.scrollTop || 0;
        root.replaceChildren();
        refreshChoices = [];
        const current = selected();
        const visible = visiblePresets();
        selectedIds = new Set([...selectedIds].filter(id => visible.some(item => item.id === id)));
        if (!selectedIds.size) resetSelection();
        const categoryAdd = stop(document.createElement("div"));
        categoryAdd.className = "ppl-category-add";
        const categoryName = document.createElement("input");
        categoryName.placeholder = "새 카테고리 이름";
        const addCategory = () => {
            const name = categoryName.value.trim();
            if (!name) return setStatus("카테고리 이름을 입력하세요.", true);
            if (state.categories.some(category => category.name === name)) return setStatus("같은 이름의 카테고리가 있습니다.", true);
            const category = { id: uid(), name, selected_id: "" };
            state.categories.push(category);
            state.presets.push(newProfile(category.id));
            switchCategory(category.id);
        };
        categoryName.onkeydown = event => { if (event.key === "Enter") { event.preventDefault(); addCategory(); } };
        categoryAdd.append(categoryName, button("+ 카테고리", "Add category", addCategory));
        const tabs = stop(document.createElement("div"));
        tabs.className = "ppl-categories";
        tabs.addEventListener("wheel", event => event.stopPropagation(), { passive: true });
        for (const category of state.categories) {
            const tab = button(category.name, `Open category: ${category.name}`, () => switchCategory(category.id));
            tab.className = `ppl-category-tab${category.id === state.active_category_id ? " active" : ""}`;
            tab.dataset.categoryId = category.id;
            tab.ondragover = event => {
                event.preventDefault(); event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                tab.classList.add("drag-over");
            };
            tab.ondragleave = () => tab.classList.remove("drag-over");
            tab.ondrop = event => {
                event.preventDefault(); event.stopPropagation();
                tab.classList.remove("drag-over");
                moveProfiles(draggedIds(event), category.id);
            };
            tabs.append(tab);
        }
        root.append(categoryAdd, tabs);

        const listLabel = document.createElement("div");
        listLabel.className = "ppl-label";
        listLabel.textContent = `${activeCategory().name} · Profiles ${visible.indexOf(current) + 1}/${visible.length} · ${selectedIds.size}개 선택`;
        const list = stop(document.createElement("div"));
        list.className = "ppl-list";
        list.tabIndex = 0;
        list.title = "Shift+클릭: 범위 선택 · Ctrl/⌘+클릭: 다중 선택 · Ctrl/⌘+A: 전체 선택 · 카테고리로 드래그: 이동";
        list.onkeydown = event => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
                event.preventDefault(); event.stopPropagation();
                selectedIds = new Set(visible.map(item => item.id)); render();
                renderedList.focus?.({ preventScroll: true });
            } else if (event.key === "Delete") {
                event.preventDefault(); event.stopPropagation(); deleteSelected();
                renderedList.focus?.({ preventScroll: true });
            }
        };
        const autoScroll = event => {
            const rect = list.getBoundingClientRect();
            if (event.clientY < rect.top + 25) list.scrollTop -= 18;
            else if (event.clientY > rect.bottom - 25) list.scrollTop += 18;
        };
        list.ondragover = event => { event.preventDefault(); event.stopPropagation(); autoScroll(event); };
        list.style.height = `${listHeight()}px`;
        list.addEventListener("wheel", event => event.stopPropagation(), { passive: true });
        visible.forEach(item => {
            const row = document.createElement("div");
            row.className = "ppl-profile-row";
            row.classList.toggle("selected", selectedIds.has(item.id));
            row.classList.toggle("editing", item.id === current.id);
            row.dataset.selected = String(selectedIds.has(item.id));
            row.draggable = true;
            row.dataset.id = item.id;
            row.title = "Shift+클릭: 범위 선택 · Ctrl/⌘+클릭: 다중 선택 · 드래그: 정렬/카테고리 이동";
            const handle = document.createElement("span");
            handle.className = "ppl-drag-handle";
            handle.textContent = "[=]";
            const label = document.createElement("span");
            label.textContent = item.name;
            row.append(handle, label);
            row.onclick = event => {
                event.stopPropagation();
                const additive = event.ctrlKey || event.metaKey;
                if (event.shiftKey) {
                    const anchor = Math.max(0, visible.findIndex(preset => preset.id === selectionAnchor));
                    const target = visible.indexOf(item);
                    if (!additive) selectedIds.clear();
                    visible.slice(Math.min(anchor, target), Math.max(anchor, target) + 1).forEach(preset => selectedIds.add(preset.id));
                } else if (additive) {
                    if (selectedIds.has(item.id) && selectedIds.size > 1) selectedIds.delete(item.id);
                    else selectedIds.add(item.id);
                    selectionAnchor = item.id;
                } else {
                    selectedIds = new Set([item.id]);
                    selectionAnchor = item.id;
                }
                state.selected_id = selectedIds.has(item.id) ? item.id : selectedProfiles()[0].id;
                rememberSelection();
                sync();
                render();
                renderedList.focus?.({ preventScroll: true });
            };
            row.ondragstart = event => {
                event.stopPropagation();
                if (!selectedIds.has(item.id)) {
                    state.selected_id = item.id; resetSelection(); rememberSelection(); sync();
                    for (const child of list.children) {
                        child.dataset.selected = String(selectedIds.has(child.dataset.id));
                        child.classList.toggle("selected", selectedIds.has(child.dataset.id));
                        child.classList.toggle("editing", child.dataset.id === state.selected_id);
                    }
                }
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", item.id);
                event.dataTransfer.setData(dragType, JSON.stringify({ owner: dragOwner, ids: selectedProfiles().map(preset => preset.id) }));
            };
            row.ondragover = event => {
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = "move";
                row.classList.add("drag-over");
                autoScroll(event);
            };
            row.ondragleave = () => row.classList.remove("drag-over");
            row.ondrop = event => {
                event.preventDefault();
                event.stopPropagation();
                row.classList.remove("drag-over");
                const ids = draggedIds(event);
                if (!ids.length || ids.includes(item.id)) return;
                const moving = state.presets.filter(preset => ids.includes(preset.id));
                const from = state.presets.indexOf(moving[0]);
                const to = state.presets.indexOf(item);
                state.presets = state.presets.filter(preset => !ids.includes(preset.id));
                const insertAt = state.presets.indexOf(item) + (from < to ? 1 : 0);
                state.presets.splice(insertAt, 0, ...moving);
                sync();
                render();
                setStatus("Profile order updated.");
            };
            list.append(row);
        });
        root.append(listLabel, list);
        renderedList = list;
        list.scrollTop = scrollTop;
        // Keep newly added/duplicated profiles visible without scrolling the canvas.
        const selectedRow = list.children[visible.indexOf(current)];
        if (selectedRow && list.clientHeight > 0) {
            const top = selectedRow.offsetTop - list.children[0].offsetTop;
            const bottom = top + selectedRow.offsetHeight;
            if (top < list.scrollTop) list.scrollTop = top;
            else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
        }

        const toolbar = document.createElement("div");
        toolbar.className = "ppl-toolbar";
        toolbar.append(
            button("+ Add", "Add an empty profile", () => {
                const item = {
                    id: uid(),
                    name: `Preset ${visible.length + 1}`,
                    prompt: "",
                    pair_enabled: false,
                    prompt_2: "",
                    category_id: state.active_category_id,
                };
                state.presets.push(item);
                state.selected_id = item.id;
                resetSelection(); rememberSelection();
                sync(); render(); setStatus("Profile added.");
            }),
            button("Duplicate", "Duplicate the selected profile", duplicateSelected),
            button("Delete", "Delete the selected profile", deleteSelected),
        );
        root.append(toolbar);
        const moveCategory = stop(document.createElement("select"));
        moveCategory.className = "ppl-move-category";
        moveCategory.title = "Move selected profile to category";
        for (const category of state.categories) {
            const option = document.createElement("option");
            option.value = category.id;
            option.textContent = category.id === state.active_category_id ? `카테고리 이동… (${category.name})` : category.name;
            moveCategory.append(option);
        }
        moveCategory.value = state.active_category_id;
        moveCategory.onchange = () => moveProfiles(selectedProfiles().map(item => item.id), moveCategory.value);
        root.append(moveCategory);

        const nameLabel = document.createElement("div");
        nameLabel.className = "ppl-label";
        nameLabel.textContent = "Profile name";
        const name = stop(document.createElement("input"));
        name.value = current.name;
        name.placeholder = "Profile name";
        name.oninput = () => {
            current.name = name.value;
            sync();
        };
        name.onchange = render;

        const pairRow = document.createElement("label");
        pairRow.className = "ppl-pair-row";
        const pairEnabled = stop(document.createElement("input"));
        pairEnabled.type = "checkbox";
        pairEnabled.checked = current.pair_enabled;
        const pairText = document.createElement("span");
        pairText.textContent = "Pair (use two prompts)";
        pairEnabled.onchange = () => {
            current.pair_enabled = pairEnabled.checked;
            sync();
            render();
        };
        pairRow.append(pairEnabled, pairText);

        const promptLabel = document.createElement("div");
        promptLabel.className = "ppl-label";
        promptLabel.textContent = current.pair_enabled ? "Prompt 1" : "Prompt";
        const prompt = stop(document.createElement("textarea"));
        prompt.className = "ppl-prompt";
        prompt.placeholder = "Prompt text";
        prompt.value = current.prompt;
        prompt.oninput = () => {
            current.prompt = prompt.value;
            sync();
        };
        root.append(nameLabel, name, pairRow, promptLabel, prompt);

        if (current.pair_enabled) {
            const prompt2Label = document.createElement("div");
            prompt2Label.className = "ppl-label";
            prompt2Label.textContent = "Prompt 2";
            const prompt2 = stop(document.createElement("textarea"));
            prompt2.className = "ppl-prompt";
            prompt2.placeholder = "Second prompt text";
            prompt2.value = current.prompt_2;
            prompt2.oninput = () => {
                current.prompt_2 = prompt2.value;
                sync();
            };
            root.append(prompt2Label, prompt2);
        }
        const loraRow = document.createElement("label");
        loraRow.className = "ppl-pair-row";
        const loraEnabled = stop(document.createElement("input"));
        loraEnabled.type = "checkbox";
        loraEnabled.checked = current.lora_enabled === true;
        const loraLabel = document.createElement("span");
        loraLabel.textContent = "LoRA";
        loraEnabled.onchange = () => {
            current.lora_enabled = loraEnabled.checked;
            current.lora_name ??= "";
            current.lora_strength ??= 1;
            sync(); render();
        };
        loraRow.append(loraEnabled, loraLabel);
        if (current.lora_enabled) {
            const reload = button("\u21bb", "Reload LoRA list", () => loadLoras(true));
            reload.className = "ppl-lora-reload";
            loraRow.append(reload);
        }
        root.append(loraRow);
        if (current.lora_enabled) {
            if (!Array.isArray(current.loras)) {
                current.loras = current.lora_name ? [{ enabled: true, lora_name: current.lora_name, lora_strength: current.lora_strength ?? 1, lora_video: current.lora_video ?? 1, lora_audio: current.lora_audio ?? 1 }] : [];
                persistState();
            }
            for (const lora of current.loras) {
            const controls = document.createElement("div");
            controls.className = "ppl-lora-controls";
            const rowHeader = document.createElement("div");
            rowHeader.className = "ppl-pair-row";
            const enabled = stop(document.createElement("input"));
            enabled.type = "checkbox";
            enabled.checked = lora.enabled !== false;
            enabled.title = "Enable LoRA";
            enabled.onchange = () => { lora.enabled = enabled.checked; sync(); };
            rowHeader.append(enabled, button("\u00d7", "Remove LoRA", () => {
                current.loras.splice(current.loras.indexOf(lora), 1); sync(); render();
            }));
            const chooser = stop(document.createElement("select"));
            chooser.title = "LoRA file";
            chooser.size = 4;
            const search = stop(document.createElement("input"));
            search.placeholder = "Search LoRA";
            search.title = "Search LoRA by filename or folder";
            const fillChoices = () => {
                chooser.replaceChildren();
                const query = search.value.trim().toLowerCase();
                chooser.style.display = query ? "block" : "none";
                for (const value of [...new Set([lora.lora_name || "", ...loraNames])]) {
                    if (!value || !value.toLowerCase().includes(query)) continue;
                    const option = document.createElement("option");
                    option.value = value;
                    option.textContent = value;
                    chooser.append(option);
                }
                chooser.value = lora.lora_name || "";
            };
            search.oninput = fillChoices;
            refreshChoices.push(fillChoices);
            fillChoices();
            const weights = document.createElement("div");
            weights.className = "ppl-lora-weights";
            for (const [key, label, min, max] of [["lora_strength", "Strength", -10, 10], ["lora_video", "Video", 0, 2], ["lora_audio", "Audio", 0, 2]]) {
                const column = document.createElement("div");
                const title = document.createElement("div");
                title.className = "ppl-label";
                title.textContent = label;
                const stepper = document.createElement("div");
                stepper.className = "ppl-lora-stepper";
                const input = stop(document.createElement("input"));
                input.type = "number";
                input.step = "0.05";
                input.min = min;
                input.max = max;
                input.title = label;
                input.value = Number(lora[key] ?? 1).toFixed(2);
                const update = value => {
                    if (!Number.isFinite(value)) return;
                    lora[key] = Math.round(Math.max(min, Math.min(max, value)) * 100) / 100;
                    sync();
                };
                input.oninput = () => { if (input.value.trim()) update(Number(input.value)); };
                input.onchange = () => { input.value = Number(lora[key] ?? 1).toFixed(2); };
                const step = delta => { update(Number(lora[key] ?? 1) + delta); input.value = Number(lora[key]).toFixed(2); };
                stepper.append(button("\u25c0", `Decrease ${label}`, () => step(-0.05)), input, button("\u25b6", `Increase ${label}`, () => step(0.05)));
                column.append(title, stepper);
                weights.append(column);
            }
            const selectedFile = document.createElement("div");
            selectedFile.className = "ppl-label";
            selectedFile.style.overflowWrap = "anywhere";
            selectedFile.textContent = lora.lora_name || "Select LoRA";
            chooser.onchange = () => {
                lora.lora_name = chooser.value; selectedFile.textContent = chooser.value;
                search.value = ""; fillChoices(); sync();
            };
            controls.append(rowHeader, search, chooser, selectedFile, weights);
            root.append(controls);
            }
            root.append(button("+ Add LoRA", "Add a LoRA", () => {
                current.loras.push({ enabled: true, lora_name: "", lora_strength: 1, lora_video: 1, lora_audio: 0 });
                sync(); render();
            }));
            loadLoras();
        }
        root.append(status);
        requestAnimationFrame(fit);
    };

    let domWidget;
    const listHeight = () => Math.min(MAX_PROFILE_LIST_HEIGHT, Math.max(34, visiblePresets().length * 25 + 8));
    const widgetHeight = () => 625 + listHeight() + (selected().pair_enabled ? 245 : 0) + (selected().lora_enabled ? 35 + (selected().loras?.length || 0) * 230 : 0);
    if (node.addDOMWidget) {
        domWidget = node.addDOMWidget("prompt_preset_library_ui", "custom", root, {
            serialize: false,
            hideOnZoom: false,
            getHeight: widgetHeight,
        });
        domWidget.computeSize = () => [540, widgetHeight()];
    }
    let fitting = false;
    const fit = () => {
        if (fitting) return;
        const width = Math.max(540, node.size?.[0] || 540);
        const height = widgetHeight() + 40;
        if (node.size?.[0] !== width || node.size?.[1] !== height) {
            fitting = true;
            node.setSize?.([width, height]);
            fitting = false;
        }
        root.style.width = `${Math.max(1, width - 20)}px`;
        root.style.height = `${widgetHeight()}px`;
    };
    const restore = info => {
        const configuredValues = [
            info?.properties?.[STATE_PROPERTY],
            ...workflowWidgetValues(info),
        ].filter(hasSavedPresetState);

        // ComfyUI copies nodes through source.clone().serialize(). During clone(),
        // configure(info) is the authoritative copy payload and must not lose to
        // a newer localStorage entry belonging to the temporary clone id.
        state = configuredValues.length
            ? bestState(...configuredValues)
            : bestState(
                ...workflowWidgetValues(node),
                node.properties?.[STATE_PROPERTY],
                stateWidget.value,
            );
        persistState();
        resetSelection();
        render();
        fit();
    };
    const oldConfigure = node.onConfigure;
    node.onConfigure = function (info, ...args) {
        const result = oldConfigure?.apply(this, [info, ...args]);
        // This must be synchronous. ComfyUI serializes a temporary clone
        // immediately after configure() returns when copying a node.
        restore(info);
        return result;
    };
    const oldSerialize = node.onSerialize;
    node.onSerialize = function (data, ...args) {
        const value = persistState();
        const result = oldSerialize?.apply(this, [data, ...args]);
        if (data) {
            data.properties = data.properties || {};
            delete data.properties[STATE_PROPERTY];
            data.widgets_values = Array.isArray(data.widgets_values) ? data.widgets_values : [];
            data.widgets_values[0] = value;
        }
        return result;
    };
    const oldNodeSerialize = node.serialize;
    node.serialize = function (...args) {
        const value = persistState();
        const data = oldNodeSerialize?.apply(this, args);
        if (data && typeof data === "object") {
            data.properties = data.properties || {};
            delete data.properties[STATE_PROPERTY];
            data.widgets_values = Array.isArray(data.widgets_values) ? data.widgets_values : [];
            data.widgets_values[0] = value;
        }
        return data;
    };
    const oldResize = node.onResize;
    node.onResize = function (...args) {
        oldResize?.apply(this, args);
        fit();
    };
    node.__promptPresetLibraryRestore = info => restore(info);
    if (
        hasSavedPresetState(node.properties?.[STATE_PROPERTY])
        || workflowWidgetValues(node).some(hasSavedPresetState)
        || hasSavedPresetState(stateWidget.value)
    ) {
        restore();
    } else {
        render();
        requestAnimationFrame(fit);
    }
}

app.registerExtension({
    name: "WildcardImageIterator.PromptPresetLibrary",
    nodeCreated(node) {
        if (node.comfyClass === "PromptPresetLibrary") install(node);
    },
    loadedGraphNode(node) {
        if (node.comfyClass === "PromptPresetLibrary") {
            install(node);
            node.__promptPresetLibraryRestore?.(node);
        }
    },
});
