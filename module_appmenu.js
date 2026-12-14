/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_appmenu.js 2026-12-15 02:39:09 Bleakwind Exp $              |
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
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const APPMENU_ITEM_ICON_SIZE = 32;
const APPMENU_AREA_COUNT_ITEM = 34;
const APPMENU_AREA_HEIGHT_FACTOR = 1.5;

const APPMENU_SET_FAVORITES_KEY = '__favorites__';
const APPMENU_SET_SEPARATOR_KEY = '__separator__';

export class ModuleAppmenu {

    /**
     * @brief Constructor, store settings reference and init state
     * @param {Gio.Settings} settings GSettings instance
     */
    constructor(settings) {
        this._settings = settings;

        this._button = null;
        this._menu = null;
        this._tree = null;
        this._categoryButtons = new Map();
        this._appItems = new Map();
        this._applicationsByCategory = new Map();
        this._categoryLabels = new Map();
        this._activeCategory = null;
        this._dirty = true;
        this._rebuildScheduled = false;
        this._building = false;

        this._treeChangedId = null;
        this._installedChangedId = null;
        this._themeChangedId = null;
        this._appmenuShowEnableChangedId = null;
    }

    /**
     * @brief Create the panel button, load the menu tree and build the menu
     */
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

        const index = Main.sessionMode.panel.left.indexOf('activities') + 1;
        Main.panel.addToStatusArea('visual-tweak-appmenu', this._button, index, 'left');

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
            if (this._menu && !this._menu.isOpen) {
                this._dirty = true;
            } else if (this._menu && this._menu.isOpen) {
                this._refreshVisibleIcons();
            }
        });

        this._rebuild();
    }

    /**
     * @brief Apply visibility of the appmenu button based on appmenu-show-enable
     */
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

    /**
     * @brief Called when overview is showing
     */
    onOverviewShowing() {
    }

    /**
     * @brief Called when overview is hidden
     */
    onOverviewHidden() {
    }

    /**
     * @brief Resolve the menu basename using XDG_MENU_PREFIX
     * @return {string} The menu basename such as gnome-applications.menu
     */
    _getMenuBasename() {
        const prefix = GLib.getenv('XDG_MENU_PREFIX') || '';
        return `${prefix}applications.menu`;
    }

    /**
     * @brief Load the applications menu tree using GMenu.Tree
     */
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

    /**
     * @brief Build the static two-pane layout inside a popup menu section
     */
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

    /**
     * @brief Clear and rebuild the whole menu asynchronously to avoid blocking
     */
    _rebuild() {
        if (!this._menu || this._rebuildScheduled || this._building) {
            return;
        }
        this._rebuildScheduled = true;
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._rebuildScheduled = false;
            if (this._menu) {
                this._doRebuild();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * @brief Perform the actual two-pane rebuild from the loaded menu tree
     */
    _doRebuild() {
        if (!this._menu || this._building) {
            return;
        }
        this._building = true;

        try {
            this._categoryBox.destroy_all_children();
            this._applistBox.destroy_all_children();
            this._categoryButtons.clear();
            this._appItems.clear();
            this._categoryLabels.clear();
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
                        this._categoryLabels.set(menuId, label);
                        this._addCategoryButton(menuId, label, () => apps);
                    }
                }
            }

            this._selectCategory(APPMENU_SET_FAVORITES_KEY);

            this._applyFixedMenuHeight();
            this._dirty = false;
        } catch (e) {
            logError(e, 'VisualTweak: rebuild appmenu failed');
        } finally {
            this._building = false;
        }
    }

    /**
     * @brief Refresh icons of currently displayed items instantly
     */
    _refreshVisibleIcons() {
        for (const [appId, button] of this._appItems) {
            try {
                const app = Shell.AppSystem.get_default().lookup_app(appId);
                if (!app) continue;

                const info = app.get_app_info();
                const gicon = info.get_icon() ?? Gio.ThemedIcon.new('application-x-executable');

                const box = button.get_child();
                if (box) {
                    const icon = box.get_first_child();
                    if (icon && icon instanceof St.Icon) {
                        icon.gicon = gicon;
                    }
                }
            } catch (e) {
            }
        }
    }

    /**
     * @brief Recursively load applications of a category directory
     * @param {string} menuId Category id used as the key in applicationsByCategory
     * @param {GMenu.TreeDirectory} dir GMenu.TreeDirectory to iterate
     */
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
                const app = this._resolveApp(id, entry);
                if (app && app.get_app_info().should_show()) {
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

    /**
     * @brief Resolve a Shell.App from a desktop file id, with fallback
     * @param {string} id The desktop file id
     * @param {GMenu.TreeEntry} entry The GMenu.TreeEntry
     * @return {Shell.App|null} Shell.App instance or null
     */
    _resolveApp(id, entry) {
        try {
            const appSys = Shell.AppSystem.get_default();
            let app = appSys.lookup_app(id);
            if (!app) {
                const info = entry.get_app_info();
                if (info) {
                    app = new Shell.App({app_info: info});
                }
            }
            return app;
        } catch (e) {
            return null;
        }
    }

    /**
     * @brief Apply a fixed menu height based on the category count
     */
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

        try {
            this._applistScroll.set_height(menuHeight);
            this._applistScroll.set_style(`min-height: ${menuHeight}px; max-height: ${menuHeight}px;`);
        } catch (e) {
        }
    }

    /**
     * @brief Add a category button to the left pane, hovering switches apps
     * @param {string} key Category key, either APPMENU_SET_FAVORITES_KEY or a menu id
     * @param {string} label Category display label
     * @param {Function} getApps Function returning the app array for this category
     */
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
            y_align: Clutter.ActorAlign.CENTER,
            x_align: Clutter.ActorAlign.START,
            x_expand: true,
            style: 'text-align: left;',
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

    /**
     * @brief Select a category and populate the right pane app list
     * @param {string} key Category key, either APPMENU_SET_FAVORITES_KEY or a menu id
     */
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
            apps = this._applicationsByCategory.get(key) ?? [];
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

    /**
     * @brief Create a thin separator row in the app list
     * @return {St.Widget} St.Widget instance
     */
    _createSeparator() {
        const sep = new St.Widget({
            style_class: 'appmenu-applist-separator',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        sep.set_height(1);
        return sep;
    }

    /**
     * @brief Create a single app list row with icon and label, left aligned
     * @param {Shell.App} app Shell.App instance
     * @return {St.Button} St.Button instance
     */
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
        const gicon = info.get_icon() ?? Gio.ThemedIcon.new('application-x-executable');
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
            style: 'text-align: left;',
        });
        box.add_child(label);

        button.set_child(box);
        button.connect('clicked', () => this._launch(app));
        this._appItems.set(app.get_id(), button);
        return button;
    }

    /**
     * @brief Get favorite apps as Shell.App list
     * @return {Shell.App[]} Array of Shell.App instances
     */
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

    /**
     * @brief Launch an app, opening a new window, hiding overview and closing menu
     * @param {Shell.App} app Shell.App instance
     */
    _launch(app) {
        try {
            app.open_new_window(-1);
        } catch (e) {
            logError(e, 'VisualTweak: launch app failed');
        }
        if (this._menu) {
            this._menu.close();
        }
        Main.overview.hide();
    }

    /**
     * @brief Disconnect signals, destroy widgets and release resources
     */
    disable() {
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
        this._categoryButtons.clear();
        this._categoryButtons = null;
        this._appItems.clear();
        this._appItems = null;
        this._applicationsByCategory.clear();
        this._applicationsByCategory = null;
        this._categoryLabels.clear();
        this._categoryLabels = null;
        this._settings = null;
    }
}
