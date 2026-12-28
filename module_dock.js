/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_dock.js 2026-12-28 18:05:04 Bleakwind Exp $                 |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_dock.js.                                     |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const DOCK_ICON_SIZE_STEPS = [16, 24, 32, 48, 64, 96, 128];
const DOCK_ICON_SIZE_DEFAULT = 48;

const DOCK_HOT_ZONE_HEIGHT = 3;
const DOCK_HOT_ZONE_DELAY = 3000;
const DOCK_HOT_ZONE_SPEED = 800;

const DOCK_LABEL_HIDE_DELAY = 200;
const DOCK_LABEL_FADE_IN = 150;
const DOCK_LABEL_FADE_OUT = 120;
const DOCK_LABEL_EDGE_GAP = 6;

const DOCK_SIZE_EDGE_GAP = 7;
const DOCK_ICON_MAX_DOTS = 5;

const DOCK_DOT_SIZE = 4;
const DOCK_DOT_GAP = 3;
const DOCK_DOT_BOTTOM_OFFSET = 6;

const DOCK_HIDE_DELAY_MS = 500;
const DOCK_REFRESH_DEBOUNCE_DELAY = 250;
const DOCK_MINIMIZE_ALL_DELAY = 250;
const DOCK_SHIFT_MINIMIZE_DELAY = 150;
const DOCK_DRAG_TIMEOUT_MS = 5000;

const MENU_OPEN_THUMB_MAX = 5;
const MENU_OPEN_THUMB_WIDTH = 128;
const MENU_OPEN_THUMB_HEIGHT = 72;
const MENU_OPEN_THUMB_PADDING = 10;

const MENU_OPEN_CLOSEBTN_SIZE = 20;
const MENU_OPEN_LABEL_HEIGHT = 20;
const MENU_OPEN_EMPTY_HEIGHT = 10;

const MENU_CONTENT_PADDING_B = 10;
const MENU_CONTENT_ITEM_GAP = 10;
const MENU_CONTENT_ITEM_PADDING = 10;

const TRASH_SCHEME = 'trash://';

const normalizeAppId = (id) => (id || '').toLowerCase().replace(/\.desktop$/, '');

export class ModuleDock {

    constructor(settings) {
        this._settings = settings;
        this._shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });

        this._dockBox = null;
        this._alignXConstraint = null;
        this._iconActors = new Map();
        this._appInfoMonitorId = null;
        this._favoritesChangedId = null;
        this._shellAppStateId = null;
        this._windowsChangedId = null;
        this._wmDestroyId = null;
        this._activeWorkspaceChangedId = null;
        this._monitorsChangedId = null;
        this._mousePollId = null;
        this._dockEnterId = null;
        this._dockLeaveId = null;
        this._dockWidthChangedId = null;

        this._layoutIdleId = 0;
        this._inputRegionIdleId = 0;
        this._updateIconGeometriesIdleId = 0;
        this._iconGeometryUpdates = null;
        this._iconGeometryBatchId = 0;

        this._refreshDockIdleId = 0;
        this._refreshPendingAfterDrag = false;

        this._hideTimeoutId = null;
        this._visible = false;

        this._lastY = 0;
        this._lastTime = 0;
        this._recentVelocities = [];
        this._isAtBottom = false;
        this._bottomStartX = 0;
        this._hotZoneEnterTime = 0;

        this._settingsShowEnableChangedId = null;
        this._settingsIconSizeChangedId = null;
        this._settingsBgColorChangedId = null;
        this._settingsBgOpacityChangedId = null;

        this._windowCycleCursor = new Map();
        this._shiftClickPending = new Map();
        this._shiftClickCursor = new Map();
        this._shiftMinimizeTimeoutId = 0;

        this._menu = null;
        this._menuManager = null;
        this._menuIsEmpty = false;

        this._menuWindowSignals = new Map();
        this._menuSavedBottom = null;
        this._menuSavedX = null;

        this._dragState = 'idle';
        this._dragTimeoutId = 0;
        this._dragOriginalActor = null;
        this._dragSpace = null;

        this._inOverview = false;

        this._labelActor = null;
        this._labelShowTimeoutId = 0;
        this._labelHideTimeoutId = 0;
        this._labelTargetItem = null;
        this._labelText = '';
        this._showing = false;

        this._hoveredItem = null;
        this._hoveredText = '';

        this._trashBox = null;
        this._trashIcon = null;
        this._trashMenu = null;
        this._trashMenuManager = null;

        this._iconSize = DOCK_ICON_SIZE_DEFAULT;
        this._buttonSize = 0;
        this._itemSize = 0;
        this._dockHeight = 0;
        this._updateSizes();

        this._thumbWidth = MENU_OPEN_THUMB_WIDTH;
        this._thumbHeight = MENU_OPEN_THUMB_HEIGHT;
        this._thumbPadding = MENU_OPEN_THUMB_PADDING;
        this._thumbWrapWidth = this._thumbWidth + this._thumbPadding * 2;
        this._thumbWrapHeight = this._thumbHeight + this._thumbPadding * 2;
    }

    enable() {
        if (!this._shellSettings) {
            this._shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });
        }
        if (!this._settings.get_boolean('dock-show-enable')) {
            return;
        }

        this._menuManager = new PopupMenu.PopupMenuManager(this);
        this._trashMenuManager = new PopupMenu.PopupMenuManager(this);
        this._createDock();
        this._connectMonitor();
        this._connectMousePoll();

        this._settingsShowEnableChangedId = this._settings.connect('changed::dock-show-enable', () => {
            if (this._settings.get_boolean('dock-show-enable')) {
                if (!this._dockBox) {
                    this._createDock();
                    this._connectMonitor();
                    this._connectMousePoll();
                    this._rebuildIcons();
                    GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                        this._syncDockVisibility();
                        this._scheduleUpdateIconGeometries();
                        return GLib.SOURCE_REMOVE;
                    });
                }
            } else {
                this._destroyDock();
                this._disconnectMonitor();
                this._disconnectMousePoll();
            }
        });

        this._settingsIconSizeChangedId = this._settings.connect('changed::dock-icon-size', () => {
            this._updateSizes();
            if (this._dockBox) {
                this._rebuildIcons();
            }
        });
        this._settingsBgColorChangedId = this._settings.connect('changed::dock-background-color', () => {
            this._applyDockBackground();
        });
        this._settingsBgOpacityChangedId = this._settings.connect('changed::dock-background-opacity', () => {
            this._applyDockBackground();
        });

        this._rebuildIcons();

        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._syncDockVisibility();
            this._scheduleUpdateIconGeometries();
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._settingsShowEnableChangedId) {
            this._settings.disconnect(this._settingsShowEnableChangedId);
            this._settingsShowEnableChangedId = null;
        }
        if (this._settingsIconSizeChangedId) {
            this._settings.disconnect(this._settingsIconSizeChangedId);
            this._settingsIconSizeChangedId = null;
        }
        if (this._settingsBgColorChangedId) {
            this._settings.disconnect(this._settingsBgColorChangedId);
            this._settingsBgColorChangedId = null;
        }
        if (this._settingsBgOpacityChangedId) {
            this._settings.disconnect(this._settingsBgOpacityChangedId);
            this._settingsBgOpacityChangedId = null;
        }
        this._destroyDock();
        this._disconnectMonitor();
        this._disconnectMousePoll();
        this._shiftClickCursor.clear();
        this._shiftClickPending.clear();
        this._windowCycleCursor.clear();
        this._recentVelocities = [];
        this._menuManager = null;
        this._trashMenuManager = null;
        this._settings = null;
    }

    _refreshInputRegion() {
        if (!this._dockBox) {
            return;
        }
        if (this._dragState !== 'idle') {
            return;
        }
        // LayoutManager caches input region across translation changes,
        // so hide() + show() invalidates it
        this._dockBox.hide();
        if (this._inputRegionIdleId) {
            GLib.Source.remove(this._inputRegionIdleId);
        }
        this._inputRegionIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._inputRegionIdleId = 0;
            if (this._dockBox) {
                this._dockBox.show();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _startDragTimeout() {
        this._cancelDragTimeout();
        this._dragTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DOCK_DRAG_TIMEOUT_MS, () => {
            this._dragTimeoutId = 0;
            if (this._dragState !== 'idle') {
                this._endDrag();
                this._flushPendingRefreshAfterDrag();
                this._scheduleHide();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelDragTimeout() {
        if (this._dragTimeoutId) {
            GLib.Source.remove(this._dragTimeoutId);
            this._dragTimeoutId = 0;
        }
    }

    _getActiveWorkspace() {
        return global.workspace_manager.get_active_workspace();
    }

    _isWindowOnActiveWorkspace(win) {
        if (win.is_on_all_workspaces()) {
            return true;
        }
        const activeWorkspace = this._getActiveWorkspace();
        return win.get_workspace() === activeWorkspace;
    }

    _getWindowAppId(win) {
        if (!win) {
            return null;
        }
        const app = Shell.WindowTracker.get_default().get_window_app(win);
        return app ? app.get_id() : null;
    }

    _isAppFocused(appId) {
        const fw = global.display.focus_window;
        if (!fw) {
            return false;
        }
        return this._getWindowAppId(fw) === appId;
    }

    _getLastActiveWindow(appId) {
        const tabs = global.display.get_tab_list(Meta.TabList.NORMAL, null);
        for (const w of tabs) {
            if (this._getWindowAppId(w) === appId) {
                return w;
            }
        }
        return null;
    }

    _collectAppWindows(appId) {
        const tracker = Shell.WindowTracker.get_default();
        const result = [];
        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (win.get_window_type() !== Meta.WindowType.NORMAL) {
                continue;
            }
            if (win.is_skip_taskbar()) {
                continue;
            }
            const winApp = tracker.get_window_app(win);
            if (!winApp || winApp.get_id() !== appId) {
                continue;
            }
            result.push(win);
        }
        return result;
    }

    _getAppWindowsAllWorkspacesOrdered(app) {
        const appId = app.get_id();
        const wm = global.workspace_manager;
        const nWorkspaces = Math.max(1, wm.get_n_workspaces());
        const activeIndex = wm.get_active_workspace().index();

        const buckets = Array.from({ length: nWorkspaces }, () => []);

        for (const win of this._collectAppWindows(appId)) {
            let wsIndex = activeIndex;
            if (!win.is_on_all_workspaces()) {
                const ws = win.get_workspace();
                if (ws) {
                    wsIndex = ws.index();
                }
            }
            if (wsIndex < 0 || wsIndex >= nWorkspaces) {
                wsIndex = activeIndex;
            }
            buckets[wsIndex].push(win);
        }

        const sortBySeq = (a, b) => a.get_stable_sequence() - b.get_stable_sequence();

        const result = [];
        for (let k = 0; k < nWorkspaces; k++) {
            const idx = (activeIndex + k) % nWorkspaces;
            const bucket = buckets[idx];
            if (bucket.length > 0) {
                bucket.sort(sortBySeq);
                for (const w of bucket) {
                    result.push(w);
                }
            }
        }
        return result;
    }

    _ensureLabelActor() {
        if (this._labelActor) {
            return this._labelActor;
        }
        this._labelActor = new St.Label({
            style_class: 'dash-label visual-tweak-dock-label',
            opacity: 0,
            visible: false,
            reactive: false,
        });
        Main.uiGroup.add_child(this._labelActor);
        return this._labelActor;
    }

    _showLabelFor(itemBox, text) {
        if (!itemBox || !text) {
            return;
        }
        this._hoveredItem = itemBox;
        this._hoveredText = text;

        if (this._labelTargetItem === itemBox && this._labelActor?.visible) {
            this._cancelLabelHide();
            return;
        }

        if (this._showing) {
            this._labelActor?.remove_all_transitions();
            this._showing = false;
        }

        this._labelTargetItem = itemBox;
        this._labelText = text;

        this._cancelLabelHide();
        this._cancelLabelShow();

        this._doShowLabel();
    }

    _doShowLabel() {
        if (!this._labelTargetItem || !this._labelText) {
            return;
        }
        if (this._showing) {
            return;
        }

        const label = this._ensureLabelActor();
        label.set_text(this._labelText);

        label.opacity = 0;
        label.visible = true;

        this._positionLabel();

        this._showing = true;

        label.remove_all_transitions();
        label.ease({
            opacity: 255,
            duration: DOCK_LABEL_FADE_IN,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: () => {
                this._showing = false;
            },
        });
    }

    _hideLabel() {
        this._cancelLabelShow();
        this._cancelLabelHide();

        this._showing = false;

        if (!this._labelActor || !this._labelActor.visible) {
            this._labelTargetItem = null;
            this._labelText = '';
            return;
        }

        const label = this._labelActor;
        label.remove_all_transitions();
        label.ease({
            opacity: 0,
            duration: DOCK_LABEL_FADE_OUT,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                if (label.opacity === 0) {
                    label.visible = false;
                }
            },
        });

        this._labelTargetItem = null;
        this._labelText = '';
    }

    _positionLabel() {
        if (!this._labelActor || !this._labelTargetItem) {
            return;
        }

        const label = this._labelActor;
        const item = this._labelTargetItem;

        if (!item.get_stage()) {
            return;
        }

        label.ensure_style();

        const [minW, natW] = label.get_preferred_width(-1);
        const [minH, natH] = label.get_preferred_height(-1);
        const labelW = Math.max(minW, natW, 1);
        const labelH = Math.max(minH, natH, 1);

        const [itemX, itemY] = item.get_transformed_position();
        const [itemW, itemH] = item.get_transformed_size();

        if (!itemW || !itemH) {
            return;
        }

        const monitor = Main.layoutManager.findMonitorForActor(item);
        const labelX = Math.round(itemX + (itemW - labelW) / 2);
        const labelY = Math.round(itemY - labelH - DOCK_LABEL_EDGE_GAP);

        const minX = monitor.x + 4;
        const maxX = monitor.x + monitor.width - labelW - 4;
        const clampedX = Math.min(Math.max(labelX, minX), maxX);

        label.set_position(clampedX, labelY);
    }

    _cancelLabelShow() {
        if (this._labelShowTimeoutId) {
            GLib.Source.remove(this._labelShowTimeoutId);
            this._labelShowTimeoutId = 0;
            this._showing = false;
        }
    }

    _cancelLabelHide() {
        if (this._labelHideTimeoutId) {
            GLib.Source.remove(this._labelHideTimeoutId);
            this._labelHideTimeoutId = 0;
        }
    }

    _scheduleLabelHide() {
        this._cancelLabelShow();
        this._cancelLabelHide();
        this._labelHideTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, DOCK_LABEL_HIDE_DELAY, () => {
                this._labelHideTimeoutId = 0;
                this._hideLabel();
                return GLib.SOURCE_REMOVE;
            });
    }

    _destroyLabel() {
        this._cancelLabelShow();
        this._cancelLabelHide();
        this._showing = false;
        if (this._labelActor) {
            this._labelActor.destroy();
            this._labelActor = null;
        }
        this._labelTargetItem = null;
        this._labelText = '';
        this._hoveredItem = null;
        this._hoveredText = '';
    }

    _restoreHoveredLabel() {
        if (this._showing) {
            return;
        }
        if (this._hoveredItem && this._hoveredText) {
            this._showLabelFor(this._hoveredItem, this._hoveredText);
        }
    }

    _scheduleUpdateIconGeometries() {
        if (this._updateIconGeometriesIdleId) {
            return;
        }
        this._updateIconGeometriesIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._updateIconGeometriesIdleId = 0;
            if (!this._dockBox) {
                return GLib.SOURCE_REMOVE;
            }
            this._collectIconGeometryUpdates();
            return GLib.SOURCE_REMOVE;
        });
    }

    _collectIconGeometryUpdates() {
        if (!this._dockBox) {
            return;
        }

        const monitor = Main.layoutManager.primaryMonitor;
        const shownY = monitor.y + monitor.height - this._dockHeight - DOCK_SIZE_EDGE_GAP;

        const tracker = Shell.WindowTracker.get_default();
        const appSystem = Shell.AppSystem.get_default();

        const updates = [];

        for (const [appId, item] of this._iconActors) {
            let iconActor = item;
            for (const c of item.get_children()) {
                if ((c.style_class || '') === 'dock-bar-appbtn') {
                    iconActor = c;
                    break;
                }
            }

            let [x, y] = iconActor.get_transformed_position();
            const [w, h] = iconActor.get_transformed_size();
            if (!w || !h) {
                continue;
            }

            const [, dockY] = this._dockBox.get_transformed_position();
            if (Math.abs(dockY - shownY) > 1) {
                // dock not at shown position yet;
                // adjust so minimize animations target the right spot
                y = shownY + (y - dockY);
            }

            const rect = new Mtk.Rectangle({
                x: Math.round(x),
                y: Math.round(y),
                width: Math.round(w),
                height: Math.round(h),
            });

            const app = appSystem.lookup_app(appId);
            if (!app) {
                continue;
            }
            for (const actor of global.get_window_actors()) {
                const win = actor.meta_window;
                if (win.get_window_type() !== Meta.WindowType.NORMAL) {
                    continue;
                }
                if (win.is_skip_taskbar()) {
                    continue;
                }
                if (!this._isWindowOnActiveWorkspace(win)) {
                    continue;
                }
                const winApp = tracker.get_window_app(win);
                if (winApp && winApp.get_id() === appId) {
                    updates.push({ win, rect });
                }
            }
        }

        this._iconGeometryUpdates = updates;
        this._scheduleIconGeometryBatch();
    }

    _scheduleIconGeometryBatch() {
        if (this._iconGeometryBatchId) {
            return;
        }
        if (!this._iconGeometryUpdates || this._iconGeometryUpdates.length === 0) {
            return;
        }
        this._iconGeometryBatchId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._iconGeometryBatchId = 0;
            if (!this._iconGeometryUpdates || this._iconGeometryUpdates.length === 0) {
                return GLib.SOURCE_REMOVE;
            }
            const updates = this._iconGeometryUpdates;
            this._iconGeometryUpdates = [];
            for (const entry of updates) {
                entry.win.set_icon_geometry(entry.rect);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    onOverviewShowing() {
        this._hideLabel();
        this._closeTrashMenu();
        this._inOverview = true;
        this._cancelHide();

        if (!this._dockBox) {
            return;
        }

        this._visible = true;
        this._showing = false;
        this._dockBox.remove_all_transitions();
        this._dockBox.translation_y = 0;
        this._dockBox.opacity = 255;
        this._dockBox.reactive = false;

        this._refreshInputRegion();
        this._connectMousePoll();
        this._alignToOverviewDash();
    }

    onOverviewHidden() {
        this._inOverview = false;

        if (!this._dockBox) {
            return;
        }

        this._dockBox.reactive = true;
        this._connectMousePoll();

        const covered = this._isDockAreaCovered();
        if (!covered) {
            this._cancelHide();
            if (!this._visible) {
                this._showDock();
            } else if (Math.abs(this._dockBox.translation_y) > 0.5) {
                this._dockBox.translation_y = 0;
                this._refreshInputRegion();
                this._scheduleLayout();
            }
            this._restoreHoveredLabel();
            return;
        }

        const [x, y] = global.get_pointer();
        if (this._isPointerInDock(x, y, true, true) || this._isMenuOpen() || this._isTrashMenuOpen()) {
            this._cancelHide();
            this._visible = true;
            this._dockBox.translation_y = 0;
            this._refreshInputRegion();
            this._scheduleLayout();
            this._restoreHoveredLabel();
            return;
        }

        this._scheduleHide();
        this._scheduleLayout();
    }

    _alignToOverviewDash() {
        if (!this._dockBox) {
            return;
        }
        if (!Main.layoutManager.primaryMonitor) {
            return;
        }

        this._syncDockPosition();
        this._dockBox.translation_y = 0;
        this._dockBox.queue_relayout();

        if (this._labelActor?.visible) {
            this._positionLabel();
        }

        this._scheduleUpdateIconGeometries();
    }

    _syncDockPosition() {
        if (!this._dockBox) {
            return;
        }
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) {
            return;
        }

        const y = monitor.y + monitor.height - this._dockHeight - DOCK_SIZE_EDGE_GAP;
        this._dockBox.set_height(this._dockHeight);
        this._dockBox.set_y(y);
    }

    _createDock() {
        if (this._dockBox) {
            return;
        }

        this._dockBox = new St.BoxLayout({
            name: 'visual-tweak-dock-bar',
            style_class: 'visual-tweak-dock-bar',
            reactive: true,
            track_hover: true,
            visible: true,
            x_expand: false,
            y_expand: false,
        });

        this._dragSpace = new DockDragSpace(this);
        this._dockBox._delegate = this._dragSpace;

        Main.layoutManager.addChrome(this._dockBox, {
            affectsInputRegion: true,
            affectsStruts: false,
            trackFullscreen: true,
        });

        this._syncDockPosition();

        this._dockBox.translation_y = this._dockHeight + DOCK_SIZE_EDGE_GAP;
        this._visible = false;
        this._dockBox.reactive = false;

        // keep the dock centered without manual set_x on every width change
        this._alignXConstraint = new Clutter.AlignConstraint({
            source: global.stage,
            align_axis: Clutter.AlignAxis.X_AXIS,
            factor: 0.5,
        });
        this._dockBox.add_constraint(this._alignXConstraint);

        this._dockEnterId = this._dockBox.connect('enter-event', () => {
            this._cancelHide();
            return Clutter.EVENT_PROPAGATE;
        });
        this._dockLeaveId = this._dockBox.connect('leave-event', () => {
            this._scheduleLabelHide();
            if (this._isMenuOpen() || this._isTrashMenuOpen()) {
                return Clutter.EVENT_PROPAGATE;
            }
            if (this._inOverview) {
                return Clutter.EVENT_PROPAGATE;
            }
            if (!this._isDockAreaCovered()) {
                this._cancelHide();
                this._visible = true;
                if (Math.abs(this._dockBox.translation_y) > 0.5) {
                    this._dockBox.remove_all_transitions();
                    this._dockBox.translation_y = 0;
                    this._refreshInputRegion();
                    this._scheduleLayout();
                }
                return Clutter.EVENT_PROPAGATE;
            }
            this._scheduleHide();
            return Clutter.EVENT_PROPAGATE;
        });

        this._dockWidthChangedId = this._dockBox.connect('notify::width', () => {
            this._dockBox.queue_relayout();
        });

        this._ensureLabelActor();
        this._applyDockBackground();

        this._refreshInputRegion();
        this._scheduleLayout();
    }

    _isMenuOpen() {
        return !!(this._menu && this._menu.isOpen);
    }

    _isTrashMenuOpen() {
        return !!(this._trashMenu && this._trashMenu.isOpen);
    }

    _closeTrashMenu() {
        if (!this._trashMenu) {
            return;
        }
        if (this._trashMenu.isOpen) {
            this._trashMenu.close(BoxPointer.PopupAnimation.NONE);
        }
        if (this._trashMenuManager) {
            this._trashMenuManager.removeMenu(this._trashMenu);
        }
        this._trashMenu.destroy();
        this._trashMenu = null;
    }

    _restoreMenuBottomPos() {
        if (!this._menu || !this._menu.actor || this._menuSavedBottom === null) {
            return;
        }
        const h = this._menu.actor.height;
        const x = this._menuSavedX !== null ? this._menuSavedX : this._menu.actor.x;
        this._menu.actor.set_position(x, this._menuSavedBottom - h);
    }

    _recordMenuPos() {
        if (this._menu && this._menu.actor) {
            this._menuSavedX = this._menu.actor.x;
            this._menuSavedBottom = this._menu.actor.y + this._menu.actor.height;
        }
    }

    _closeWindowAndKeepMenu(win) {
        this._recordMenuPos();
        win.delete(global.get_current_time());
    }

    _onWindowItemUnmanaged(win, item, appInfo, sourceActor, wasThumbnail) {
        item.reactive = false;
        item.hide();
        this._restoreMenuBottomPos();
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._rebuildMenuWindowItems(appInfo, sourceActor, wasThumbnail);
            this._restoreMenuBottomPos();
            return GLib.SOURCE_REMOVE;
        });
    }

    _appendAppMenuTail(menu, appInfo, app, windows) {
        const newWindowItem = new PopupMenu.PopupMenuItem(_('New Window'));
        newWindowItem.add_style_class_name('dock-menu-item');
        newWindowItem.connect('activate', () => this._launchNewApp(appInfo));
        menu.addMenuItem(newWindowItem);

        const isFavorite = this._isFavorite(appInfo.get_id());
        const pinItem = new PopupMenu.PopupMenuItem(isFavorite ? _('Unpin') : _('Pin'));
        pinItem.add_style_class_name('dock-menu-item');
        pinItem.connect('activate', () => this._toggleFavorite(appInfo));
        menu.addMenuItem(pinItem);

        if (app && windows.length > 0) {
            menu.addMenuItem(this._createMenuSeparator());

            const quitItem = new PopupMenu.PopupMenuItem(_('Quit'));
            quitItem.add_style_class_name('dock-menu-item');
            quitItem.connect('activate', () => this._quitApp(appInfo));
            menu.addMenuItem(quitItem);
        }
    }

    _rebuildMenuWindowItems(appInfo, sourceActor, wasThumbnail) {
        if (!this._menu || !this._menu.isOpen) {
            return;
        }

        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        const windows = app ? this._getAppWindows(app) : [];
        const nowThumbnail = windows.length > 0 && windows.length <= MENU_OPEN_THUMB_MAX;
        const nowEmpty = windows.length === 0;

        const needRebuild = nowEmpty ? !this._menuIsEmpty : (nowThumbnail !== wasThumbnail);
        if (!needRebuild) {
            return;
        }

        this._clearMenuWindowSignals();
        this._menu.removeAll();

        if (windows.length > 0) {
            const useThumbnails = windows.length <= MENU_OPEN_THUMB_MAX;
            for (const w of windows) {
                const wi = useThumbnails
                    ? this._createThumbnailWindowItem(w, appInfo, sourceActor)
                    : this._createTextWindowItem(w, appInfo, sourceActor);
                this._menu.addMenuItem(wi);
            }
            this._menu.addMenuItem(this._createMenuSeparator(MENU_CONTENT_PADDING_B));
            this._menuIsEmpty = false;
        } else {
            this._menu.addMenuItem(this._createEmptyTextRow());
            this._menu.addMenuItem(this._createMenuSeparator());
            this._menuIsEmpty = true;
        }

        this._appendAppMenuTail(this._menu, appInfo, app, windows);
    }

    _resolveDragAppId(source) {
        if (!source) {
            return null;
        }
        if (source._appInfo && typeof source._appInfo.get_id === 'function') {
            return source._appInfo.get_id();
        }
        const id = this._getAppIdForActor(source);
        if (id) {
            return id;
        }
        return source._itemBox ? this._getAppIdForActor(source._itemBox) : null;
    }

    _getPointerXInDockLocal() {
        const [px] = global.get_pointer();
        const [dockStageX] = this._dockBox.get_transformed_position();
        return px - dockStageX;
    }

    _handleDragOver(source, actor, x, y, time) {
        const appId = this._resolveDragAppId(source);
        const [px, py] = global.get_pointer();
        const inDock = this._isPointerInDock(px, py);

        if (!appId) {
            return DND.DragMotionResult.CONTINUE;
        }
        if (!this._isFavorite(appId)) {
            return DND.DragMotionResult.CONTINUE;
        }
        if (!inDock) {
            return DND.DragMotionResult.CONTINUE;
        }

        this._dragState = 'active';
        this._hideLabel();

        const originalActor = this._iconActors.get(appId);
        if (originalActor && originalActor !== this._dragOriginalActor) {
            originalActor.set_opacity(128);
            this._dragOriginalActor = originalActor;
        }

        const ghostCenterX = this._getGhostCenterXInDockLocal(actor);
        this._updateDragPosition(appId, this._getPointerXInDockLocal(), ghostCenterX);
        return DND.DragMotionResult.MOVE_DROP;
    }

    _acceptDrop(source, actor, x, y, time) {
        if (this._dragState === 'dropping') {
            this._endDrag();
            return false;
        }
        this._dragState = 'dropping';
        this._cancelDragTimeout();

        if (this._dragOriginalActor) {
            this._dragOriginalActor.set_opacity(255);
            this._dragOriginalActor = null;
        }

        const appId = this._resolveDragAppId(source);
        if (!appId) {
            this._endDrag();
            return false;
        }
        if (!this._isFavorite(appId)) {
            this._endDrag();
            return false;
        }

        const [px, py] = global.get_pointer();
        const inDock = this._isPointerInDock(px, py);

        if (!inDock) {
            this._endDrag();
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                if (this._dockBox) {
                    this._refreshDockItems();
                }
                return GLib.SOURCE_REMOVE;
            });
            return false;
        }

        const ghostCenterX = this._getGhostCenterXInDockLocal(actor);
        const beforeId = this._computeBeforeIdFromLayout(appId, ghostCenterX);
        this._saveOrderBefore(appId, beforeId);
        this._endDrag();
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (this._dockBox) {
                this._refreshDockItems();
            }
            return GLib.SOURCE_REMOVE;
        });
        return true;
    }

    _updateDragPosition(appId, mouseX, ghostCenterX) {
        const draggingActor = this._iconActors.get(appId);
        if (!draggingActor) {
            return;
        }

        const children = this._dockBox.get_children();
        const dragPhysIdx = children.indexOf(draggingActor);
        if (dragPhysIdx < 0) {
            return;
        }

        const [dockStageX] = this._dockBox.get_transformed_position();
        // fall back to pointer X when the ghost icon position is unavailable
        const centerX = Number.isFinite(ghostCenterX) ? ghostCenterX : mouseX;

        const items = [];
        for (const child of children) {
            if (!this._isFavoriteActor(child) || child === draggingActor) {
                continue;
            }
            const id = this._getAppIdForActor(child);
            if (!id) {
                continue;
            }
            const [cx] = child.get_transformed_position();
            const [cw] = child.get_transformed_size();
            const left = cx - dockStageX;
            items.push({ actor: child, appId: id, left, right: left + cw, center: left + cw / 2 });
        }
        items.sort((a, b) => a.left - b.left);

        let targetIndex;
        if (items.length === 0) {
            targetIndex = children.indexOf(draggingActor);
        } else {
            let insertBefore = null;
            for (const it of items) {
                if (centerX < it.center) {
                    insertBefore = it.actor;
                    break;
                }
            }
            if (insertBefore) {
                targetIndex = children.indexOf(insertBefore);
            } else {
                targetIndex = children.indexOf(items[items.length - 1].actor) + 1;
            }
        }

        const currentIdx = children.indexOf(draggingActor);
        if (currentIdx !== targetIndex && targetIndex >= 0) {
            const insertIdx = targetIndex > currentIdx ? targetIndex - 1 : targetIndex;
            this._dockBox.set_child_at_index(draggingActor, insertIdx);
        }
    }

    _computeBeforeIdFromLayout(excludeAppId, ghostCenterX) {
        const [dockStageX] = this._dockBox.get_transformed_position();
        const children = this._dockBox.get_children();

        const [px] = global.get_pointer();
        const dragCenter = Number.isFinite(ghostCenterX) ? ghostCenterX : (px - dockStageX);

        const items = [];
        for (const child of children) {
            if (!this._isFavoriteActor(child)) {
                continue;
            }
            const id = this._getAppIdForActor(child);
            if (!id || id === excludeAppId) {
                continue;
            }
            const [cx] = child.get_transformed_position();
            const [cw] = child.get_transformed_size();
            const left = cx - dockStageX;
            items.push({ appId: id, left, right: left + cw, center: left + cw / 2 });
        }
        items.sort((a, b) => a.left - b.left);

        for (const it of items) {
            if (dragCenter < it.center) {
                return it.appId;
            }
        }
        return null;
    }

    _getGhostCenterXInDockLocal(actor) {
        if (!actor) {
            return NaN;
        }
        const [gx] = actor.get_transformed_position();
        const [gw] = actor.get_transformed_size();
        if (gw <= 0) {
            return NaN;
        }
        const [dockStageX] = this._dockBox.get_transformed_position();
        return gx + gw / 2 - dockStageX;
    }

    _saveOrderBefore(appId, beforeId) {
        const favoriteIds = this._getFavoriteIds();
        const target = normalizeAppId(appId);

        // keep the original casing of the stored id; normalize only for comparison
        let removeIndex = -1;
        let actualId = appId;
        for (let i = 0; i < favoriteIds.length; i++) {
            if (normalizeAppId(favoriteIds[i]) === target) {
                actualId = favoriteIds[i];
                removeIndex = i;
                break;
            }
        }
        if (removeIndex === -1) {
            return;
        }

        favoriteIds.splice(removeIndex, 1);
        let finalIdx;
        if (beforeId === null) {
            finalIdx = favoriteIds.length;
        } else {
            const beforeNorm = normalizeAppId(beforeId);
            finalIdx = favoriteIds.findIndex(id => normalizeAppId(id) === beforeNorm);
            if (finalIdx === -1) {
                finalIdx = favoriteIds.length;
            }
        }
        favoriteIds.splice(finalIdx, 0, actualId);

        // AppFavorites has no reorder API, so write the favorite-apps key directly
        if (this._shellSettings) {
            this._shellSettings.set_strv('favorite-apps', favoriteIds);
        }
    }

    _getAppIdForActor(actor) {
        for (const [id, item] of this._iconActors) {
            if (item === actor) {
                return id;
            }
        }
        return null;
    }

    _endDrag() {
        this._dragState = 'idle';
        this._cancelDragTimeout();
        if (this._dragOriginalActor) {
            this._dragOriginalActor.set_opacity(255);
            this._dragOriginalActor = null;
        }
    }

    _flushPendingRefreshAfterDrag() {
        if (!this._refreshPendingAfterDrag) {
            return;
        }
        this._refreshPendingAfterDrag = false;
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (this._dockBox) {
                this._refreshDockItems();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _scheduleLayout() {
        if (this._layoutIdleId) {
            return;
        }
        this._layoutIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._layoutIdleId = 0;
            this._layoutDock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _layoutDock() {
        if (!this._dockBox) {
            return;
        }

        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) {
            return;
        }

        if (this._inOverview) {
            this._syncDockPosition();
            this._dockBox.translation_y = 0;
            this._dockBox.queue_relayout();
            if (this._labelActor?.visible && !this._showing) {
                this._positionLabel();
            }
            this._scheduleUpdateIconGeometries();
            return;
        }

        this._syncDockPosition();

        const newTy = this._visible ? 0 : (this._dockHeight + DOCK_SIZE_EDGE_GAP);
        if (Math.abs(this._dockBox.translation_y - newTy) > 0.5) {
            this._dockBox.translation_y = newTy;
            this._refreshInputRegion();
        }
        this._dockBox.queue_relayout();

        if (this._labelActor?.visible && !this._showing) {
            this._positionLabel();
        }

        this._scheduleUpdateIconGeometries();
    }

    _connectMonitor() {
        if (!this._appInfoMonitorId) {
            this._appInfoMonitorId = Gio.AppInfoMonitor.get().connect('changed', () => {
                this._scheduleRefreshDockItems();
            });
        }
        if (!this._favoritesChangedId) {
            this._favoritesChangedId = AppFavorites.getAppFavorites().connect('changed', () => {
                this._rebuildIcons();
            });
        }
        if (!this._shellAppStateId) {
            this._shellAppStateId = Shell.AppSystem.get_default().connect('app-state-changed', () => {
                this._scheduleRefreshDockItems();
            });
        }
        if (!this._windowsChangedId) {
            this._windowsChangedId = global.display.connect('window-created', () => {
                this._scheduleRefreshDockItems();
                this._syncDockVisibility();
                this._scheduleUpdateIconGeometries();
            });
        }
        if (!this._wmDestroyId) {
            this._wmDestroyId = global.window_manager.connect('kill-window-effects', () => {
                this._scheduleRefreshDockItems();
                this._syncDockVisibility();
                this._scheduleUpdateIconGeometries();
            });
        }
        if (!this._activeWorkspaceChangedId) {
            this._activeWorkspaceChangedId = global.workspace_manager.connect('active-workspace-changed', () => {
                this._windowCycleCursor.clear();
                this._syncDockVisibility();
                this._scheduleRefreshDockItems();
            });
        }
        if (!this._monitorsChangedId) {
            this._monitorsChangedId = Main.layoutManager.connect('monitors-changed', () => {
                this._syncDockPosition();
                this._scheduleLayout();
                this._scheduleUpdateIconGeometries();
            });
        }
    }

    _disconnectMonitor() {
        if (this._appInfoMonitorId) {
            Gio.AppInfoMonitor.get().disconnect(this._appInfoMonitorId);
            this._appInfoMonitorId = null;
        }
        if (this._favoritesChangedId) {
            AppFavorites.getAppFavorites().disconnect(this._favoritesChangedId);
            this._favoritesChangedId = null;
        }
        if (this._shellAppStateId) {
            Shell.AppSystem.get_default().disconnect(this._shellAppStateId);
            this._shellAppStateId = null;
        }
        if (this._windowsChangedId) {
            global.display.disconnect(this._windowsChangedId);
            this._windowsChangedId = null;
        }
        if (this._wmDestroyId) {
            global.window_manager.disconnect(this._wmDestroyId);
            this._wmDestroyId = null;
        }
        if (this._activeWorkspaceChangedId) {
            global.workspace_manager.disconnect(this._activeWorkspaceChangedId);
            this._activeWorkspaceChangedId = null;
        }
        if (this._monitorsChangedId) {
            Main.layoutManager.disconnect(this._monitorsChangedId);
            this._monitorsChangedId = null;
        }
    }

    _scheduleRefreshDockItems() {
        if (this._refreshDockIdleId) {
            return;
        }
        this._refreshDockIdleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DOCK_REFRESH_DEBOUNCE_DELAY, () => {
            this._refreshDockIdleId = 0;
            if (!this._settings) {
                return GLib.SOURCE_REMOVE;
            }
            this._refreshDockItems();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelRefreshDockItems() {
        if (this._refreshDockIdleId) {
            GLib.Source.remove(this._refreshDockIdleId);
            this._refreshDockIdleId = 0;
        }
    }

    _connectMousePoll() {
        if (this._mousePollId) {
            return;
        }
        const [, initY] = global.get_pointer();
        this._lastY = initY;
        this._lastTime = GLib.get_monotonic_time();
        this._mousePollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            return this._mousePollTick();
        });
    }

    _isDockAreaCovered() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) {
            return false;
        }

        const dockTop = monitor.y + monitor.height - this._dockHeight - DOCK_SIZE_EDGE_GAP;
        const dockBottom = monitor.y + monitor.height;
        const dockLeft = monitor.x;
        const dockRight = monitor.x + monitor.width;

        const activeWorkspace = this._getActiveWorkspace();

        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (win.get_window_type() !== Meta.WindowType.NORMAL) {
                continue;
            }
            if (win.is_skip_taskbar()) {
                continue;
            }
            if (win.minimized) {
                continue;
            }
            if (!win.is_on_all_workspaces()) {
                const winWs = win.get_workspace();
                if (winWs && winWs !== activeWorkspace) {
                    continue;
                }
            }

            const frame = win.get_frame_rect();
            if (frame.width <= 0 || frame.height <= 0) {
                continue;
            }

            const overlapX = Math.min(frame.x + frame.width, dockRight) - Math.max(frame.x, dockLeft);
            const overlapY = Math.min(frame.y + frame.height, dockBottom) - Math.max(frame.y, dockTop);
            if (overlapX > 0 && overlapY > 0) {
                return true;
            }
        }

        return false;
    }

    _syncDockVisibility() {
        if (!this._dockBox || !this._settings) {
            return;
        }
        if (this._inOverview) {
            return;
        }
        if (!this._settings.get_boolean('dock-show-enable')) {
            return;
        }
        if (!Main.layoutManager.primaryMonitor) {
            return;
        }

        const covered = this._isDockAreaCovered();

        if (!covered) {
            this._cancelHide();
            if (!this._visible) {
                this._showDock();
            } else {
                this._dockBox.reactive = true;
                if (Math.abs(this._dockBox.translation_y) > 0.5) {
                    this._dockBox.remove_all_transitions();
                    this._dockBox.translation_y = 0;
                    this._refreshInputRegion();
                    this._scheduleLayout();
                }
            }
        } else {
            const [x, y] = global.get_pointer();
            if (!this._isPointerInDock(x, y, true, true) &&
                !this._isMenuOpen() && !this._isTrashMenuOpen() &&
                this._dragState === 'idle') {
                this._scheduleHide();
            }
        }
    }

    _mousePollTick() {
        if (!this._settings) {
            this._mousePollId = null;
            return GLib.SOURCE_REMOVE;
        }
        if (!this._dockBox) {
            return GLib.SOURCE_CONTINUE;
        }

        if (this._inOverview) {
            return GLib.SOURCE_CONTINUE;
        }

        if (Main.overview.visible || !this._settings.get_boolean('dock-show-enable')) {
            return GLib.SOURCE_CONTINUE;
        }
        if (this._isMenuOpen() || this._isTrashMenuOpen()) {
            this._cancelHide();
            return GLib.SOURCE_CONTINUE;
        }

        this._syncDockVisibility();

        const [x, y] = global.get_pointer();
        const monitor = Main.layoutManager.primaryMonitor;

        const now = GLib.get_monotonic_time();
        const deltaY = y - this._lastY;
        const deltaTime = (now - this._lastTime) / 1000000.0;
        let velocity = 0;
        if (deltaTime > 0 && deltaY > 0) {
            velocity = deltaY / deltaTime;
        }
        this._lastY = y;
        this._lastTime = now;

        this._recentVelocities.push(velocity);
        if (this._recentVelocities.length > 3) {
            this._recentVelocities.shift();
        }
        const peakVelocity = Math.max(...this._recentVelocities);

        const inHotZone = y >= monitor.y + monitor.height - DOCK_HOT_ZONE_HEIGHT;
        const inDockArea = this._isPointerInDock(x, y, true, true);
        const horizontalTriggerDist = monitor.width / 10;

        // three ways to reveal: dwell in the hot zone, a fast downward flick,
        // or landing on the bottom edge and moving horizontally far enough
        if (inDockArea) {
            this._cancelHide();
            this._isAtBottom = false;
            this._hotZoneEnterTime = 0;
        } else if (inHotZone && !this._visible) {
            if (this._hotZoneEnterTime === 0) {
                this._hotZoneEnterTime = now;
            } else if ((now - this._hotZoneEnterTime) / 1000 >= DOCK_HOT_ZONE_DELAY) {
                this._showDock();
                this._isAtBottom = false;
                this._hotZoneEnterTime = 0;
                return GLib.SOURCE_CONTINUE;
            }

            if (peakVelocity > DOCK_HOT_ZONE_SPEED) {
                this._showDock();
                this._isAtBottom = false;
                this._hotZoneEnterTime = 0;
            } else {
                if (!this._isAtBottom) {
                    this._isAtBottom = true;
                    this._bottomStartX = x;
                } else if (Math.abs(x - this._bottomStartX) >= horizontalTriggerDist) {
                    this._showDock();
                    this._isAtBottom = false;
                    this._hotZoneEnterTime = 0;
                }
            }
        }

        return GLib.SOURCE_CONTINUE;
    }

    _disconnectMousePoll() {
        if (this._mousePollId) {
            GLib.Source.remove(this._mousePollId);
            this._mousePollId = null;
        }
    }

    // hit test for the dock; hotArea widens to the full-width bottom strip, menus includes open context menus
    _isPointerInDock(x, y, hotArea = false, menus = false) {
        if (this._dockBox) {
            if (hotArea && this._visible) {
                const [, by] = this._dockBox.get_transformed_position();
                const monitor = Main.layoutManager.findMonitorForActor(this._dockBox);
                if (monitor) {
                    const topY = by;
                    const bottomY = monitor.y + monitor.height;
                    const leftX = monitor.x;
                    const rightX = monitor.x + monitor.width;
                    if (x >= leftX && x <= rightX && y >= topY && y <= bottomY) {
                        return true;
                    }
                }
            } else {
                const [bx, by] = this._dockBox.get_transformed_position();
                const [bw, bh] = this._dockBox.get_transformed_size();
                if (x >= bx && x <= bx + bw && y >= by && y <= by + bh) {
                    return true;
                }
            }
        }

        if (menus) {
            for (const menu of [this._menu, this._trashMenu]) {
                if (menu && menu.actor) {
                    const [mx, my] = menu.actor.get_transformed_position();
                    const [mw, mh] = menu.actor.get_transformed_size();
                    if (mw > 0 && mh > 0 &&
                        x >= mx && x <= mx + mw && y >= my && y <= my + mh) {
                        return true;
                    }
                }
            }
        }

        return false;
    }

    _scheduleHide() {
        if (this._inOverview) {
            return;
        }
        if (this._isMenuOpen() || this._isTrashMenuOpen()) {
            return;
        }
        if (!this._visible || this._hideTimeoutId || this._dragState !== 'idle') {
            return;
        }
        if (!this._isDockAreaCovered()) {
            return;
        }
        this._hideTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DOCK_HIDE_DELAY_MS, () => {
            this._hideTimeoutId = null;
            if (this._inOverview) {
                return GLib.SOURCE_REMOVE;
            }
            if (this._isMenuOpen() || this._isTrashMenuOpen()) {
                return GLib.SOURCE_REMOVE;
            }
            const [x, y] = global.get_pointer();
            if (this._isPointerInDock(x, y, true, true) || this._dragState !== 'idle') {
                return GLib.SOURCE_REMOVE;
            }
            if (!this._isDockAreaCovered()) {
                return GLib.SOURCE_REMOVE;
            }
            this._hideDock();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHide() {
        if (this._hideTimeoutId) {
            GLib.Source.remove(this._hideTimeoutId);
            this._hideTimeoutId = null;
        }
    }

    _showDock() {
        if (!this._dockBox || this._visible) {
            return;
        }

        this._hideLabel();

        // base y may have been reset by LayoutManager while hidden;
        // resync before showing
        this._syncDockPosition();

        this._visible = true;
        this._dockBox.reactive = true;

        this._dockBox.remove_all_transitions();
        this._dockBox.translation_y = 0;
        this._dockBox.queue_relayout();
        this._refreshInputRegion();

        // dock stays hidden until input-region refresh idle runs;
        // defer geometry so minimize animations don't target hidden coords
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            if (this._dockBox) {
                this._scheduleUpdateIconGeometries();
            }
            return GLib.SOURCE_REMOVE;
        });

        this._scheduleLayout();
        this._restoreHoveredLabel();
    }

    _hideDock() {
        this._cancelHide();
        this._hideLabel();
        this._closeTrashMenu();
        if (!this._dockBox || !this._visible) {
            return;
        }
        if (this._isMenuOpen()) {
            return;
        }
        if (this._inOverview) {
            return;
        }
        if (this._dragState !== 'idle') {
            return;
        }
        if (!this._isDockAreaCovered()) {
            return;
        }

        this._visible = false;
        this._dockBox.reactive = false;

        const endTy = this._dockHeight + DOCK_SIZE_EDGE_GAP;

        this._dockBox.remove_all_transitions();
        this._dockBox.translation_y = endTy;
        this._dockBox.queue_relayout();
        this._refreshInputRegion();

        this._scheduleLayout();
        this._scheduleUpdateIconGeometries();
        this._connectMousePoll();
    }

    _createRunSeparator() {
        return new St.Widget({
            style_class: 'dock-bar-separator dock-bar-separator-run',
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
    }

    _getRunSeparator() {
        for (const c of this._dockBox.get_children()) {
            if (c.has_style_class_name('dock-bar-separator-run')) {
                return c;
            }
        }
        return null;
    }

    _getUnpinnedRunningApps(favoriteIds) {
        const result = [];
        for (const app of Shell.AppSystem.get_default().get_running()) {
            const appId = app.get_id();
            if (favoriteIds.has(appId)) {
                continue;
            }
            const info = app.get_app_info() ?? Gio.DesktopAppInfo.new(appId);
            if (info) {
                result.push(info);
            }
        }
        return result;
    }

    _rebuildIcons() {
        if (!this._dockBox) {
            return;
        }

        this._hideLabel();
        this._endDrag();
        this._closeTrashMenu();

        for (const child of [...this._dockBox.get_children()]) {
            child.destroy();
        }
        this._iconActors.clear();

        const showAppsBtn = this._createShowAppsButton();
        this._dockBox.add_child(showAppsBtn);

        const sep = new St.Widget({ style_class: 'dock-bar-separator', y_expand: true, x_align: Clutter.ActorAlign.CENTER });
        this._dockBox.add_child(sep);

        const favorites = this._collectFavorites();
        const favoriteIds = new Set(favorites.map(info => info.get_id()));
        for (const appInfo of favorites) {
            const item = this._createDockItem(appInfo);
            this._dockBox.add_child(item);
            this._iconActors.set(appInfo.get_id(), item);
        }

        this._dockBox.add_child(this._createTrashSeparator());
        this._trashBox = this._createTrashItem();
        this._dockBox.add_child(this._trashBox);

        const unpinnedRunning = this._getUnpinnedRunningApps(favoriteIds);

        if (unpinnedRunning.length > 0) {
            this._dockBox.add_child(this._createRunSeparator());
        }

        for (const info of unpinnedRunning) {
            const item = this._createDockItem(info);
            this._dockBox.add_child(item);
            this._iconActors.set(info.get_id(), item);
        }

        this._scheduleLayout();
        this._scheduleUpdateIconGeometries();
        this._refreshInputRegion();
    }

    _refreshDockItems() {
        if (!this._dockBox) {
            return;
        }
        if (this._isMenuOpen() || this._isTrashMenuOpen()) {
            return;
        }
        if (this._dragState !== 'idle') {
            this._refreshPendingAfterDrag = true;
            return;
        }

        const favorites = this._collectFavorites();
        const favoriteIds = new Set(favorites.map(info => info.get_id()));
        const runningIds = new Set(
            Shell.AppSystem.get_default().get_running().map(a => normalizeAppId(a.get_id()))
        );

        let changed = false;

        for (const [appId, itemBox] of [...this._iconActors]) {
            const isRunning = runningIds.has(normalizeAppId(appId));
            const isFavorite = favoriteIds.has(appId);

            if (!isRunning && !isFavorite) {
                this._iconActors.delete(appId);
                itemBox.destroy();
                changed = true;
                continue;
            }

            this._refreshDockItem(appId, itemBox);
        }

        const unpinnedRunning = this._getUnpinnedRunningApps(favoriteIds);

        const runSep = this._getRunSeparator();
        if (unpinnedRunning.length > 0 && !runSep) {
            this._dockBox.add_child(this._createRunSeparator());
            changed = true;
        } else if (unpinnedRunning.length === 0 && runSep) {
            runSep.destroy();
            changed = true;
        }

        for (const info of unpinnedRunning) {
            const appId = info.get_id();
            if (this._iconActors.has(appId)) {
                continue;
            }
            const item = this._createDockItem(info);
            this._dockBox.add_child(item);
            this._iconActors.set(appId, item);
            changed = true;
        }

        this._refreshTrashIcon();

        this._scheduleUpdateIconGeometries();

        if (!changed) {
            return;
        }

        this._scheduleLayout();
        this._refreshInputRegion();
    }

    _refreshDockItem(appId, itemBox) {
        const app = Shell.AppSystem.get_default().lookup_app(appId);
        const windows = app ? this._getAppWindows(app) : [];

        let dotBox = null;
        let button = null;
        for (const c of itemBox.get_children()) {
            const cls = c.style_class || '';
            if (cls === 'dock-bar-dotbox') {
                dotBox = c;
            }
            if (cls === 'dock-bar-appbtn') {
                button = c;
            }
        }

        if (dotBox) {
            for (const dot of [...dotBox.get_children()]) {
                dot.destroy();
            }
            const numDots = Math.min(windows.length, DOCK_ICON_MAX_DOTS);
            for (let i = 0; i < numDots; i++) {
                dotBox.add_child(new St.Widget({ style_class: 'dock-bar-dotlist', y_align: Clutter.ActorAlign.CENTER }));
            }
            const dotWidth = numDots > 0 ? (numDots * DOCK_DOT_SIZE + (numDots - 1) * DOCK_DOT_GAP) : 0;
            const dotX = Math.floor((this._itemSize - dotWidth) / 2);
            dotBox.set_position(dotX, this._itemSize - DOCK_DOT_BOTTOM_OFFSET);
            dotBox.set_width(dotWidth > 0 ? dotWidth : 1);
            dotBox.set_height(DOCK_DOT_SIZE);
        }

        if (button) {
            if (windows.length === 0 && !this._isFavorite(appId)) {
                button.set_opacity(128);
            } else {
                button.set_opacity(255);
            }
        }
    }

    _createShowAppsButton() {
        const button = new St.Button({
            style_class: 'dock-bar-sabtn', reactive: true, track_hover: true, can_focus: true,
        });
        const icon = new St.Icon({ icon_name: 'view-app-grid-symbolic', icon_size: Math.max(1, this._iconSize - 10), style_class: 'dock-bar-saico' });
        button.set_child(icon);
        button.set_size(this._itemSize, this._itemSize);

        button.connect('clicked', () => {
            if (Main.overview.visible) {
                Main.overview.hide();
            } else {
                Main.overview.showApps();
            }
        });

        const label = _('Show Apps');
        button.connect('enter-event', () => {
            if (this._dragState !== 'idle') {
                return Clutter.EVENT_PROPAGATE;
            }
            this._showLabelFor(button, label);
            return Clutter.EVENT_PROPAGATE;
        });
        button.connect('leave-event', () => {
            this._scheduleLabelHide();
            return Clutter.EVENT_PROPAGATE;
        });
        button.connect('button-press-event', () => {
            this._hideLabel();
            return Clutter.EVENT_PROPAGATE;
        });

        return button;
    }

    _createTrashSeparator() {
        return new St.Widget({
            style_class: 'dock-bar-separator dock-bar-separator-trash',
            y_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });
    }

    _createTrashItem() {
        const itemSize = this._itemSize;

        const itemBox = new St.Widget({
            style_class: 'dock-bar-itembox', reactive: true, track_hover: true,
            width: itemSize, height: itemSize, y_align: Clutter.ActorAlign.CENTER,
        });

        const button = new St.Button({
            style_class: 'dock-bar-appbtn', reactive: false, can_focus: false,
        });

        const gicon = this._getTrashGIcon();
        const icon = new St.Icon({ gicon: gicon, icon_size: this._iconSize, style_class: 'dock-bar-appico' });
        button.set_child(icon);
        button.set_size(itemSize, itemSize);
        this._trashIcon = icon;

        itemBox.connect('enter-event', () => {
            if (this._dragState !== 'idle') {
                return Clutter.EVENT_PROPAGATE;
            }
            this._showLabelFor(itemBox, _('Trash'));
            return Clutter.EVENT_PROPAGATE;
        });
        itemBox.connect('leave-event', () => {
            this._scheduleLabelHide();
            return Clutter.EVENT_PROPAGATE;
        });

        itemBox.connect('button-press-event', (actor, event) => {
            const btn = event.get_button();
            if (btn !== 1 && btn !== 3) {
                return Clutter.EVENT_PROPAGATE;
            }
            this._hideLabel();
            return Clutter.EVENT_PROPAGATE;
        });

        itemBox.connect('button-release-event', (actor, event) => {
            const btn = event.get_button();
            if (btn === 3) {
                this._showTrashContextMenu(itemBox);
                return Clutter.EVENT_STOP;
            }
            if (btn !== 1) {
                return Clutter.EVENT_PROPAGATE;
            }
            if (Main.overview.visible) {
                Main.overview.hide();
            }
            Gio.AppInfo.launch_default_for_uri(
                TRASH_SCHEME,
                global.create_app_launch_context(0, -1)
            );
            return Clutter.EVENT_STOP;
        });

        itemBox.add_child(button);
        return itemBox;
    }

    _showTrashContextMenu(sourceActor) {
        this._hideLabel();
        this._closeTrashMenu();

        const menu = new PopupMenu.PopupMenu(sourceActor, 0.5, St.Side.BOTTOM);
        menu.actor.add_style_class_name('visual-tweak-dock-menu');
        Main.uiGroup.add_child(menu.actor);
        this._trashMenuManager.addMenu(menu);

        const isEmpty = this._isTrashEmpty();
        const emptyItem = new PopupMenu.PopupMenuItem(_('Empty Trash'));
        emptyItem.add_style_class_name('dock-menu-item');
        emptyItem.set_style('margin-top: 10px;');
        emptyItem.setSensitive(!isEmpty);
        if (!isEmpty) {
            emptyItem.connect('activate', () => {
                this._emptyTrash();
            });
        }
        menu.addMenuItem(emptyItem);

        menu.connect('open-state-changed', (popupMenu, isOpen) => {
            if (!isOpen) {
                this._trashMenuManager.removeMenu(popupMenu);
                popupMenu.destroy();
                if (this._trashMenu === popupMenu) {
                    this._trashMenu = null;
                }
            }
        });

        menu.open(BoxPointer.PopupAnimation.FULL);

        this._trashMenu = menu;
    }

    _enumerateTrash() {
        const files = [];
        try {
            const trashFile = Gio.File.new_for_uri(TRASH_SCHEME);
            const enumerator = trashFile.enumerate_children(
                'standard::name,standard::type',
                Gio.FileQueryInfoFlags.NONE,
                null
            );
            if (enumerator) {
                let info;
                while ((info = enumerator.next_file(null)) !== null) {
                    files.push(trashFile.get_child(info.get_name()));
                }
                enumerator.close(null);
            }
        } catch (e) {
            logError(e, 'visual-tweak: enumerate trash failed');
        }
        return files;
    }

    _isTrashEmpty() {
        return this._enumerateTrash().length === 0;
    }

    _emptyTrash() {
        for (const f of this._enumerateTrash()) {
            try {
                f.delete(null);
            } catch (e) {
                logError(e, 'visual-tweak: delete trash file failed');
            }
        }
        this._refreshTrashIcon();
    }

    _getTrashGIcon() {
        const isEmpty = this._enumerateTrash().length === 0;
        if (isEmpty) {
            return new Gio.ThemedIcon({ names: ['user-trash', 'user-trash-symbolic'] });
        }
        return new Gio.ThemedIcon({ names: ['user-trash-full', 'user-trash-full-symbolic'] });
    }

    _refreshTrashIcon() {
        if (!this._trashIcon) {
            return;
        }
        this._trashIcon.gicon = this._getTrashGIcon();
    }

    _createDockItem(appInfo) {
        const itemSize = this._itemSize;

        const itemBox = new St.Widget({
            style_class: 'dock-bar-itembox', reactive: true, track_hover: true,
            width: itemSize, height: itemSize, y_align: Clutter.ActorAlign.CENTER,
        });

        const button = new St.Button({
            style_class: 'dock-bar-appbtn', reactive: false, can_focus: false,
        });

        const gicon = appInfo.get_icon() ?? new Gio.ThemedIcon({ name: 'application-x-executable' });
        const icon = new St.Icon({ gicon: gicon, icon_size: this._iconSize, style_class: 'dock-bar-appico' });
        button.set_child(icon);
        button.set_size(itemSize, itemSize);

        const isFavorite = this._isFavorite(appInfo.get_id());
        if (isFavorite) {
            const agent = new DockDragAgent(this, itemBox, appInfo);
            itemBox._delegate = agent;
            // restoreOnSuccess keeps the source actor visible after a drop
            itemBox._draggable = DND.makeDraggable(itemBox, {
                restoreOnSuccess: true,
            });
            // drag-end fires on success, cancel, and timeout alike;
            // restore source actor opacity here in case acceptDrop is never reached
            itemBox._draggable.connect('drag-end', () => {
                this._endDrag();
                this._flushPendingRefreshAfterDrag();
            });
        } else {
            itemBox._delegate = null;
            itemBox._draggable = null;
        }

        const appName = appInfo.get_name();
        itemBox.connect('enter-event', () => {
            if (this._dragState !== 'idle') {
                return Clutter.EVENT_PROPAGATE;
            }
            this._showLabelFor(itemBox, appName);
            return Clutter.EVENT_PROPAGATE;
        });
        itemBox.connect('leave-event', () => {
            this._scheduleLabelHide();
            return Clutter.EVENT_PROPAGATE;
        });

        let isPressing = false;
        let pressButton = 0;
        itemBox.connect('button-press-event', (actor, event) => {
            const btn = event.get_button();
            if (btn !== 1 && btn !== 2 && btn !== 3) {
                return Clutter.EVENT_PROPAGATE;
            }
            this._hideLabel();
            isPressing = true;
            pressButton = btn;
            return Clutter.EVENT_PROPAGATE;
        });

        itemBox.connect('button-release-event', (actor, event) => {
            const wasPressing = isPressing;
            const pressedBtn = pressButton;
            isPressing = false; pressButton = 0;
            const buttonNumber = event.get_button();

            if (this._dragState !== 'idle') {
                return Clutter.EVENT_STOP;
            }
            if (!wasPressing || buttonNumber !== pressedBtn) {
                return Clutter.EVENT_PROPAGATE;
            }

            if (buttonNumber === 3) {
                this._showContextMenu(appInfo, itemBox);
                return Clutter.EVENT_STOP;
            }
            if (buttonNumber === 2) {
                if (Main.overview.visible) {
                    Main.overview.hide();
                }
                const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
                if (app) {
                    app.open_new_window(-1);
                } else {
                    this._launchNewApp(appInfo);
                }
                return Clutter.EVENT_STOP;
            }
            if (buttonNumber !== 1) {
                return Clutter.EVENT_PROPAGATE;
            }

            const state = event.get_state();
            const isShift = (state & Clutter.ModifierType.SHIFT_MASK) !== 0;
            if (isShift) {
                this._handleShiftClick(appInfo);
            } else {
                this._cancelShiftClick();
                if (Main.overview.visible) {
                    Main.overview.hide();
                }
                this._launchApp(appInfo);
            }
            return Clutter.EVENT_STOP;
        });

        let windowCount = 0;
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (app) {
            windowCount = this._getAppWindows(app).length;
        }
        const numDots = Math.min(windowCount, DOCK_ICON_MAX_DOTS);
        const dotBox = new St.BoxLayout({ style_class: 'dock-bar-dotbox', reactive: false });
        for (let i = 0; i < numDots; i++) {
            dotBox.add_child(new St.Widget({ style_class: 'dock-bar-dotlist', y_align: Clutter.ActorAlign.CENTER }));
        }
        const dotWidth = numDots > 0 ? (numDots * DOCK_DOT_SIZE + (numDots - 1) * DOCK_DOT_GAP) : 0;
        const dotX = Math.floor((itemSize - dotWidth) / 2);
        dotBox.set_position(dotX, itemSize - DOCK_DOT_BOTTOM_OFFSET);
        dotBox.set_width(dotWidth > 0 ? dotWidth : 1);
        dotBox.set_height(DOCK_DOT_SIZE);
        dotBox.set_z_position(1);

        itemBox.add_child(button);
        itemBox.add_child(dotBox);
        return itemBox;
    }

    _isFavoriteActor(actor) {
        const id = this._getAppIdForActor(actor);
        return id !== null && this._isFavorite(id);
    }

    _collectFavorites() {
        const result = [];
        const favoriteIds = this._getFavoriteIds();
        for (const id of favoriteIds) {
            const app = Shell.AppSystem.get_default().lookup_app(id);
            if (app) {
                const info = app.get_app_info() ?? Gio.DesktopAppInfo.new(id);
                if (info) {
                    result.push(info);
                }
            }
        }
        return result;
    }

    _getAppWindows(app) {
        const windows = this._collectAppWindows(app.get_id());
        windows.sort((a, b) => a.get_stable_sequence() - b.get_stable_sequence());
        return windows;
    }

    _createMenuSeparator(topMargin = 4) {
        const sep = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });
        sep.set_style(`padding: 0; margin: ${topMargin}px 0 4px 0; min-height: 1px;`);
        sep.x_expand = true;
        const line = new St.Widget({
            style_class: 'dock-menu-separator-line',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        line.set_height(1);
        sep.add_child(line);
        return sep;
    }

    _createEmptyTextRow() {
        const emptyLabelWidth = MENU_OPEN_THUMB_WIDTH + 40;

        const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, can_focus: false });
        item.add_style_class_name('dock-menu-winlist');
        item.set_style(
            `background-color: transparent; ` +
            `height: ${MENU_OPEN_EMPTY_HEIGHT}px; ` +
            `padding: 0; margin: 0; margin-top: ${MENU_CONTENT_ITEM_GAP}px;`
        );

        item.x_expand = false;
        item.x_align = Clutter.ActorAlign.START;

        const hbox = new St.BoxLayout({
            vertical: false,
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
            height: MENU_OPEN_EMPTY_HEIGHT,
            style: `background-color: transparent; height: ${MENU_OPEN_EMPTY_HEIGHT}px; padding: 0;`,
        });

        const label = new St.Label({
            text: '',
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            height: MENU_OPEN_EMPTY_HEIGHT,
            style: `background-color: transparent; height: ${MENU_OPEN_EMPTY_HEIGHT}px; font-size: 0.85em; ` +
                `min-width: ${emptyLabelWidth}px; max-width: ${emptyLabelWidth}px;`,
        });
        label.set_width(emptyLabelWidth);
        label.set_height(MENU_OPEN_EMPTY_HEIGHT);
        label.y_expand = true;
        if (label.clutter_text) {
            label.clutter_text.y_align = Clutter.ActorAlign.CENTER;
            label.clutter_text.y_expand = true;
        }

        hbox.add_child(label);
        item.add_child(hbox);

        const innerChildren = item.get_children();
        for (const ic of innerChildren) {
            if (ic instanceof St.Bin) {
                ic.set_style('background-color: transparent;');
                ic.x_expand = false;
                ic.x_align = Clutter.ActorAlign.START;
            }
        }

        return item;
    }

    _showContextMenu(appInfo, sourceActor) {
        this._hideLabel();

        this._clearMenuWindowSignals();

        if (this._menu) {
            this._menu.destroy();
            this._menu = null;
        }
        this._menuIsEmpty = false;

        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        const windows = app ? this._getAppWindows(app) : [];

        const realSource = sourceActor.get_stage() ? sourceActor : this._dockBox;

        const menu = new PopupMenu.PopupMenu(realSource, 0.5, St.Side.BOTTOM);
        menu.actor.add_style_class_name('visual-tweak-dock-menu');
        Main.uiGroup.add_child(menu.actor);
        this._menuManager.addMenu(menu);

        if (windows.length > 0) {
            const useThumbnails = windows.length <= MENU_OPEN_THUMB_MAX;
            for (const win of windows) {
                const item = useThumbnails
                    ? this._createThumbnailWindowItem(win, appInfo, sourceActor)
                    : this._createTextWindowItem(win, appInfo, sourceActor);
                menu.addMenuItem(item);
            }
            menu.addMenuItem(this._createMenuSeparator(MENU_CONTENT_PADDING_B));
            this._menuIsEmpty = false;
        } else {
            menu.addMenuItem(this._createEmptyTextRow());
            menu.addMenuItem(this._createMenuSeparator());
            this._menuIsEmpty = true;
        }

        this._appendAppMenuTail(menu, appInfo, app, windows);

        menu.connect('open-state-changed', (popupMenu, isOpen) => {
            if (!isOpen) {
                this._clearMenuWindowSignals();
                this._menuManager.removeMenu(popupMenu);
                popupMenu.destroy();
                if (this._menu === popupMenu) {
                    this._menu = null;
                    this._menuIsEmpty = false;
                }
                this._menuSavedBottom = null;
                this._menuSavedX = null;
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    if (this._dockBox) {
                        this._refreshDockItems();
                    }
                    return GLib.SOURCE_REMOVE;
                });
            }
        });

        menu.open(BoxPointer.PopupAnimation.FULL);

        this._menu = menu;

        this._recordMenuPos();
    }

    _createTextWindowItem(win, appInfo, sourceActor) {
        let title = win.get_title() || '';
        if (!title) {
            title = _('(Untitled Window)');
        }

        const textLabelWidth = MENU_OPEN_THUMB_WIDTH - 10;

        const item = new PopupMenu.PopupBaseMenuItem({ reactive: true });
        item.add_style_class_name('dock-menu-winlist');
        item.set_style(
            `padding: 0; margin: 0; margin-top: ${MENU_CONTENT_ITEM_GAP}px;`
        );

        item.x_expand = false;
        item.x_align = Clutter.ActorAlign.START;

        const hbox = new St.BoxLayout({
            vertical: false,
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
            style: `padding: ${MENU_CONTENT_ITEM_PADDING}px;`,
        });
        hbox.layout_manager.spacing = MENU_CONTENT_ITEM_GAP;

        const label = new St.Label({
            text: title,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            style: `font-size: 0.85em; ` +
                `margin-right: ${MENU_CONTENT_ITEM_GAP}px; min-width: ${textLabelWidth}px; max-width: ${textLabelWidth}px;`,
        });
        label.ellipsize = Pango.EllipsizeMode.END;
        label.set_width(textLabelWidth);
        label.set_height(MENU_OPEN_LABEL_HEIGHT);
        label.y_expand = true;
        if (label.clutter_text) {
            label.clutter_text.y_align = Clutter.ActorAlign.CENTER;
            label.clutter_text.y_expand = true;
        }

        const closeBtn = new St.Button({
            reactive: true,
            can_focus: false,
            track_hover: true,
            width: MENU_OPEN_CLOSEBTN_SIZE,
            height: MENU_OPEN_CLOSEBTN_SIZE,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'dock-menu-closebtn',
        });
        const closeIcon = new St.Icon({
            icon_name: 'window-close-symbolic',
            icon_size: 12,
            style_class: 'dock-menu-closeico',
        });
        closeBtn.set_child(closeIcon);
        closeBtn.connect('clicked', () => {
            this._closeWindowAndKeepMenu(win);
        });

        hbox.add_child(label);
        hbox.add_child(closeBtn);
        item.add_child(hbox);

        const innerChildren = item.get_children();
        for (const ic of innerChildren) {
            if (ic instanceof St.Bin) {
                ic.x_expand = false;
                ic.x_align = Clutter.ActorAlign.START;
            }
        }

        item.connect('activate', () => {
            win.activate(global.get_current_time());
        });

        const winId = win.get_id();
        const sigId = win.connect('unmanaged', () => {
            this._menuWindowSignals.delete(winId);
            this._onWindowItemUnmanaged(win, item, appInfo, sourceActor, false);
        });
        this._menuWindowSignals.set(winId, { win, sigId });

        return item;
    }

    _createThumbnailWindowItem(win, appInfo, sourceActor) {
        let title = win.get_title() || '';
        if (!title) {
            title = _('(Untitled Window)');
        }

        const item = new PopupMenu.PopupBaseMenuItem({ reactive: true });
        item.add_style_class_name('dock-menu-winlist');
        item.set_style(
            `padding: ${MENU_CONTENT_ITEM_PADDING}px; margin: 0; margin-top: ${MENU_CONTENT_ITEM_GAP}px;`
        );

        item.x_expand = false;
        item.x_align = Clutter.ActorAlign.START;

        const box = new St.BoxLayout({
            vertical: true,
            x_align: Clutter.ActorAlign.CENTER,
            width: this._thumbWrapWidth,
        });
        box.layout_manager.spacing = 4;

        const thumbWrap = new St.Widget({
            width: this._thumbWrapWidth,
            height: this._thumbWrapHeight,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const thumbBox = new St.Bin({
            width: this._thumbWidth,
            height: this._thumbHeight,
            style: 'background-color: transparent; border-radius: 4px;',
        });
        thumbBox.set_position(this._thumbPadding, this._thumbPadding);
        thumbBox.set_size(this._thumbWidth, this._thumbHeight);

        let clone = null;
        const compositorActor = win.get_compositor_private();
        if (compositorActor) {
            const frame = win.get_frame_rect();
            if (frame.width > 0 && frame.height > 0) {
                const scale = Math.min(
                    this._thumbWidth / frame.width,
                    this._thumbHeight / frame.height
                );
                const cw = Math.max(1, Math.round(frame.width * scale));
                const ch = Math.max(1, Math.round(frame.height * scale));
                clone = new Clutter.Clone({
                    source: compositorActor,
                    width: cw,
                    height: ch,
                });
            }
        }

        if (clone) {
            thumbBox.set_child(clone);
        } else {
            const phLabel = new St.Label({
                text: _('[No Thumbnail]'),
                style: 'font-size: 0.8em; color: rgba(255,255,255,0.8);',
            });
            thumbBox.set_child(phLabel);
        }

        thumbWrap.add_child(thumbBox);

        const closeBtn = new St.Button({
            reactive: true,
            can_focus: false,
            track_hover: true,
            width: MENU_OPEN_CLOSEBTN_SIZE,
            height: MENU_OPEN_CLOSEBTN_SIZE,
            style_class: 'dock-menu-closebtn',
        });
        const closeIcon = new St.Icon({
            icon_name: 'window-close-symbolic',
            icon_size: 12,
            style_class: 'dock-menu-closeico',
        });
        closeBtn.set_child(closeIcon);
        closeBtn.set_position(
            this._thumbWrapWidth - MENU_OPEN_CLOSEBTN_SIZE - 2,
            2
        );
        closeBtn.set_size(MENU_OPEN_CLOSEBTN_SIZE, MENU_OPEN_CLOSEBTN_SIZE);
        closeBtn.connect('clicked', () => {
            this._closeWindowAndKeepMenu(win);
        });
        thumbWrap.add_child(closeBtn);

        const label = new St.Label({
            text: title,
            style: 'font-size: 0.85em; text-align: center;',
            x_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        label.ellipsize = Pango.EllipsizeMode.END;
        label.set_width(this._thumbWrapWidth);
        if (label.clutter_text) {
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.clutter_text.single_line_mode = true;
            label.clutter_text.line_alignment = Pango.Alignment.CENTER;
            label.clutter_text.x_align = Clutter.ActorAlign.CENTER;
            label.clutter_text.set_width(this._thumbWrapWidth);
        }

        box.add_child(thumbWrap);
        box.add_child(label);
        item.add_child(box);

        const innerChildren = item.get_children();
        for (const ic of innerChildren) {
            if (ic instanceof St.Bin) {
                ic.set_style('background-color: transparent;');
                ic.x_expand = false;
                ic.x_align = Clutter.ActorAlign.START;
            }
        }

        item.connect('activate', () => {
            win.activate(global.get_current_time());
        });

        const winId = win.get_id();
        const sigId = win.connect('unmanaged', () => {
            this._menuWindowSignals.delete(winId);
            this._onWindowItemUnmanaged(win, item, appInfo, sourceActor, true);
        });
        this._menuWindowSignals.set(winId, { win, sigId });

        return item;
    }

    _clearMenuWindowSignals() {
        for (const [winId, entry] of this._menuWindowSignals) {
            entry.win.disconnect(entry.sigId);
        }
        this._menuWindowSignals.clear();
        this._menuSavedBottom = null;
        this._menuSavedX = null;
    }

    _getFavoriteIds() {
        let favoriteIds = this._shellSettings.get_strv('favorite-apps');
        if (favoriteIds.length === 0) {
            favoriteIds = AppFavorites.getAppFavorites().getFavorites();
        }
        return favoriteIds;
    }

    _isFavorite(appId) {
        if (!appId) {
            return false;
        }
        const favoriteIds = this._getFavoriteIds();
        const normalizedId = normalizeAppId(appId);
        for (const favId of favoriteIds) {
            if (normalizeAppId(favId) === normalizedId) {
                return true;
            }
        }
        return false;
    }

    _toggleFavorite(appInfo) {
        const appId = appInfo.get_id();
        const favorites = AppFavorites.getAppFavorites();
        if (this._isFavorite(appId)) {
            favorites.removeFavorite(appId);
        } else {
            favorites.addFavorite(appId);
        }
        this._rebuildIcons();
    }

    _quitApp(appInfo) {
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (!app) {
            return;
        }
        const windows = this._getAppWindows(app);
        for (const win of windows) {
            win.delete(global.get_current_time());
        }
    }

    _handleShiftClick(appInfo) {
        const appId = appInfo.get_id();
        const pending = this._shiftClickPending.get(appId);
        if (pending) {
            GLib.Source.remove(pending);
            this._shiftClickPending.delete(appId);
            this._minimizeAllOnAllWorkspaces(appInfo);
            return;
        }
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DOCK_MINIMIZE_ALL_DELAY, () => {
            this._shiftClickPending.delete(appId);
            this._minimizeOneAcrossWorkspaces(appInfo);
            return GLib.SOURCE_REMOVE;
        });
        this._shiftClickPending.set(appId, id);
    }

    _cancelShiftClick() {
        for (const id of this._shiftClickPending.values()) {
            GLib.Source.remove(id);
        }
        this._shiftClickPending.clear();
    }

    _minimizeOneAcrossWorkspaces(appInfo) {
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (!app) {
            return;
        }

        const windows = this._getAppWindowsAllWorkspacesOrdered(app);
        const appId = appInfo.get_id();

        if (windows.length === 0) {
            this._shiftClickCursor.delete(appId);
            return;
        }

        let startIndex = 0;
        const cursorId = this._shiftClickCursor.get(appId);

        if (cursorId !== undefined) {
            const idx = windows.findIndex(w => w.get_id() === cursorId);
            if (idx !== -1) {
                startIndex = (idx + 1) % windows.length;
            }
        } else {
            const lastActive = this._getLastActiveWindow(appId);
            if (lastActive) {
                const idx = windows.findIndex(w => w.get_id() === lastActive.get_id());
                if (idx !== -1) {
                    startIndex = idx;
                }
            }
        }

        let target = null;
        for (let k = 0; k < windows.length; k++) {
            const idx = (startIndex + k) % windows.length;
            const w = windows[idx];
            if (!w.minimized) {
                target = w;
                break;
            }
        }

        if (!target) {
            return;
        }

        if (this._shiftMinimizeTimeoutId) {
            GLib.Source.remove(this._shiftMinimizeTimeoutId);
            this._shiftMinimizeTimeoutId = 0;
        }

        if (!target.is_on_all_workspaces()) {
            const ws = target.get_workspace();
            const active = this._getActiveWorkspace();
            if (ws && ws !== active) {
                ws.activate(global.get_current_time());
            }
        }

        Main.activateWindow(target, global.get_current_time());

        this._shiftMinimizeTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, DOCK_SHIFT_MINIMIZE_DELAY, () => {
                this._shiftMinimizeTimeoutId = 0;
                target.minimize();
                return GLib.SOURCE_REMOVE;
            });

        this._shiftClickCursor.set(appId, target.get_id());
    }

    _minimizeAllOnAllWorkspaces(appInfo) {
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (!app) {
            return;
        }
        const windows = this._getAppWindows(app);
        for (const win of windows) {
            if (!win.minimized) {
                win.minimize();
            }
        }
        this._shiftClickCursor.delete(appInfo.get_id());
    }

    _launchNewApp(appInfo) {
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (app) {
            app.open_new_window(-1);
            return;
        }
        const context = global.create_app_launch_context(0, -1);
        appInfo.launch([], context);
    }

    _launchApp(appInfo) {
        const app = Shell.AppSystem.get_default().lookup_app(appInfo.get_id());
        if (!app) {
            return;
        }

        if (app.get_state() !== Shell.AppState.RUNNING) {
            this._launchNewApp(appInfo);
            return;
        }

        const windows = this._getAppWindowsAllWorkspacesOrdered(app);
        const appId = app.get_id();

        if (windows.length === 0) {
            this._windowCycleCursor.delete(appId);
            this._shiftClickCursor.delete(appId);
            this._launchNewApp(appInfo);
            return;
        }

        const focused = this._isAppFocused(appId);
        const lastActive = this._getLastActiveWindow(appId);

        let startIndex = 0;
        if (focused) {
            const cursorId = this._windowCycleCursor.get(appId);
            if (cursorId !== undefined) {
                const idx = windows.findIndex(w => w.get_id() === cursorId);
                if (idx !== -1) {
                    startIndex = (idx + 1) % windows.length;
                }
            } else if (lastActive) {
                const idx = windows.findIndex(w => w.get_id() === lastActive.get_id());
                if (idx !== -1) {
                    startIndex = (idx + 1) % windows.length;
                }
            }
        } else {
            if (lastActive) {
                const idx = windows.findIndex(w => w.get_id() === lastActive.get_id());
                if (idx !== -1) {
                    startIndex = idx;
                }
            }
        }

        const win = windows[startIndex];

        Main.activateWindow(win, global.get_current_time());

        this._windowCycleCursor.set(appId, win.get_id());
        this._shiftClickCursor.delete(appId);
    }

    _destroyDock() {
        // stop async sources and in-flight interactions first;
        // no callback may fire while widgets are torn down
        this._cancelHide();
        this._cancelShiftClick();
        this._endDrag();
        this._cancelRefreshDockItems();
        if (this._shiftMinimizeTimeoutId) {
            GLib.Source.remove(this._shiftMinimizeTimeoutId);
            this._shiftMinimizeTimeoutId = 0;
        }
        if (this._updateIconGeometriesIdleId) {
            GLib.Source.remove(this._updateIconGeometriesIdleId);
            this._updateIconGeometriesIdleId = 0;
        }
        if (this._inputRegionIdleId) {
            GLib.Source.remove(this._inputRegionIdleId);
            this._inputRegionIdleId = 0;
        }
        if (this._iconGeometryBatchId) {
            GLib.Source.remove(this._iconGeometryBatchId);
            this._iconGeometryBatchId = 0;
        }
        this._iconGeometryUpdates = null;
        if (this._layoutIdleId) {
            GLib.Source.remove(this._layoutIdleId);
            this._layoutIdleId = 0;
        }

        // disconnect menu window signals before destroying menus and labels
        this._clearMenuWindowSignals();
        this._destroyLabel();
        this._closeTrashMenu();
        if (this._menu) {
            this._menu.destroy();
            this._menu = null;
        }
        this._menuIsEmpty = false;

        // destroy the dock box itself last
        if (this._dockBox) {
            if (this._dockEnterId) {
                this._dockBox.disconnect(this._dockEnterId);
                this._dockEnterId = null;
            }
            if (this._dockLeaveId) {
                this._dockBox.disconnect(this._dockLeaveId);
                this._dockLeaveId = null;
            }
            if (this._dockWidthChangedId) {
                this._dockBox.disconnect(this._dockWidthChangedId);
                this._dockWidthChangedId = null;
            }
            if (this._alignXConstraint) {
                this._dockBox.remove_constraint(this._alignXConstraint);
                this._alignXConstraint = null;
            }
            for (const child of [...this._dockBox.get_children()]) {
                child.destroy();
            }
            this._iconActors.clear();
            this._trashBox = null;
            this._trashIcon = null;
            Main.layoutManager.removeChrome(this._dockBox);
            this._dockBox.destroy();
            this._dockBox = null;
        }

        this._dragSpace = null;
        this._visible = false;
        this._inOverview = false;
        this._recentVelocities = [];
        this._shiftClickCursor.clear();
        this._windowCycleCursor.clear();
    }

    _updateSizes() {
        const size = this._readIconSize();
        this._iconSize = size;

        let buttonSize = Math.ceil(size * 1.2);
        if (buttonSize % 2 !== 0) {
            buttonSize += 1;
        }
        this._buttonSize = buttonSize;
        this._itemSize = this._buttonSize;

        let dockHeight = Math.ceil(size * 1.5);
        if (dockHeight % 2 !== 0) {
            dockHeight += 1;
        }
        this._dockHeight = dockHeight;
    }

    _readIconSize() {
        let v = DOCK_ICON_SIZE_DEFAULT;
        if (this._settings) {
            v = this._settings.get_int('dock-icon-size');
        }
        let best = DOCK_ICON_SIZE_STEPS[0];
        let bestDist = Infinity;
        for (const s of DOCK_ICON_SIZE_STEPS) {
            const d = Math.abs(s - v);
            if (d < bestDist) {
                bestDist = d;
                best = s;
            }
        }
        return best;
    }

    _applyDockBackground() {
        if (!this._dockBox) {
            return;
        }
        const color = this._settings.get_string('dock-background-color');
        const opacityPct = Math.max(0, Math.min(100,
            this._settings.get_int('dock-background-opacity')));

        const { r, g, b } = this._hexToRgb(color);
        const opacity = opacityPct / 100;
        this._dockBox.set_style(`background-color: rgba(${r}, ${g}, ${b}, ${opacity});`);
    }

    _hexToRgb(hex) {
        let value = String(hex).replace('#', '').trim();
        if (value.length === 3) {
            value = value.split('').map(c => c + c).join('');
        }
        if (!/^[0-9a-fA-F]{6}$/.test(value)) {
            value = '000000';
        }
        const int = parseInt(value, 16);
        return {
            r: (int >> 16) & 0xff,
            g: (int >> 8) & 0xff,
            b: int & 0xff,
        };
    }
}

const DockDragActor = GObject.registerClass(
class DockDragActor extends St.Widget {

    _init(appInfo, size, iconSize) {
        super._init({
            layout_manager: new Clutter.BinLayout(),
            width: size, height: size,
            style: 'background-color: transparent; border: none;',
            reactive: false, opacity: 220,
        });
        const gicon = appInfo.get_icon() ?? new Gio.ThemedIcon({ name: 'application-x-executable' });
        const icon = new St.Icon({
            gicon: gicon, icon_size: iconSize || DOCK_ICON_SIZE_DEFAULT,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
            x_expand: true, y_expand: true,
        });
        this.add_child(icon);
        this._appInfo = appInfo;
    }

    get appInfo() {
        return this._appInfo;
    }
});

const DockDragAgent = GObject.registerClass(
class DockDragAgent extends GObject.Object {

    _init(module, itemBox, appInfo) {
        super._init();
        this._module = module;
        this._itemBox = itemBox;
        this._appInfo = appInfo;
    }

    getDragActor() {
        return new DockDragActor(this._appInfo, this._module._itemSize, this._module._iconSize);
    }

    getDragActorSource() {
        return this._itemBox;
    }

    handleDragOver(source, actor, x, y, time) {
        return this._module._handleDragOver(source, actor, x, y, time);
    }

    acceptDrop(source, actor, x, y, time) {
        return this._module._acceptDrop(source, actor, x, y, time);
    }
});

const DockDragSpace = GObject.registerClass(
class DockDragSpace extends GObject.Object {

    _init(module) {
        super._init();
        this._module = module;
    }

    handleDragOver(source, actor, x, y, time) {
        return this._module._handleDragOver(source, actor, x, y, time);
    }

    acceptDrop(source, actor, x, y, time) {
        return this._module._acceptDrop(source, actor, x, y, time);
    }
});
