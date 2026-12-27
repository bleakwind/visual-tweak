/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: extension.js 2026-12-28 02:36:31 Bleakwind Exp $                   |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is extension.js.                                       |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { ModulePanel } from './module_panel.js';
import { ModuleWindow } from './module_window.js';
import { ModuleDock } from './module_dock.js';
import { ModuleClock } from './module_clock.js';
import { ModuleAppmenu } from './module_appmenu.js';
import { ModuleProxy } from './module_proxy.js';

export default class VisualTweakExtension extends Extension {

    enable() {
        this._settings = this.getSettings();
        this._idleSourceIds = new Set();

        this._modules = [
            new ModulePanel(this._settings),
            new ModuleWindow(this._settings),
            new ModuleDock(this._settings),
            new ModuleClock(this._settings),
            new ModuleAppmenu(this._settings),
            new ModuleProxy(this._settings),
        ];

        for (const module of this._modules) {
            module.enable();
        }

        this._dashOriginalOpacity = null;
        this._dashOriginalReactive = null;
        this._dashDimmed = false;

        this._applyDashDim();

        this._dockShowEnableChangedId = this._settings.connect('changed::dock-show-enable', () => {
            if (this._settings.get_boolean('dock-show-enable')) {
                this._applyDashDim();
            } else {
                this._restoreDash();
            }
        });

        this._overviewShowingId = Main.overview.connect('showing', () => {
            this._onOverviewShowing();
        });

        this._overviewHiddenId = Main.overview.connect('hidden', () => {
            // Defer until the overview hide animation finishes so we don't
            // touch actors mid-transition and leave the dash in a bad state.
            this._addIdle(() => {
                this._onOverviewHidden();
            });
        });
    }

    _applyDashDim() {
        if (!this._settings.get_boolean('dock-show-enable')) {
            return;
        }
        if (this._dashDimmed) {
            return;
        }
        const dash = Main.overview.dash;
        if (!dash) {
            return;
        }
        this._dashOriginalOpacity = dash.opacity;
        this._dashOriginalReactive = dash.reactive;
        dash.opacity = 0;
        dash.reactive = false;
        this._dashDimmed = true;
    }

    _restoreDash() {
        if (!this._dashDimmed) {
            return;
        }
        const dash = Main.overview.dash;
        if (!dash) {
            return;
        }
        dash.opacity = this._dashOriginalOpacity;
        dash.reactive = this._dashOriginalReactive;
        this._dashDimmed = false;
        this._dashOriginalOpacity = null;
        this._dashOriginalReactive = null;
    }

    _addIdle(callback) {
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._idleSourceIds.delete(id);
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._idleSourceIds.add(id);
    }

    _onOverviewShowing() {
        if (this._dashDimmed) {
            // Shell resets the dash state every time the overview opens,
            // so dim it again here.
            const dash = Main.overview.dash;
            if (dash) {
                dash.opacity = 0;
                dash.reactive = false;
            }
        }

        for (const module of this._modules) {
            module.onOverviewShowing?.();
        }
    }

    _onOverviewHidden() {
        for (const module of this._modules) {
            module.onOverviewHidden?.();
        }
    }

    disable() {
        if (this._dockShowEnableChangedId) {
            this._settings.disconnect(this._dockShowEnableChangedId);
            this._dockShowEnableChangedId = null;
        }

        if (this._overviewShowingId) {
            Main.overview.disconnect(this._overviewShowingId);
            this._overviewShowingId = null;
        }

        if (this._overviewHiddenId) {
            Main.overview.disconnect(this._overviewHiddenId);
            this._overviewHiddenId = null;
        }

        if (this._idleSourceIds) {
            for (const id of this._idleSourceIds) {
                GLib.Source.remove(id);
            }
            this._idleSourceIds = null;
        }

        this._restoreDash();

        for (const module of this._modules) {
            module.disable();
        }

        this._modules = null;

        this._settings = null;
    }
}
