/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_panel.js 2026-12-15 02:56:33 Bleakwind Exp $                |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_panel.js.                                    |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class ModulePanel {

    /**
     * @brief Constructor, store settings and panel references
     * @param settings GSettings instance
     */
    constructor(settings) {
        this._settings = settings;
        this._childAddedIds = new Map();
        this._panelChildId = null;
        this._settingsChangedId = null;
        this._idleSourceIds = new Set();
    }

    /**
     * @brief Connect settings change signal and apply panel styles
     */
    enable() {
        this._settingsChangedId = this._settings.connect('changed', () => {
            this.apply();
        });

        this.apply();
        this._connectArea();
    }

    /**
     * @brief Add a GLib idle source and track its id for removal in disable()
     * @param callback Function to run when the idle source fires
     */
    _addIdle(callback) {
        if (!this._idleSourceIds) {
            return;
        }
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleSourceIds?.delete(id);
            if (!this._idleSourceIds) {
                return GLib.SOURCE_REMOVE;
            }
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._idleSourceIds.add(id);
    }

    /**
     * @brief Clear panel styles when the overview is showing
     */
    onOverviewShowing() {
        this._clear();
    }

    /**
     * @brief Re-apply panel styles when the overview is hidden
     */
    onOverviewHidden() {
        this.apply();
        this._connectArea();
    }

    /**
     * @brief Discover direct child containers of Main.panel and watch both levels
     */
    _connectArea() {
        if (!Main.panel) {
            return;
        }

        if (!this._panelChildId) {
            this._panelChildId = Main.panel.connect('child-added', () => {
                this._addIdle(() => {
                    this._connectArea();
                    this.apply();
                });
            });
        }

        const boxes = Main.panel.get_children ? Main.panel.get_children() : [];
        const current = new Set(boxes);

        if (this._childAddedIds) {
            for (const [box, id] of this._childAddedIds) {
                if (!current.has(box)) {
                    try {
                        box.disconnect(id);
                    } catch (e) {
                        logError(e, 'VisualTweak: disconnect removed box child-added');
                    }
                    this._childAddedIds.delete(box);
                }
            }
        }

        for (const box of boxes) {
            if (!box || this._childAddedIds.has(box)) {
                continue;
            }
            const id = box.connect('child-added', () => {
                this._addIdle(() => {
                    this.apply();
                });
            });
            this._childAddedIds.set(box, id);
        }
    }

    /**
     * @brief Collect foreground labels/icons and workspace dots from Main.panel.statusArea
     * @return Object with items and dots arrays
     */
    _collectPanelActors() {
        const items = [];
        const dots = [];

        const visit = (actor) => {
            if (!actor) {
                return;
            }
            if (actor instanceof St.Label || actor instanceof St.Icon) {
                items.push(actor);
            }
            if (actor.has_style_class_name &&
                actor.has_style_class_name('workspace-dot')) {
                dots.push(actor);
            }
            const children = actor.get_children ? actor.get_children() : [];
            for (const child of children) {
                visit(child);
            }
        };

        const area = Main.panel.statusArea;
        if (area) {
            for (const key of Object.keys(area)) {
                visit(area[key]);
            }
        }
        return { items, dots };
    }

    /**
     * @brief Apply background, text and workspace dot styles based on settings
     */
    apply() {
        if (!this._settings) {
            return;
        }

        if (!this._settings.get_boolean('panel-global-enable')) {
            this._clear();
            return;
        }

        if (Main.overview.visible) {
            this._clear();
            return;
        }

        const background_opacity = this._settings.get_int('panel-background-opacity') / 100;
        const bgcolor_enable = this._settings.get_boolean('panel-bgcolor-enable');
        const bgcolor_color = bgcolor_enable ? this._settings.get_string('panel-bgcolor-color') : '#000000';
        const fgcolor_enable = this._settings.get_boolean('panel-fgcolor-enable');
        const fgcolor_color = fgcolor_enable ? this._settings.get_string('panel-fgcolor-color') : '#ffffff';

        const { items, dots } = this._collectPanelActors();

        if (fgcolor_enable) {
            this._applyText(items, fgcolor_color);
            this._applyWorkspace(dots, fgcolor_color);
        } else {
            this._clearText(items);
            this._clearWorkspace(dots);
        }

        this._applyBackground(bgcolor_color, background_opacity);
    }

    /**
     * @brief Clear all panel custom styles
     */
    _clear() {
        const { items, dots } = this._collectPanelActors();
        this._clearBackground();
        this._clearText(items);
        this._clearWorkspace(dots);
    }

    /**
     * @brief Apply the dynamic panel background as an inline style
     * @param colorHex Hex color string
     * @param opacity Opacity value between 0 and 1
     */
    _applyBackground(colorHex, opacity) {
        const { r, g, b } = this._hexToRgb(colorHex);
        Main.panel.add_style_class_name('visual-tweak-panel');
        Main.panel.set_style(`background-color: rgba(${r}, ${g}, ${b}, ${opacity});`);
    }

    /**
     * @brief Remove the custom style class and clear the inline background
     */
    _clearBackground() {
        Main.panel.remove_style_class_name('visual-tweak-panel');
        const style = Main.panel.get_style();
        if (style) {
            const cleaned = style
                .split(';')
                .map(s => s.trim())
                .filter(s => s && !s.startsWith('background-color'))
                .join('; ');
            Main.panel.set_style(cleaned || null);
        }
    }

    /**
     * @brief Apply the text color to collected labels and icons
     * @param elements Collected St.Label / St.Icon actors
     * @param fgColor Hex color string
     */
    _applyText(elements, fgColor) {
        const style = `color: ${fgColor};`;
        for (const element of elements) {
            element.set_style(style);
        }
    }

    /**
     * @brief Clear the text color style of collected labels and icons
     * @param elements Collected St.Label / St.Icon actors
     */
    _clearText(elements) {
        for (const element of elements) {
            element.set_style(null);
        }
    }

    /**
     * @brief Apply the color to collected workspace dots
     * @param dots Collected workspace-dot actors
     * @param fgColor Hex color string
     */
    _applyWorkspace(dots, fgColor) {
        const style = `background-color: ${fgColor};`;
        for (const dot of dots) {
            dot.set_style(style);
        }
    }

    /**
     * @brief Clear the style of collected workspace dots
     * @param dots Collected workspace-dot actors
     */
    _clearWorkspace(dots) {
        for (const dot of dots) {
            dot.set_style(null);
        }
    }

    /**
     * @brief Convert a hex color string to an rgb object
     * @param hex Hex color string, e.g. #fff or #ffffff
     * @return Object with r, g, b byte values
     */
    _hexToRgb(hex) {
        let value = hex.replace('#', '').trim();
        if (value.length === 3) {
            value = value.split('').map(c => c + c).join('');
        }
        const int = parseInt(value, 16);
        return {
            r: (int >> 16) & 0xff,
            g: (int >> 8) & 0xff,
            b: int & 0xff,
        };
    }

    /**
     * @brief Disconnect all child-added signals that were connected
     */
    _disconnArea() {
        if (this._panelChildId && Main.panel) {
            try {
                Main.panel.disconnect(this._panelChildId);
            } catch (e) {
                logError(e, 'VisualTweak: disconnect panel child-added');
            }
            this._panelChildId = null;
        }

        if (this._childAddedIds) {
            for (const [box, id] of this._childAddedIds) {
                try {
                    box.disconnect(id);
                } catch (e) {
                    logError(e, 'VisualTweak: disconnect box child-added');
                }
            }
            this._childAddedIds.clear();
        }
    }

    /**
     * @brief Disconnect signals, clear styles and release resources
     */
    disable() {
        if (this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = null;
        }

        if (this._idleSourceIds) {
            for (const id of this._idleSourceIds) {
                GLib.Source.remove(id);
            }
            this._idleSourceIds.clear();
            this._idleSourceIds = null;
        }

        this._disconnArea();
        this._clear();

        this._childAddedIds = null;
        this._settings = null;
    }
}
