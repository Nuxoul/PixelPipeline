/**
 * Multi-tab file manager: each open .vfx.json tab owns an independent GraphStore
 * (with isolated 50-step Undo/Redo history) and tracks its own dirty/saving status.
 */

export class TabManager {
  constructor({ createStore, onChange = () => {} }) {
    this.createStore = createStore;
    this.onChange = onChange;
    this.tabs = [];
    this.activePath = null;
  }

  get activeTab() {
    return this.tabs.find(t => t.path === this.activePath) || this.tabs[0] || null;
  }

  getTab(relPath) {
    return this.tabs.find(t => t.path === relPath) || null;
  }

  openTab(relPath, fileObj) {
    const existing = this.getTab(relPath);
    if (existing) {
      this.activePath = existing.path;
      this.onChange("switch", existing);
      return existing;
    }
    const store = this.createStore(fileObj);
    const tab = {
      path: relPath,
      store,
      dirty: false,
      saving: false,
      error: null
    };
    this.tabs.push(tab);
    this.activePath = relPath;
    this.onChange("open", tab);
    return tab;
  }

  switchTab(relPath) {
    const tab = this.getTab(relPath);
    if (!tab) return null;
    this.activePath = tab.path;
    this.onChange("switch", tab);
    return tab;
  }

  markDirty(relPath, dirty = true) {
    const tab = this.getTab(relPath);
    if (!tab) return;
    if (tab.dirty !== dirty) {
      tab.dirty = dirty;
      this.onChange("meta", tab);
    }
  }

  setSaveState(relPath, status, errorMsg = null) {
    const tab = this.getTab(relPath);
    if (!tab) return;
    tab.saving = status === "saving";
    if (status === "saved") {
      tab.dirty = false;
      tab.error = null;
    } else if (status === "error") {
      tab.error = errorMsg;
    }
    this.onChange("meta", tab);
  }

  renamePath(oldPath, newPath, updatedFile = null) {
    const tab = this.getTab(oldPath);
    if (!tab) return;
    tab.path = newPath;
    if (updatedFile) {
      tab.store.file.category = updatedFile.category;
      tab.store.file.pipeline = updatedFile.pipeline;
      tab.store.file.anchor = updatedFile.anchor;
      tab.store.file.playback = updatedFile.playback;
      tab.store.file.name = updatedFile.name;
    }
    if (this.activePath === oldPath) this.activePath = newPath;
    this.onChange("meta", tab);
  }

  closeTab(relPath, force = false) {
    const idx = this.tabs.findIndex(t => t.path === relPath);
    if (idx < 0) return true;
    const tab = this.tabs[idx];
    if (tab.dirty && !force) {
      const ok = window.confirm(`「${tab.store.file.name}」有未保存的修改，确定关闭标签页吗？`);
      if (!ok) return false;
    }
    this.tabs.splice(idx, 1);
    if (this.activePath === relPath) {
      const next = this.tabs[idx] || this.tabs[idx - 1] || null;
      this.activePath = next ? next.path : null;
    }
    this.onChange("close", this.activeTab);
    return true;
  }
}
