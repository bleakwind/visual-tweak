/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_clock.js 2026-12-28 02:59:25 Bleakwind Exp $                |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_clock.js.                                    |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class ModuleClock {

    constructor(settings) {
        this._settings = settings;

        this._clockSignalId = null;
        this._clockObject = null;

        this._clockFormatEnableChangedId = null;
        this._clockFormatStringChangedId = null;
    }

    enable() {
        this._clockFormatEnableChangedId = this._settings.connect('changed::clock-format-enable', () => {
            this.apply();
        });
        this._clockFormatStringChangedId = this._settings.connect('changed::clock-format-string', () => {
            this.apply();
        });

        this.apply();
    }

    apply() {
        if (!this._settings) {
            return;
        }

        if (!this._settings.get_boolean('clock-format-enable')) {
            this._clear();
            return;
        }

        this._connectClock();
        this._updateClockText();
    }

    _clear() {
        this._disconnectClock();

        const dateMenu = Main.panel.statusArea?.dateMenu;
        if (!dateMenu) {
            return;
        }

        if (dateMenu._clockDisplay && dateMenu._clock) {
            dateMenu._clockDisplay.text = dateMenu._clock.clock;
        }
    }

    _findClockLabel() {
        const dateMenu = Main.panel.statusArea?.dateMenu;
        return dateMenu?._clockDisplay ?? null;
    }

    _connectClock() {
        const dateMenu = Main.panel.statusArea?.dateMenu;
        if (!dateMenu || !dateMenu._clock) {
            return;
        }
        if (this._clockObject === dateMenu._clock && this._clockSignalId) {
            return;
        }
        this._disconnectClock();

        this._clockObject = dateMenu._clock;
        this._clockSignalId = dateMenu._clock.connect('notify::clock', () => {
            this._updateClockText();
        });
    }

    _disconnectClock() {
        if (this._clockObject && this._clockSignalId) {
            this._clockObject.disconnect(this._clockSignalId);
        }
        this._clockObject = null;
        this._clockSignalId = null;
    }

    _updateClockText() {
        if (!this._settings || !this._settings.get_boolean('clock-format-enable')) {
            return;
        }
        const label = this._findClockLabel();
        if (!label) {
            return;
        }

        const fmt = this._settings.get_string('clock-format-string');
        const now = GLib.DateTime.new_now_local();
        const expected = now.format(fmt) ?? '';

        if (label.text !== expected) {
            label.text = expected;
        }
    }

    disable() {
        if (this._clockFormatEnableChangedId) {
            this._settings.disconnect(this._clockFormatEnableChangedId);
            this._clockFormatEnableChangedId = null;
        }
        if (this._clockFormatStringChangedId) {
            this._settings.disconnect(this._clockFormatStringChangedId);
            this._clockFormatStringChangedId = null;
        }

        this._clear();
        this._settings = null;
    }
}
