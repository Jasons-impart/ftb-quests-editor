(function () {
  "use strict";

  const GRID = 72;
  const WORLD = 4000;
  const CENTER = WORLD / 2;
  const state = {
    files: new Map(),
    chapters: [],
    groups: [],
    data: null,
    selectedChapter: null,
    selectedQuestId: null,
    zoom: 1,
    panX: 120,
    panY: 90,
    search: "",
    rootHandle: null
  };

  const el = {};
  document.addEventListener("DOMContentLoaded", init);

  function init() {
    for (const id of [
      "packTitle", "openFolderBtn", "fileInput", "saveCurrentBtn", "saveAllBtn", "downloadCurrentBtn",
      "chapterSearch", "stats", "chapterList", "fitBtn", "zoomOutBtn", "zoomRange", "zoomInBtn",
      "addQuestBtn", "duplicateQuestBtn", "deleteQuestBtn", "status", "viewport", "world", "links",
      "imagesLayer", "nodesLayer", "inspectorContent"
    ]) el[id] = document.getElementById(id);

    el.openFolderBtn.addEventListener("click", openFolder);
    el.fileInput.addEventListener("change", importFiles);
    el.saveCurrentBtn.addEventListener("click", saveCurrent);
    el.saveAllBtn.addEventListener("click", saveAll);
    el.downloadCurrentBtn.addEventListener("click", downloadCurrent);
    el.chapterSearch.addEventListener("input", () => {
      state.search = el.chapterSearch.value.trim().toLowerCase();
      renderChapterList();
    });
    el.fitBtn.addEventListener("click", fitChapter);
    el.zoomOutBtn.addEventListener("click", () => setZoom(state.zoom * 0.85));
    el.zoomInBtn.addEventListener("click", () => setZoom(state.zoom * 1.15));
    el.zoomRange.addEventListener("input", () => setZoom(Number(el.zoomRange.value) / 100, false));
    el.addQuestBtn.addEventListener("click", addQuest);
    el.duplicateQuestBtn.addEventListener("click", duplicateQuest);
    el.deleteQuestBtn.addEventListener("click", deleteQuest);
    el.viewport.addEventListener("pointerdown", beginPan);
    updateButtons();
    applyTransform();
  }

  async function openFolder() {
    if (!window.showDirectoryPicker) {
      setStatus("当前 Chrome 不支持目录写入权限，请使用导入文件。", true);
      el.fileInput.click();
      return;
    }
    try {
      const handle = await window.showDirectoryPicker({ id: "ftb-quests-folder", mode: "readwrite" });
      state.rootHandle = handle;
      const files = [];
      await walkHandle(handle, "", files);
      await loadFiles(files);
      setStatus(`已载入 ${files.length} 个 SNBT 文件`);
    } catch (error) {
      if (error.name !== "AbortError") setStatus(error.message, true);
    }
  }

  async function walkHandle(handle, prefix, out) {
    for await (const [name, child] of handle.entries()) {
      const path = prefix ? `${prefix}/${name}` : name;
      if (child.kind === "directory") {
        await walkHandle(child, path, out);
      } else if (name.toLowerCase().endsWith(".snbt")) {
        const file = await child.getFile();
        out.push({ path, text: await file.text(), handle: child });
      }
    }
  }

  async function importFiles(event) {
    const files = [...event.target.files].filter((file) => file.name.toLowerCase().endsWith(".snbt"));
    const loaded = await Promise.all(files.map(async (file) => ({
      path: normalizePath(file.webkitRelativePath || file.name),
      text: await file.text(),
      handle: null
    })));
    state.rootHandle = null;
    await loadFiles(loaded);
    setStatus(`已导入 ${loaded.length} 个 SNBT 文件，浏览器无写入权限时可下载修改文件`);
  }

  async function loadFiles(items) {
    state.files.clear();
    const errors = [];
    for (const item of items) {
      const path = normalizePath(item.path);
      try {
        state.files.set(path, {
          path,
          handle: item.handle || null,
          text: item.text,
          data: SNBT.parse(item.text),
          dirty: false
        });
      } catch (error) {
        errors.push(`${path}: ${error.message}`);
      }
    }
    indexProject();
    renderAll();
    if (errors.length) setStatus(`解析失败 ${errors.length} 个文件，首个错误：${errors[0]}`, true);
  }

  function normalizePath(path) {
    return String(path).replace(/\\/g, "/").replace(/^.*?config\/ftbquests\/quests\//i, "");
  }

  function indexProject() {
    const dataFile = findFile((path) => path.endsWith("data.snbt"));
    state.data = dataFile ? dataFile.data : null;
    const groupFile = findFile((path) => path.endsWith("chapter_groups.snbt"));
    state.groups = groupFile?.data?.chapter_groups || [];
    state.chapters = [];
    for (const file of state.files.values()) {
      if (!/chapters\/[^/]+\.snbt$/i.test(file.path)) continue;
      const chapter = file.data;
      chapter.__file = file;
      chapter.__path = file.path;
      chapter.__name = chapter.title || chapter.filename || file.path.split("/").pop().replace(/\.snbt$/i, "");
      state.chapters.push(chapter);
    }
    state.chapters.sort((a, b) => byNumber(a.order_index, b.order_index) || a.__name.localeCompare(b.__name, "zh-Hans-CN"));
    if (!state.selectedChapter || !state.chapters.includes(state.selectedChapter)) {
      state.selectedChapter = state.chapters[0] || null;
      state.selectedQuestId = null;
    }
  }

  function findFile(predicate) {
    for (const [path, file] of state.files) if (predicate(path)) return file;
    return null;
  }

  function byNumber(a, b) {
    return SNBT.asNumber(a, 0) - SNBT.asNumber(b, 0);
  }

  function renderAll() {
    renderHeader();
    renderChapterList();
    renderCanvas();
    renderInspector();
    updateButtons();
  }

  function renderHeader() {
    const title = state.data?.title || "未载入任务书";
    el.packTitle.textContent = title;
    const questCount = state.chapters.reduce((sum, chapter) => sum + (chapter.quests || []).length, 0);
    const rewardTables = [...state.files.keys()].filter((path) => /reward_tables\/.+\.snbt$/i.test(path)).length;
    el.stats.innerHTML = `章节：${state.chapters.length}<br>任务：${questCount}<br>奖励表：${rewardTables}<br>分组：${state.groups.length}`;
  }

  function renderChapterList() {
    el.chapterList.textContent = "";
    const query = state.search;
    for (const chapter of state.chapters) {
      const quests = chapter.quests || [];
      const text = `${chapter.__name} ${chapter.icon || ""} ${quests.map((q) => `${q.title || ""} ${q.subtitle || ""}`).join(" ")}`.toLowerCase();
      if (query && !text.includes(query)) continue;
      const item = document.createElement("div");
      item.className = `chapterItem${chapter === state.selectedChapter ? " active" : ""}`;
      item.innerHTML = `<span class="chapterIcon"></span><span class="chapterName"></span><span class="chapterMeta">${quests.length}</span>`;
      item.querySelector(".chapterIcon").style.background = colorFor(chapter.icon || chapter.__name);
      item.querySelector(".chapterName").textContent = chapter.__name;
      item.addEventListener("click", () => {
        state.selectedChapter = chapter;
        state.selectedQuestId = null;
        renderAll();
        fitChapter();
      });
      el.chapterList.appendChild(item);
    }
  }

  function renderCanvas() {
    el.links.textContent = "";
    el.imagesLayer.textContent = "";
    el.nodesLayer.textContent = "";
    const chapter = state.selectedChapter;
    if (!chapter) return;
    const quests = chapter.quests || [];
    const byId = new Map(quests.map((quest) => [quest.id, quest]));
    for (const image of chapter.images || []) renderImage(image);
    for (const quest of quests) {
      const deps = quest.dependencies || [];
      for (const dep of deps) {
        if (!byId.has(dep)) continue;
        drawLink(byId.get(dep), quest, quest.hide_dependency_lines || chapter.default_hide_dependency_lines);
      }
    }
    for (const quest of quests) renderQuest(quest);
    applyTransform();
  }

  function renderImage(image) {
    const div = document.createElement("div");
    div.className = "imageNode";
    const width = Math.max(48, SNBT.asNumber(image.width, 1) * GRID);
    const height = Math.max(32, SNBT.asNumber(image.height, 1) * GRID);
    div.style.left = `${toWorldX(image.x)}px`;
    div.style.top = `${toWorldY(image.y)}px`;
    div.style.width = `${width}px`;
    div.style.height = `${height}px`;
    div.style.transform = `translate(-50%, -50%) rotate(${SNBT.asNumber(image.rotation, 0)}deg)`;
    div.textContent = shortId(image.image || "image");
    el.imagesLayer.appendChild(div);
  }

  function renderQuest(quest) {
    const node = document.createElement("div");
    const shape = quest.shape || state.selectedChapter.default_quest_shape || state.data?.default_quest_shape || "circle";
    node.className = `questNode ${shape}${quest.id === state.selectedQuestId ? " selected" : ""}`;
    const size = Math.max(0.75, SNBT.asNumber(quest.size, 1));
    node.style.left = `${toWorldX(quest.x)}px`;
    node.style.top = `${toWorldY(quest.y)}px`;
    node.style.width = `${Math.round(128 * size)}px`;
    node.style.minHeight = `${Math.round(74 * size)}px`;
    node.dataset.id = quest.id;
    node.innerHTML = '<span class="itemSwatch"></span><span class="questText"><span class="questTitle"></span><span class="questSubtitle"></span></span>';
    node.querySelector(".itemSwatch").style.background = colorFor(iconText(quest.icon || firstTaskItem(quest) || quest.title || quest.id));
    node.querySelector(".questTitle").textContent = quest.title || quest.subtitle || quest.id;
    node.querySelector(".questSubtitle").textContent = quest.subtitle || `${(quest.tasks || []).length} tasks / ${(quest.rewards || []).length} rewards`;
    node.addEventListener("pointerdown", beginQuestDrag);
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      state.selectedQuestId = quest.id;
      renderAll();
    });
    el.nodesLayer.appendChild(node);
  }

  function drawLink(from, to, hidden) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", toWorldX(from.x));
    line.setAttribute("y1", toWorldY(from.y));
    line.setAttribute("x2", toWorldX(to.x));
    line.setAttribute("y2", toWorldY(to.y));
    line.setAttribute("class", `linkLine${hidden ? " hiddenLine" : ""}`);
    el.links.appendChild(line);
  }

  function beginQuestDrag(event) {
    if (event.button !== 0) return;
    event.stopPropagation();
    const quest = selectedOrById(event.currentTarget.dataset.id);
    state.selectedQuestId = quest.id;
    const startX = event.clientX;
    const startY = event.clientY;
    const ox = SNBT.asNumber(quest.x, 0);
    const oy = SNBT.asNumber(quest.y, 0);
    event.currentTarget.setPointerCapture(event.pointerId);
    const move = (e) => {
      const dx = (e.clientX - startX) / state.zoom / GRID;
      const dy = (e.clientY - startY) / state.zoom / GRID;
      quest.x = SNBT.number(roundStep(ox + dx), "d");
      quest.y = SNBT.number(roundStep(oy + dy), "d");
      markDirty(state.selectedChapter);
      renderCanvas();
      renderInspector();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function beginPan(event) {
    if (event.button !== 0 || event.target !== el.viewport) return;
    el.viewport.classList.add("dragging");
    const startX = event.clientX;
    const startY = event.clientY;
    const ox = state.panX;
    const oy = state.panY;
    const move = (e) => {
      state.panX = ox + e.clientX - startX;
      state.panY = oy + e.clientY - startY;
      applyTransform();
    };
    const up = () => {
      el.viewport.classList.remove("dragging");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function renderInspector() {
    const chapter = state.selectedChapter;
    el.inspectorContent.textContent = "";
    if (!chapter) {
      el.inspectorContent.innerHTML = '<p class="empty">载入 `config/ftbquests/quests` 后选择章节或任务。</p>';
      return;
    }
    const quest = selectedQuest();
    el.inspectorContent.append(
      heading("章节"),
      field("文件", input(chapter.__path, null, true)),
      field("章节 ID", input(chapter.id, (v) => setValue(chapter, "id", v))),
      field("文件名", input(chapter.filename || chapter.__name, (v) => setValue(chapter, "filename", v))),
      field("标题", input(chapter.title || "", (v) => setValue(chapter, "title", v))),
      field("图标", input(iconText(chapter.icon || ""), (v) => setValue(chapter, "icon", v))),
      field("分组", select(chapter.group || "", state.groups.map((g) => [g.id, `${stripCodes(g.title || g.id)} (${g.id})`]), (v) => setValue(chapter, "group", v))),
      meta(`${(chapter.quests || []).length} 个任务，${(chapter.images || []).length} 个装饰图像，${(chapter.quest_links || []).length} 个跳转链接`)
    );
    if (!quest) return;
    el.inspectorContent.append(heading("任务"));
    const shapeOptions = ["", "circle", "square", "rsquare", "diamond", "hexagon", "octagon"].map((v) => [v, v || "默认"]);
    el.inspectorContent.append(
      field("任务 ID", input(quest.id, (v) => setQuestId(quest, v))),
      field("标题", input(quest.title || "", (v) => setValue(quest, "title", v))),
      field("副标题", input(quest.subtitle || "", (v) => setValue(quest, "subtitle", v))),
      field("图标", input(iconText(quest.icon || ""), (v) => setValue(quest, "icon", v))),
      row(
        field("X", input(SNBT.asNumber(quest.x, 0), (v) => setNumber(quest, "x", v, "d"), false, "number", "0.25")),
        field("Y", input(SNBT.asNumber(quest.y, 0), (v) => setNumber(quest, "y", v, "d"), false, "number", "0.25"))
      ),
      row(
        field("大小", input(SNBT.asNumber(quest.size, 1), (v) => setNumber(quest, "size", v, "d"), false, "number", "0.25")),
        field("形状", select(quest.shape || "", shapeOptions, (v) => setMaybe(quest, "shape", v)))
      ),
      field("依赖任务 ID（每行一个）", textarea((quest.dependencies || []).join("\n"), (v) => setArrayLines(quest, "dependencies", v))),
      field("描述（每行一段）", textarea((quest.description || []).join("\n"), (v) => setArrayLines(quest, "description", v))),
      field("任务条件 SNBT", textarea(SNBT.stringify(quest.tasks || []), (v) => setParsed(quest, "tasks", v))),
      field("奖励 SNBT", textarea(SNBT.stringify(quest.rewards || []), (v) => setParsed(quest, "rewards", v))),
      field("隐藏依赖线", checkbox(Boolean(quest.hide_dependency_lines), (v) => setMaybe(quest, "hide_dependency_lines", v))),
      meta(`任务：${(quest.tasks || []).map((t) => t.type || "unknown").join(", ") || "无"}；奖励：${(quest.rewards || []).map((r) => r.type || "unknown").join(", ") || "无"}`)
    );
  }

  function heading(text) {
    const div = document.createElement("div");
    div.className = "subhead";
    div.textContent = text;
    return div;
  }

  function meta(text) {
    const div = document.createElement("div");
    div.className = "inlineMeta";
    div.textContent = text;
    return div;
  }

  function row(a, b) {
    const div = document.createElement("div");
    div.className = "row";
    div.append(a, b);
    return div;
  }

  function field(labelText, control) {
    const wrap = document.createElement("div");
    wrap.className = "field";
    const label = document.createElement("label");
    label.textContent = labelText;
    wrap.append(label, control);
    return wrap;
  }

  function input(value, onChange, disabled, type, step) {
    const control = document.createElement("input");
    control.type = type || "text";
    if (step) control.step = step;
    control.value = value == null ? "" : value;
    control.disabled = Boolean(disabled);
    if (onChange) control.addEventListener("change", () => onChange(control.value));
    return control;
  }

  function textarea(value, onChange) {
    const control = document.createElement("textarea");
    control.value = value == null ? "" : value;
    control.addEventListener("change", () => onChange(control.value));
    return control;
  }

  function select(value, options, onChange) {
    const control = document.createElement("select");
    for (const [key, label] of options) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = label;
      control.appendChild(option);
    }
    control.value = value;
    control.addEventListener("change", () => onChange(control.value));
    return control;
  }

  function checkbox(value, onChange) {
    const control = document.createElement("input");
    control.type = "checkbox";
    control.checked = value;
    control.addEventListener("change", () => onChange(control.checked));
    return control;
  }

  function setValue(target, key, value) {
    if (value === "") delete target[key];
    else target[key] = value;
    afterEdit();
  }

  function setQuestId(quest, value) {
    const oldId = quest.id;
    if (!value || value === oldId) return;
    quest.id = value;
    for (const item of state.selectedChapter?.quests || []) {
      if (item.dependencies) item.dependencies = item.dependencies.map((id) => id === oldId ? value : id);
    }
    state.selectedQuestId = value;
    afterEdit();
  }

  function setMaybe(target, key, value) {
    if (value === "" || value === false) delete target[key];
    else target[key] = value;
    afterEdit();
  }

  function setNumber(target, key, value, suffix) {
    target[key] = SNBT.number(Number(value), suffix);
    afterEdit();
  }

  function setArrayLines(target, key, value) {
    const arr = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (arr.length) target[key] = arr;
    else delete target[key];
    afterEdit();
  }

  function setParsed(target, key, value) {
    try {
      target[key] = SNBT.parse(value);
      afterEdit();
    } catch (error) {
      setStatus(error.message, true);
    }
  }

  function afterEdit() {
    markDirty(state.selectedChapter);
    indexProject();
    renderAll();
    setStatus("已修改，记得保存");
  }

  function markDirty(chapter) {
    if (chapter?.__file) chapter.__file.dirty = true;
  }

  function addQuest() {
    const chapter = state.selectedChapter;
    if (!chapter) return;
    chapter.quests ||= [];
    const quest = {
      id: newId(),
      title: "新任务",
      subtitle: "",
      x: SNBT.number(0, "d"),
      y: SNBT.number(0, "d"),
      tasks: [{ id: newId(), type: "checkmark" }],
      rewards: []
    };
    chapter.quests.push(quest);
    state.selectedQuestId = quest.id;
    afterEdit();
    fitChapter();
  }

  function duplicateQuest() {
    const chapter = state.selectedChapter;
    const quest = selectedQuest();
    if (!chapter || !quest) return;
    const copy = SNBT.parse(SNBT.stringify(quest));
    copy.id = newId();
    copy.title = `${copy.title || "任务"} 副本`;
    copy.x = SNBT.number(SNBT.asNumber(copy.x, 0) + 1, "d");
    copy.y = SNBT.number(SNBT.asNumber(copy.y, 0) + 1, "d");
    for (const task of copy.tasks || []) task.id = newId();
    for (const reward of copy.rewards || []) reward.id = newId();
    chapter.quests.push(copy);
    state.selectedQuestId = copy.id;
    afterEdit();
  }

  function deleteQuest() {
    const chapter = state.selectedChapter;
    const quest = selectedQuest();
    if (!chapter || !quest) return;
    if (!confirm(`删除任务 ${quest.title || quest.id}？依赖它的任务不会自动删除。`)) return;
    chapter.quests = (chapter.quests || []).filter((q) => q !== quest);
    for (const q of chapter.quests) {
      if (q.dependencies) q.dependencies = q.dependencies.filter((id) => id !== quest.id);
    }
    state.selectedQuestId = null;
    afterEdit();
  }

  async function saveCurrent() {
    if (!state.selectedChapter?.__file) return;
    await saveFile(state.selectedChapter.__file);
  }

  async function saveAll() {
    const dirty = [...state.files.values()].filter((file) => file.dirty);
    for (const file of dirty) await saveFile(file);
    setStatus(`已保存 ${dirty.length} 个文件`);
  }

  async function saveFile(file) {
    file.text = SNBT.stringify(file.data);
    if (file.handle?.createWritable) {
      const writable = await file.handle.createWritable();
      await writable.write(file.text);
      await writable.close();
      file.dirty = false;
      setStatus(`已保存 ${file.path}`);
    } else {
      download(file.path.split("/").pop(), file.text);
      file.dirty = false;
      setStatus(`已下载 ${file.path}`);
    }
    updateButtons();
  }

  function downloadCurrent() {
    const file = state.selectedChapter?.__file;
    if (!file) return;
    download(file.path.split("/").pop(), SNBT.stringify(file.data));
  }

  function download(name, text) {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }

  function fitChapter() {
    const chapter = state.selectedChapter;
    if (!chapter || !(chapter.quests || []).length) return;
    const xs = chapter.quests.map((q) => toWorldX(q.x));
    const ys = chapter.quests.map((q) => toWorldY(q.y));
    const minX = Math.min(...xs) - 160;
    const maxX = Math.max(...xs) + 160;
    const minY = Math.min(...ys) - 120;
    const maxY = Math.max(...ys) + 120;
    const vw = el.viewport.clientWidth;
    const vh = el.viewport.clientHeight;
    const zoom = Math.min(1.4, Math.max(0.35, Math.min(vw / (maxX - minX), vh / (maxY - minY))));
    state.zoom = zoom;
    state.panX = (vw - (minX + maxX) * zoom) / 2;
    state.panY = (vh - (minY + maxY) * zoom) / 2;
    el.zoomRange.value = Math.round(zoom * 100);
    applyTransform();
  }

  function setZoom(value, syncRange = true) {
    state.zoom = Math.min(2.2, Math.max(0.35, value));
    if (syncRange) el.zoomRange.value = Math.round(state.zoom * 100);
    applyTransform();
  }

  function applyTransform() {
    el.world.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  }

  function updateButtons() {
    const hasChapter = Boolean(state.selectedChapter);
    const hasQuest = Boolean(selectedQuest());
    el.saveCurrentBtn.disabled = !hasChapter;
    el.saveAllBtn.disabled = ![...state.files.values()].some((file) => file.dirty);
    el.downloadCurrentBtn.disabled = !hasChapter;
    el.addQuestBtn.disabled = !hasChapter;
    el.duplicateQuestBtn.disabled = !hasQuest;
    el.deleteQuestBtn.disabled = !hasQuest;
  }

  function selectedQuest() {
    return selectedOrById(state.selectedQuestId);
  }

  function selectedOrById(id) {
    return (state.selectedChapter?.quests || []).find((quest) => quest.id === id) || null;
  }

  function toWorldX(value) {
    return CENTER + SNBT.asNumber(value, 0) * GRID;
  }

  function toWorldY(value) {
    return CENTER + SNBT.asNumber(value, 0) * GRID;
  }

  function roundStep(value) {
    return Math.round(value * 4) / 4;
  }

  function firstTaskItem(quest) {
    const task = (quest.tasks || []).find((entry) => entry.item);
    return task?.item;
  }

  function iconText(value) {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (value.id) return value.id;
    if (value.tag?.Icon) return value.tag.Icon;
    return JSON.stringify(value);
  }

  function shortId(value) {
    return String(value).split("/").pop().replace(/\.(png|jpg|jpeg)$/i, "");
  }

  function stripCodes(value) {
    return String(value).replace(/&[0-9a-fklmnor]/gi, "");
  }

  function colorFor(value) {
    const text = iconText(value);
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    const hue = hash % 360;
    return `hsl(${hue} 48% 42%)`;
  }

  function newId() {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  }

  function setStatus(message, error) {
    el.status.textContent = message;
    el.status.style.color = error ? "var(--warn)" : "var(--muted)";
  }
})();
