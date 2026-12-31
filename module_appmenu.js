/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_appmenu.js 2026-12-30 17:58:07 Bleakwind Exp $              |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_appmenu.js.                                  |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GMenu from 'gi://GMenu';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const PROXY_MENU_NAME = 'visual-tweak-appmenu';

const APPMENU_ITEM_ICON_SIZE = 32;
const APPMENU_AREA_COUNT_ITEM = 34;
const APPMENU_AREA_HEIGHT_FACTOR = 1.5;

const APPMENU_SET_FAVORITES_KEY = '__favorites__';
const APPMENU_SET_SEPARATOR_KEY = '__separator__';

export class ModuleAppmenu {

    constructor(settings) {
        this._settings = settings;

        this._button = null;
        this._menu = null;
        this._tree = null;
        this._categoryButtons = new Map();
        this._appItems = new Map();
        this._applicationsByCategory = new Map();
        this._activeCategory = null;
        this._dirty = true;
        this._rebuildIdleId = 0;

        this._treeChangedId = null;
        this._installedChangedId = null;
        this._themeChangedId = null;
        this._appmenuShowEnableChangedId = null;

        this._loginManager = null;
        this._sleepResumeId = null;
        this._sessionModeUpdatedId = null;
        this._repositionId = null;
        this._leftBoxChildAddedId = null;
        this._repositioning = false;
    }

    enable() {
        if (!Main.panel) {
            return;
        }

        this._button = new PanelMenu.Button(0.0, 'VisualTweakAppmenu', false);
        this._button.add_child(new St.Label({
            text: _('Apps'),
            y_expand: true,
            y_align: 2,
        }));

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('visual-tweak-appmenu');
        Main.panel.menuManager.addMenu(this._menu);
        this._button.setMenu(this._menu);

        const kbIndex = Main.sessionMode.panel.left.indexOf('activities');
        const index = kbIndex >= 0 ? kbIndex + 1 : 0;
        Main.panel.addToStatusArea(PROXY_MENU_NAME, this._button, index, 'left');

        this._queueReposition(0);

        this._appmenuShowEnableChangedId = this._settings.connect(
            'changed::appmenu-show-enable', () => {
                this._applyVisibility();
            });
        this._applyVisibility();

        this._buildLayout();
        this._loadTree();

        this._button.menu.connect('open-state-changed', (_menu, open) => {
            if (open && this._dirty) {
                this._rebuild();
            }
        });

        if (this._tree) {
            this._treeChangedId = this._tree.connect('changed', () => {
                this._dirty = true;
            });
        }

        this._installedChangedId = Shell.AppSystem.get_default().connect(
            'installed-changed', () => {
                this._dirty = true;
            });

        this._themeChangedId = St.TextureCache.get_default().connect('icon-theme-changed', () => {
            if (!this._menu) {
                return;
            }
            if (this._menu.isOpen) {
                this._refreshVisibleIcons();
            } else {
                this._dirty = true;
            }
        });

        // suspend/resume
        this._loginManager = LoginManager.getLoginManager();
        if (this._loginManager) {
            this._sleepResumeId = this._loginManager.connect(
                'prepare-for-sleep',
                (_lm, aboutToSuspend) => {
                    if (!aboutToSuspend) {
                        this._queueReposition(1000);
                    }
                });
        }

        // lock/unlock
        this._sessionModeUpdatedId = Main.sessionMode.connect(
            'updated', () => {
                if (!Main.sessionMode.isLocked) {
                    this._queueReposition(0);
                }
            });

        // panel-rebuild listeners
        const leftBox = Main.panel._leftBox;
        if (leftBox) {
            this._leftBoxChildAddedId = leftBox.connect(
                'child-added', () => {
                    if (this._repositioning) {
                        return;
                    }
                    this._reposition();
                });
        }

        this._rebuild();
    }

    _queueReposition(delayMs) {
        if (this._repositionId) {
            GLib.source_remove(this._repositionId);
        }
        this._repositionId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT, delayMs, () => {
                this._repositionId = null;
                this._reposition();
                return GLib.SOURCE_REMOVE;
            });
    }

    _reposition() {
        if (!this._button || !this._button.container) {
            return;
        }
        const leftBox = Main.panel._leftBox;
        if (!leftBox) {
            return;
        }

        if (Main.sessionMode.isLocked || Main.overview?.visible) {
            this._queueReposition(500);
            return;
        }

        const container = this._button.container;
        const children = leftBox.get_children();
        const myIndex = children.indexOf(container);
        if (myIndex < 0) {
            return;
        }

        // The activities indicator may not be back in the box while the panel
        // is still being rebuilt; do nothing in that case.
        const indicator = Main.panel.statusArea['activities'];
        if (!indicator?.container) {
            return;
        }
        const physical = children.indexOf(indicator.container);
        if (physical < 0) {
            return;
        }

        // Left box children are LTR; place the proxy right after activities.
        const targetIndex = (myIndex < physical)
            ? physical
            : physical + 1;

        if (myIndex === targetIndex) {
            return;
        }

        this._repositioning = true;
        const parent = container.get_parent();
        if (parent) {
            parent.remove_child(container);
        }
        leftBox.insert_child_at_index(container, targetIndex);
        this._repositioning = false;
    }

    _applyVisibility() {
        if (!this._button) {
            return;
        }
        const on = this._settings.get_boolean('appmenu-show-enable');
        this._button.visible = on;
        if (!on && this._menu && this._menu.isOpen) {
            this._menu.close();
        }
    }

    _getMenuBasename() {
        const prefix = GLib.getenv('XDG_MENU_PREFIX') || '';
        return `${prefix}applications.menu`;
    }

    _loadTree() {
        try {
            const basename = this._getMenuBasename();
            this._tree = new GMenu.Tree({menu_basename: basename});
            this._tree.load_sync();
        } catch (e) {
            this._tree = null;
            logError(e, 'VisualTweak: load applications menu tree failed');
        }
    }

    _buildLayout() {
        const section = new PopupMenu.PopupMenuSection();
        this._menu.addMenuItem(section);

        this._mainBox = new St.BoxLayout({
            style_class: 'appmenu-main-box',
            vertical: false,
        });
        section.actor.add_child(this._mainBox);

        this._categoryScroll = new St.ScrollView({
            style_class: 'appmenu-category-scroll vfade',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_align: Clutter.ActorAlign.FILL,
        });
        this._categoryBox = new St.BoxLayout({
            style_class: 'appmenu-category-box',
            vertical: true,
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
        });
        this._categoryScroll.set_child(this._categoryBox);
        this._mainBox.add_child(this._categoryScroll);

        this._applistScroll = new St.ScrollView({
            style_class: 'appmenu-applist-scroll vfade',
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
        });
        this._applistBox = new St.BoxLayout({
            style_class: 'appmenu-applist-box',
            vertical: true,
            x_align: Clutter.ActorAlign.FILL,
            x_expand: true,
        });
        this._applistScroll.set_child(this._applistBox);
        this._mainBox.add_child(this._applistScroll);
    }

    _rebuild() {
        if (!this._menu || this._rebuildIdleId) {
            return;
        }
        this._rebuildIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._rebuildIdleId = 0;
            if (this._menu) {
                this._doRebuild();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _doRebuild() {
        if (!this._menu) {
            return;
        }

        this._categoryBox.destroy_all_children();
        this._applistBox.destroy_all_children();
        this._categoryButtons.clear();
        this._appItems.clear();
        this._activeCategory = null;

        this._applicationsByCategory.clear();

        this._addCategoryButton(APPMENU_SET_FAVORITES_KEY, _('Favorites'),
            () => this._getFavorites());

        if (this._tree) {
            this._tree.load_sync();
            const root = this._tree.get_root_directory();
            const iter = root.iter();
            let type;
            while ((type = iter.next()) !== GMenu.TreeItemType.INVALID) {
                if (type !== GMenu.TreeItemType.DIRECTORY) {
                    continue;
                }
                const dir = iter.get_directory();
                if (dir.get_is_nodisplay()) {
                    continue;
                }
                const menuId = dir.get_menu_id();
                const label = dir.get_name();
                this._applicationsByCategory.set(menuId, []);
                this._loadCategory(menuId, dir);
                const apps = this._applicationsByCategory.get(menuId);
                if (apps && apps.length > 0) {
                    this._addCategoryButton(menuId, label, () => apps);
                }
            }
        }

        this._selectCategory(APPMENU_SET_FAVORITES_KEY);

        this._applyFixedMenuHeight();
        this._dirty = false;
    }

    _refreshVisibleIcons() {
        for (const [appId, button] of this._appItems) {
            const app = Shell.AppSystem.get_default().lookup_app(appId);
            if (!app) {
                continue;
            }

            const info = app.get_app_info();
            const gicon = info?.get_icon() ?? Gio.ThemedIcon.new('application-x-executable');

            const box = button.get_child();
            if (box) {
                const icon = box.get_first_child();
                if (icon && icon instanceof St.Icon) {
                    icon.gicon = gicon;
                }
            }
        }
    }

    _loadCategory(menuId, dir) {
        const list = this._applicationsByCategory.get(menuId);
        if (!list) {
            return;
        }

        const iter = dir.iter();
        let type;
        while ((type = iter.next()) !== GMenu.TreeItemType.INVALID) {
            if (type === GMenu.TreeItemType.ENTRY) {
                const entry = iter.get_entry();
                let id;
                try {
                    id = entry.get_desktop_file_id();
                } catch (e) {
                    continue;
                }
                const app = Shell.AppSystem.get_default().lookup_app(id);
                const info = app?.get_app_info();
                if (app && info?.should_show()) {
                    list.push(app);
                }
            } else if (type === GMenu.TreeItemType.SEPARATOR) {
                list.push(APPMENU_SET_SEPARATOR_KEY);
            } else if (type === GMenu.TreeItemType.DIRECTORY) {
                const subdir = iter.get_directory();
                if (!subdir.get_is_nodisplay()) {
                    this._loadCategory(menuId, subdir);
                }
            }
        }
    }

    _applyFixedMenuHeight() {
        if (!this._applistScroll) {
            return;
        }

        const count = this._categoryButtons.size;
        if (count <= 0) {
            return;
        }

        const categoryListHeight = APPMENU_AREA_COUNT_ITEM * count;
        const menuHeight = Math.round(categoryListHeight * APPMENU_AREA_HEIGHT_FACTOR);

        this._applistScroll.set_height(menuHeight);
    }

    _addCategoryButton(key, label, getApps) {
        const button = new St.Button({
            style_class: 'appmenu-category-button',
            reactive: true,
            can_focus: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });
        const text = new St.Label({
            text: label,
            style_class: 'appmenu-category-label',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.START,
            x_expand: true,
        });
        button.set_child(text);

        button.connect('enter-event', () => {
            this._selectCategory(key);
            return Clutter.EVENT_PROPAGATE;
        });
        button.connect('clicked', () => this._selectCategory(key));

        this._categoryBox.add_child(button);
        this._categoryButtons.set(key, { button, label, getApps });
    }

    _selectCategory(key) {
        if (this._activeCategory === key) {
            return;
        }
        this._activeCategory = key;

        for (const [k, entry] of this._categoryButtons) {
            if (k === key) {
                entry.button.add_style_pseudo_class('active');
            } else {
                entry.button.remove_style_pseudo_class('active');
            }
        }

        this._applistBox.destroy_all_children();
        this._appItems.clear();

        let apps;
        if (key === APPMENU_SET_FAVORITES_KEY) {
            apps = this._getFavorites();
        } else {
            apps = this._applicationsByCategory.get(key);
        }

        if (!apps || apps.length === 0) {
            return;
        }

        for (const app of apps) {
            if (app === APPMENU_SET_SEPARATOR_KEY) {
                this._applistBox.add_child(this._createSeparator());
            } else {
                this._applistBox.add_child(this._createAppItem(app));
            }
        }
    }

    _createSeparator() {
        const sep = new St.Widget({
            style_class: 'appmenu-applist-separator',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        sep.set_height(1);
        return sep;
    }

    _createAppItem(app) {
        const button = new St.Button({
            style_class: 'appmenu-applist-item',
            reactive: true,
            can_focus: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });

        const box = new St.BoxLayout({
            style_class: 'appmenu-applist-inner',
            vertical: false,
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const info = app.get_app_info();
        const gicon = info?.get_icon() ?? Gio.ThemedIcon.new('application-x-executable');
        const icon = new St.Icon({
            gicon: gicon,
            icon_size: APPMENU_ITEM_ICON_SIZE,
            style_class: 'appmenu-applist-icon',
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(icon);

        const label = new St.Label({
            text: app.get_name(),
            style_class: 'appmenu-applist-label',
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.START,
            x_expand: true,
        });
        box.add_child(label);

        button.set_child(box);
        button.connect('clicked', () => this._launch(app));
        this._appItems.set(app.get_id(), button);
        return button;
    }

    _getFavorites() {
        const ids = global.settings.get_strv('favorite-apps');
        const appSys = Shell.AppSystem.get_default();
        const result = [];
        for (const id of ids) {
            const app = appSys.lookup_app(id);
            if (app) {
                result.push(app);
            }
        }
        return result;
    }

    _launch(app) {
        try {
            app.open_new_window(-1);
        } catch (e) {
            logError(e, 'VisualTweak: launch app failed');
        }
        if (this._menu) {
            this._menu.close();
        }
        if (Main.overview.visible) {
            Main.overview.hide();
        }
    }

    disable() {
        if (this._repositionId) {
            GLib.source_remove(this._repositionId);
            this._repositionId = null;
        }
        if (this._leftBoxChildAddedId) {
            const leftBox = Main.panel?._leftBox;
            if (leftBox) {
                leftBox.disconnect(this._leftBoxChildAddedId);
            }
            this._leftBoxChildAddedId = null;
        }
        if (this._sessionModeUpdatedId) {
            Main.sessionMode.disconnect(this._sessionModeUpdatedId);
            this._sessionModeUpdatedId = null;
        }
        if (this._sleepResumeId && this._loginManager) {
            this._loginManager.disconnect(this._sleepResumeId);
            this._sleepResumeId = null;
        }
        this._loginManager = null;

        if (this._rebuildIdleId) {
            GLib.Source.remove(this._rebuildIdleId);
            this._rebuildIdleId = 0;
        }

        if (this._appmenuShowEnableChangedId) {
            this._settings.disconnect(this._appmenuShowEnableChangedId);
            this._appmenuShowEnableChangedId = null;
        }

        if (this._treeChangedId && this._tree) {
            this._tree.disconnect(this._treeChangedId);
            this._treeChangedId = null;
        }

        if (this._installedChangedId) {
            Shell.AppSystem.get_default().disconnect(this._installedChangedId);
            this._installedChangedId = null;
        }

        if (this._themeChangedId) {
            St.TextureCache.get_default().disconnect(this._themeChangedId);
            this._themeChangedId = null;
        }

        if (this._menu) {
            Main.panel.menuManager.removeMenu(this._menu);
            this._menu.destroy();
            this._menu = null;
        }

        if (this._button) {
            this._button.destroy();
            this._button = null;
        }

        this._tree = null;
        this._categoryButtons = null;
        this._appItems = null;
        this._applicationsByCategory = null;
        this._settings = null;
    }
}
