/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_window.js 2026-12-28 02:59:53 Bleakwind Exp $               |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_window.js.                                   |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export class ModuleWindow {

    constructor(settings) {
        this._settings = settings;

        this._openAnimations = new Map();
        this._openPending = new Set();
        this._closeAnimations = new Map();
        this._closePending = new Set();
        this._settingsOpenEnableChangedId = null;
        this._settingsOpenTypeChangedId = null;
        this._settingsCloseEnableChangedId = null;
        this._settingsCloseTypeChangedId = null;
        this._settingsMinimizeEnableChangedId = null;
        this._settingsMinimizeTypeChangedId = null;
        this._settingsUnminimizeEnableChangedId = null;
        this._settingsUnminimizeTypeChangedId = null;
        this._hooked = false;

        this._origShouldAnimateActor = null;
        this._origCompletedMap = null;
        this._origCompletedDestroy = null;
        this._origCompletedMinimize = null;
        this._origCompletedUnminimize = null;
        this._minimizeSignalId = null;
        this._unminimizeSignalId = null;
    }

    enable() {
        this._settingsOpenEnableChangedId = this._settings.connect('changed::window-open-enable', () => {
            this.apply();
        });
        this._settingsOpenTypeChangedId = this._settings.connect('changed::window-open-type', () => {
            this.apply();
        });
        this._settingsCloseEnableChangedId = this._settings.connect('changed::window-close-enable', () => {
            this.apply();
        });
        this._settingsCloseTypeChangedId = this._settings.connect('changed::window-close-type', () => {
            this.apply();
        });
        this._settingsMinimizeEnableChangedId = this._settings.connect('changed::window-minimize-enable', () => {
            this.apply();
        });
        this._settingsMinimizeTypeChangedId = this._settings.connect('changed::window-minimize-type', () => {
            this.apply();
        });
        this._settingsUnminimizeEnableChangedId = this._settings.connect('changed::window-unminimize-enable', () => {
            this.apply();
        });
        this._settingsUnminimizeTypeChangedId = this._settings.connect('changed::window-unminimize-type', () => {
            this.apply();
        });

        this.apply();
    }

    apply() {
        if (!this._settings) {
            return;
        }

        this._installHook();

        if (!this._settings.get_boolean('window-open-enable')) {
            for (const [, anim] of this._openAnimations) {
                anim.cancel();
            }
            this._openAnimations.clear();
            this._openPending.clear();
        }

        if (!this._settings.get_boolean('window-close-enable')) {
            for (const [, anim] of this._closeAnimations) {
                anim.cancel();
            }
            this._closeAnimations.clear();
            this._closePending.clear();
        }
    }

    disable() {
        if (this._settingsOpenEnableChangedId) {
            this._settings.disconnect(this._settingsOpenEnableChangedId);
            this._settingsOpenEnableChangedId = null;
        }
        if (this._settingsOpenTypeChangedId) {
            this._settings.disconnect(this._settingsOpenTypeChangedId);
            this._settingsOpenTypeChangedId = null;
        }
        if (this._settingsCloseEnableChangedId) {
            this._settings.disconnect(this._settingsCloseEnableChangedId);
            this._settingsCloseEnableChangedId = null;
        }
        if (this._settingsCloseTypeChangedId) {
            this._settings.disconnect(this._settingsCloseTypeChangedId);
            this._settingsCloseTypeChangedId = null;
        }
        if (this._settingsMinimizeEnableChangedId) {
            this._settings.disconnect(this._settingsMinimizeEnableChangedId);
            this._settingsMinimizeEnableChangedId = null;
        }
        if (this._settingsMinimizeTypeChangedId) {
            this._settings.disconnect(this._settingsMinimizeTypeChangedId);
            this._settingsMinimizeTypeChangedId = null;
        }
        if (this._settingsUnminimizeEnableChangedId) {
            this._settings.disconnect(this._settingsUnminimizeEnableChangedId);
            this._settingsUnminimizeEnableChangedId = null;
        }
        if (this._settingsUnminimizeTypeChangedId) {
            this._settings.disconnect(this._settingsUnminimizeTypeChangedId);
            this._settingsUnminimizeTypeChangedId = null;
        }
        this._uninstallHook();
        this._cancelAllAnimations();
        this._settings = null;
    }

    _installHook() {
        if (this._hooked) {
            return;
        }

        const self = this;
        const shellwm = Main.wm._shellwm;
        if (!shellwm) {
            return;
        }

        if (!this._origShouldAnimateActor) {
            this._origShouldAnimateActor = Main.wm._shouldAnimateActor;
            Main.wm._shouldAnimateActor = function (actor, forAnimation) {
                // Shell has no public API for which animation is being queried;
                // match the internal caller so our effect does not stack on the default one.
                const stack = new Error().stack || '';
                if (stack.indexOf('_minimizeWindow') !== -1 ||
                    stack.indexOf('_unminimizeWindow') !== -1) {
                    return false;
                }
                const result = self._origShouldAnimateActor.call(this, actor, forAnimation);
                const isOpen = Array.isArray(forAnimation)
                    ? forAnimation.includes(0)
                    : forAnimation === 0;
                const isClose = Array.isArray(forAnimation)
                    ? forAnimation.includes(4)
                    : forAnimation === 4;
                if (isOpen && self._settings.get_boolean('window-open-enable')) {
                    return true;
                }
                if (isClose && self._settings.get_boolean('window-close-enable')) {
                    return true;
                }
                return result;
            };
        }

        if (!this._origCompletedMap) {
            this._origCompletedMap = shellwm.completed_map;
            shellwm.completed_map = function (actor) {
                if (!self._settings.get_boolean('window-open-enable')) {
                    return self._origCompletedMap.call(this, actor);
                }

                const win = actor ? actor.meta_window : null;
                const wtype = win ? win.get_window_type() : -1;
                if (!win ||
                    (wtype !== Meta.WindowType.NORMAL &&
                     wtype !== Meta.WindowType.DIALOG &&
                     wtype !== Meta.WindowType.MODAL_DIALOG)) {
                    return self._origCompletedMap.call(this, actor);
                }

                if (self._openPending.has(actor)) {
                    return self._origCompletedMap.call(this, actor);
                }

                self._takeoverMap(this, actor);
            };
        }

        if (!this._origCompletedDestroy) {
            this._origCompletedDestroy = shellwm.completed_destroy;
            shellwm.completed_destroy = function (actor) {
                if (!self._settings.get_boolean('window-close-enable')) {
                    return self._origCompletedDestroy.call(this, actor);
                }

                const win = actor ? actor.meta_window : null;
                const wtype = win ? win.get_window_type() : -1;
                if (!win ||
                    (wtype !== Meta.WindowType.NORMAL &&
                     wtype !== Meta.WindowType.DIALOG &&
                     wtype !== Meta.WindowType.MODAL_DIALOG)) {
                    return self._origCompletedDestroy.call(this, actor);
                }

                if (self._closePending.has(actor)) {
                    return self._origCompletedDestroy.call(this, actor);
                }

                self._takeoverDestroy(this, actor);
            };
        }

        if (!this._origCompletedMinimize) {
            this._origCompletedMinimize = shellwm.completed_minimize;
            shellwm.original_completed_minimize = this._origCompletedMinimize;
            shellwm.completed_minimize = function () { return; };
        }

        if (!this._origCompletedUnminimize) {
            this._origCompletedUnminimize = shellwm.completed_unminimize;
            shellwm.original_completed_unminimize = this._origCompletedUnminimize;
            shellwm.completed_unminimize = function () { return; };
        }

        this._minimizeSignalId = global.window_manager.connect('minimize', (wm, actor) => {
            if (Main.overview.visible || !self._settings.get_boolean('window-minimize-enable')) {
                self._origCompletedMinimize.call(shellwm, actor);
                return;
            }

            const type = self._settings.get_string('window-minimize-type');
            const iconGeom = self._getIconGeometry(actor);
            self._destroyActorEffect(actor);

            if (type === 'scale') {
                actor.add_effect_with_name(
                    'visual-tweak-window-minimize',
                    new WindowMinimizeScale(actor, iconGeom)
                );
            } else {
                actor.add_effect_with_name(
                    'visual-tweak-window-minimize',
                    new WindowMinimizeGenie(actor, iconGeom)
                );
            }
        });

        this._unminimizeSignalId = global.window_manager.connect('unminimize', (wm, actor) => {
            actor.show();

            if (Main.overview.visible || !self._settings.get_boolean('window-unminimize-enable')) {
                self._origCompletedUnminimize.call(shellwm, actor);
                return;
            }

            const type = self._settings.get_string('window-unminimize-type');
            const iconGeom = self._getIconGeometry(actor);
            self._destroyActorEffect(actor);

            if (type === 'scale') {
                actor.add_effect_with_name(
                    'visual-tweak-window-unminimize',
                    new WindowUnminimizeScale(actor, iconGeom)
                );
            } else {
                actor.add_effect_with_name(
                    'visual-tweak-window-unminimize',
                    new WindowUnminimizeGenie(actor, iconGeom)
                );
            }
        });

        this._hooked = true;
    }

    _uninstallHook() {
        if (!this._hooked) {
            return;
        }
        const shellwm = Main.wm._shellwm;

        if (this._origShouldAnimateActor) {
            Main.wm._shouldAnimateActor = this._origShouldAnimateActor;
            this._origShouldAnimateActor = null;
        }

        if (shellwm && this._origCompletedMap) {
            shellwm.completed_map = this._origCompletedMap;
            this._origCompletedMap = null;
        }

        if (shellwm && this._origCompletedDestroy) {
            shellwm.completed_destroy = this._origCompletedDestroy;
            this._origCompletedDestroy = null;
        }

        if (shellwm && this._origCompletedMinimize) {
            shellwm.completed_minimize = this._origCompletedMinimize;
            this._origCompletedMinimize = null;
        }

        if (shellwm && this._origCompletedUnminimize) {
            shellwm.completed_unminimize = this._origCompletedUnminimize;
            this._origCompletedUnminimize = null;
        }

        if (this._minimizeSignalId) {
            global.window_manager.disconnect(this._minimizeSignalId);
            this._minimizeSignalId = null;
        }

        if (this._unminimizeSignalId) {
            global.window_manager.disconnect(this._unminimizeSignalId);
            this._unminimizeSignalId = null;
        }

        global.get_window_actors().forEach((actor) => {
            this._destroyActorEffect(actor);
        });

        this._hooked = false;
    }

    _takeoverMap(shellwm, actor) {
        this._openPending.add(actor);

        const type = this._settings.get_string('window-open-type');
        const effect = this._createOpenEffect(type, actor);
        if (!effect) {
            this._openPending.delete(actor);
            this._origCompletedMap.call(shellwm, actor);
            return;
        }

        const anim = this._runAnimation(actor, effect, 300, () => {
            this._openPending.delete(actor);
            this._openAnimations.delete(actor);
        });

        this._openAnimations.set(actor, anim);
        this._origCompletedMap.call(shellwm, actor);
    }

    _takeoverDestroy(shellwm, actor) {
        this._closePending.add(actor);

        const type = this._settings.get_string('window-close-type');
        const effect = this._createCloseEffect(type, actor);
        if (!effect) {
            this._closePending.delete(actor);
            this._origCompletedDestroy.call(shellwm, actor);
            return;
        }

        const anim = this._runAnimation(actor, effect, 300, () => {
            this._closePending.delete(actor);
            this._closeAnimations.delete(actor);
            this._origCompletedDestroy.call(shellwm, actor);
        });

        this._closeAnimations.set(actor, anim);
    }

    _runAnimation(actor, effect, durationMs, onDone) {
        const orig = this._saveActorState(actor);

        effect.apply(0);

        const startTime = GLib.get_monotonic_time();
        let finished = false;
        let tickId = 0;

        const finish = () => {
            if (finished) {
                return;
            }
            finished = true;

            if (tickId) {
                GLib.Source.remove(tickId);
                tickId = 0;
            }

            effect.teardown();
            this._restoreActorState(actor, orig);
            onDone();
        };

        tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            if (finished) {
                return GLib.SOURCE_REMOVE;
            }
            const elapsedMs = (GLib.get_monotonic_time() - startTime) / 1000;
            const p = Math.min(1, elapsedMs / durationMs);

            effect.apply(p);

            if (p >= 1) {
                finish();
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });

        return { cancel: finish };
    }

    _saveActorState(actor) {
        return {
            sx: actor.scale_x,
            sy: actor.scale_y,
            op: actor.opacity,
            px: actor.pivot_point.x,
            py: actor.pivot_point.y,
            ty: actor.translation_y,
        };
    }

    _restoreActorState(actor, orig) {
        actor.scale_x = orig.sx;
        actor.scale_y = orig.sy;
        actor.opacity = orig.op;
        actor.pivot_point.x = orig.px;
        actor.pivot_point.y = orig.py;
        actor.translation_y = orig.ty;
    }

    _createOpenEffect(type, actor) {
        if (type === 'tv') {
            return new WindowOpenTV(actor);
        }
        if (type === 'blinds') {
            return new WindowOpenBlinds(actor);
        }
        return null;
    }

    _createCloseEffect(type, actor) {
        if (type === 'tv') {
            return new WindowCloseTV(actor);
        }
        if (type === 'blinds') {
            return new WindowCloseBlinds(actor);
        }
        return null;
    }

    _cancelAllAnimations() {
        const open = [...this._openAnimations.values()];
        this._openAnimations.clear();
        this._openPending.clear();
        for (const anim of open) {
            anim.cancel();
        }

        const close = [...this._closeAnimations.values()];
        this._closeAnimations.clear();
        this._closePending.clear();
        for (const anim of close) {
            anim.cancel();
        }
    }

    _destroyActorEffect(actor) {
        if (!actor) {
            return;
        }
        const e1 = actor.get_effect('visual-tweak-window-minimize');
        if (e1) {
            e1.destroy();
        }
        const e2 = actor.get_effect('visual-tweak-window-unminimize');
        if (e2) {
            e2.destroy();
        }
    }

    _getIconGeometry(actor) {
        const win = actor ? actor.meta_window : null;
        if (win) {
            const icon = this._parseIconGeometry(win.get_icon_geometry());
            if (icon) {
                return icon;
            }
        }
        const monitor = Main.layoutManager.monitors[0];
        if (monitor) {
            return {
                x: monitor.x + monitor.width / 2,
                y: monitor.y + monitor.height,
                width: 0,
                height: 0,
            };
        }
        return { x: 0, y: 0, width: 0, height: 0 };
    }

    _parseIconGeometry(res) {
        if (!res) {
            return null;
        }
        if (Array.isArray(res)) {
            // GNOME 45+ returns [isValid, Mtk.Rectangle]; legacy returns [x, y, width, height]
            if (res.length >= 2 && res[1] && typeof res[1] === 'object') {
                const r = res[1];
                const x = Number(r.x);
                const y = Number(r.y);
                if (Number.isFinite(x) && Number.isFinite(y)) {
                    return {
                        x,
                        y,
                        width: Number(r.width) || 0,
                        height: Number(r.height) || 0,
                    };
                }
            }
            if (res.length >= 4) {
                return {
                    x: Number(res[0]),
                    y: Number(res[1]),
                    width: Number(res[2]),
                    height: Number(res[3]),
                };
            }
            return null;
        }
        const x = Number(res.x);
        const y = Number(res.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
            return null;
        }
        return {
            x,
            y,
            width: Number(res.width) || 0,
            height: Number(res.height) || 0,
        };
    }
}

// ====== TV ======

class WindowTVBase {

    constructor(actor) {
        this._actor = actor;
        this._geom = this._readGeometry(actor);
        this._beam = null;
        this._beamAdded = false;
    }

    _readGeometry(actor) {
        const win = actor ? actor.meta_window : null;
        if (win) {
            const rect = win.get_frame_rect();
            if (rect && rect.width > 0 && rect.height > 0) {
                return { w: rect.width, h: rect.height, ax: rect.x, ay: rect.y };
            }
        }
        let [w, h] = actor.get_transformed_size();
        let [ax, ay] = actor.get_transformed_position();
        return { w, h, ax, ay };
    }

    _ensureBeam(width, height) {
        if (this._beam) {
            return;
        }
        this._beam = new St.Widget({
            style: 'background-color: #ffffff;',
            x: 0,
            y: 0,
            width,
            height,
            opacity: 0,
        });
        global.window_group.add_child(this._beam);
        this._beamAdded = true;
    }

    teardown() {
        if (!this._beamAdded || !this._beam) {
            return;
        }
        this._beam.destroy();
        this._beam = null;
        this._beamAdded = false;
    }
}

class WindowOpenTV extends WindowTVBase {

    apply(p) {
        this._actor.pivot_point.x = 0.5;
        this._actor.pivot_point.y = 0.5;

        if (!this._beam) {
            this._ensureBeam(1, 3);
        }

        const { w, h, ax, ay } = this._geom;
        const centerX = ax + w / 2;
        const centerY = ay + h / 2;

        let sx = 1.0;
        let sy = 1.0;

        if (p < 0.20) {
            const t = p / 0.20;
            const eased = 1.0 - Math.pow(1.0 - t, 2);

            sy = 0.001;
            sx = Math.max(0.001, eased);

            const lineW = Math.max(2, w * eased);
            const lineH = 3;

            this._beam.set_position(
                Math.round(centerX - lineW / 2),
                Math.round(centerY - lineH / 2)
            );
            this._beam.set_size(Math.round(lineW), lineH);
            this._beam.opacity = 255;

            this._actor.opacity = 0;
        } else {
            const t = (p - 0.20) / 0.80;
            const eased = 1.0 - Math.pow(1.0 - t, 2);

            sy = Math.max(0.001, eased);
            sx = 1.0;

            const lineW = w;
            const lineH = 3;

            this._beam.set_position(
                Math.round(centerX - lineW / 2),
                Math.round(centerY - lineH / 2)
            );
            this._beam.set_size(Math.round(lineW), lineH);

            let beamOpacity;
            if (t < 0.3) {
                beamOpacity = 255;
            } else {
                const fade = (t - 0.3) / 0.7;
                beamOpacity = Math.round(255 * (1.0 - fade));
            }
            this._beam.opacity = beamOpacity;

            let actorOpacity;
            if (t < 0.1) {
                actorOpacity = Math.round(255 * (t / 0.1));
            } else {
                actorOpacity = 255;
            }
            this._actor.opacity = actorOpacity;
        }

        this._actor.scale_x = sx;
        this._actor.scale_y = sy;
        this._actor.translation_y = h * (1.0 - sy) / 2.0;
    }
}

class WindowCloseTV extends WindowTVBase {

    apply(p) {
        this._actor.pivot_point.x = 0.5;
        this._actor.pivot_point.y = 0.5;

        if (!this._beam) {
            this._ensureBeam(Math.max(1, Math.round(this._geom.w)), 0);
        }

        const { w, h, ax, ay } = this._geom;
        const centerX = ax + w / 2;
        const centerY = ay + h / 2;

        let sx = 1.0;
        let sy = 1.0;

        if (p < 0.7) {
            const t = p / 0.7;
            const eased = t * t;
            sy = Math.max(0.001, 1.0 - eased);
            sx = 1.0;

            const lineH = Math.max(2, h * sy);
            this._beam.set_position(
                Math.round(ax),
                Math.round(centerY - lineH / 2)
            );
            this._beam.set_size(Math.max(1, Math.round(w)), Math.round(lineH));
            this._beam.opacity = Math.round(255 * Math.min(1, t * 3));

            this._actor.opacity = 255;
        } else {
            const t = (p - 0.7) / 0.3;
            const eased = 1.0 - Math.pow(1.0 - t, 2);

            sy = 0.001;
            sx = Math.max(0.001, 1.0 - eased);

            const lineW = Math.max(2, w * (1.0 - eased));
            const lineH = Math.max(2, 3 * (1.0 - eased * 0.5));

            this._beam.set_position(
                Math.round(centerX - lineW / 2),
                Math.round(centerY - lineH / 2)
            );
            this._beam.set_size(Math.round(lineW), Math.round(lineH));
            this._beam.opacity = Math.round(255 * (1.0 - t * t));

            this._actor.opacity = Math.round(255 * (1.0 - t));
        }

        this._actor.scale_x = sx;
        this._actor.scale_y = sy;
        this._actor.translation_y = 0;
    }
}

// ====== Blinds ======

class WindowBlindsBase {

    constructor(actor) {
        this._actor = actor;
        this._geom = this._readGeometry(actor);
        this._blades = null;
        this._bladeCount = 8;
        this._bladesAdded = false;
    }

    _readGeometry(actor) {
        const win = actor ? actor.meta_window : null;
        if (win) {
            const rect = win.get_frame_rect();
            if (rect && rect.width > 0 && rect.height > 0) {
                return { w: rect.width, h: rect.height, ax: rect.x, ay: rect.y };
            }
        }
        let [w, h] = actor.get_transformed_size();
        let [ax, ay] = actor.get_transformed_position();
        return { w, h, ax, ay };
    }

    _ensureBlades(useGeometry) {
        if (this._blades) {
            return;
        }
        const { w, h, ax, ay } = this._geom;
        const N = this._bladeCount;
        const bladeH = h / N;
        this._blades = [];
        for (let i = 0; i < N * 2; i++) {
            const x = useGeometry ? Math.round(ax) : 0;
            const y = useGeometry ? Math.round(ay + Math.floor(i / 2) * bladeH) : 0;
            const width = useGeometry ? Math.max(1, Math.round(w)) : 1;
            const bar = new St.Widget({
                style: 'background-color: #000000;',
                x,
                y,
                width,
                height: 0,
                opacity: 0,
            });
            global.window_group.add_child(bar);
            this._blades.push(bar);
        }
        this._bladesAdded = true;
    }

    teardown() {
        if (!this._bladesAdded || !this._blades) {
            return;
        }
        for (const bar of this._blades) {
            bar.destroy();
        }
        this._blades = null;
        this._bladesAdded = false;
    }
}

class WindowOpenBlinds extends WindowBlindsBase {

    apply(p) {
        this._actor.pivot_point.x = 0.5;
        this._actor.pivot_point.y = 0.5;

        if (!this._blades) {
            this._ensureBlades(false);
        }

        const { w, h, ax, ay } = this._geom;
        const N = this._bladeCount;
        const bladeH = h / N;

        const t = p * p;
        const finalLineH = 2.0;

        for (let i = 0; i < N; i++) {
            const bladeTop = ay + i * bladeH;

            const visibleH = finalLineH + (bladeH - finalLineH) * t;
            const blackH = Math.max(0, (bladeH - visibleH) / 2);

            const topBar = this._blades[i * 2];
            const bottomBar = this._blades[i * 2 + 1];

            topBar.set_position(Math.round(ax), Math.round(bladeTop));
            topBar.set_size(Math.round(w), Math.round(blackH));

            bottomBar.set_position(
                Math.round(ax),
                Math.round(bladeTop + bladeH - blackH)
            );
            bottomBar.set_size(Math.round(w), Math.round(blackH));

            let barOpacity = 255;
            if (p < 0.15) {
                const fade = p / 0.15;
                barOpacity = Math.round(255 * fade);
            }
            topBar.opacity = barOpacity;
            bottomBar.opacity = barOpacity;
        }

        if (p < 0.15) {
            const fade = p / 0.15;
            this._actor.opacity = Math.round(255 * fade);
        } else {
            this._actor.opacity = 255;
        }
    }
}

class WindowCloseBlinds extends WindowBlindsBase {

    apply(p) {
        this._actor.pivot_point.x = 0.5;
        this._actor.pivot_point.y = 0.5;

        if (!this._blades) {
            this._ensureBlades(true);
        }

        const { w, h, ax, ay } = this._geom;
        const N = this._bladeCount;
        const bladeH = h / N;

        const t = 1.0 - Math.pow(1.0 - p, 2);
        const finalLineH = 2.0;

        for (let i = 0; i < N; i++) {
            const bladeTop = ay + i * bladeH;

            const visibleH = bladeH + (finalLineH - bladeH) * t;
            const blackH = Math.max(0, (bladeH - visibleH) / 2);

            const topBar = this._blades[i * 2];
            const bottomBar = this._blades[i * 2 + 1];

            topBar.set_position(Math.round(ax), Math.round(bladeTop));
            topBar.set_size(Math.round(w), Math.round(blackH));

            bottomBar.set_position(
                Math.round(ax),
                Math.round(bladeTop + bladeH - blackH)
            );
            bottomBar.set_size(Math.round(w), Math.round(blackH));

            let barOpacity = 255;
            if (p > 0.85) {
                const fade = (p - 0.85) / 0.15;
                barOpacity = Math.round(255 * (1.0 - fade));
            }
            topBar.opacity = barOpacity;
            bottomBar.opacity = barOpacity;
        }

        if (p > 0.85) {
            const fade = (p - 0.85) / 0.15;
            this._actor.opacity = Math.round(255 * (1.0 - fade));
        } else {
            this._actor.opacity = 255;
        }

        this._actor.scale_x = 1.0;
        this._actor.scale_y = 1.0;
        this._actor.translation_y = 0;
    }
}

// ====== Genie ======

const WindowGenieBase = GObject.registerClass(
    class WindowGenieBase extends Clutter.DeformEffect {

        _init(actor, icoGeom = null) {
            super._init();

            this._actor = actor;
            this._icoSrce = icoGeom;
            this._isReady = false;

            this._winRect = { x: 0, y: 0, w: 0, h: 0 };
            this._monRect = { x: 0, y: 0, w: 0, h: 0 };
            this._icoRect = { x: 0, y: 0, w: 0, h: 0 };
            this._dockSide = St.Side.BOTTOM;

            this._progress = 0;

            this._duration = 500;
            this._curvature = 0.45;
            this._rowStagger = 0.55;
            this._narrowBias = 0.25;
            this._edgeThres = 60;
            this._minSeparate = 2;

            this._timeline = null;
            this._frameSigId = null;
            this._compleSigId = null;

            this.set_n_tiles(32, 32);
        }

        vfunc_set_actor(actor) {
            super.vfunc_set_actor(actor);

            if (!this._actor || this._isReady) {
                return;
            }
            this._isReady = true;

            const metaWin = this._actor.meta_window;
            if (!metaWin) {
                return;
            }

            const mon = Main.layoutManager.monitors[metaWin.get_monitor()];
            this._monRect = {
                x: mon.x,
                y: mon.y,
                w: mon.width,
                h: mon.height,
            };

            const frm = metaWin.get_frame_rect();
            this._winRect = {
                x: frm.x,
                y: frm.y,
                w: frm.width,
                h: frm.height,
            };

            if (this._icoSrce) {
                this._icoRect = {
                    x: this._icoSrce.x,
                    y: this._icoSrce.y,
                    w: this._icoSrce.width || 0,
                    h: this._icoSrce.height || 0,
                };
            } else {
                this._icoRect = {
                    x: this._monRect.x + this._monRect.w / 2,
                    y: this._monRect.y + this._monRect.h,
                    w: 0,
                    h: 0,
                };
            }

            this._winRect.x -= this._monRect.x;
            this._winRect.y -= this._monRect.y;
            this._icoRect.x -= this._monRect.x;
            this._icoRect.y -= this._monRect.y;

            const monWid = this._monRect.w;
            const monHei = this._monRect.h;

            if (this._icoRect.y + this._icoRect.h >= monHei - this._edgeThres) {
                this._dockSide = St.Side.BOTTOM;
                this._icoRect.y = monHei;
                this._icoRect.h = 0;
            } else if (this._icoRect.x <= this._edgeThres) {
                this._dockSide = St.Side.LEFT;
                this._icoRect.x = 0;
                this._icoRect.w = 0;
            } else if (this._icoRect.x + this._icoRect.w >= monWid - this._edgeThres) {
                this._dockSide = St.Side.RIGHT;
                this._icoRect.x = monWid;
                this._icoRect.w = 0;
            } else {
                this._dockSide = St.Side.TOP;
                this._icoRect.y = 0;
                this._icoRect.h = 0;
            }

            this._timeline = new Clutter.Timeline({
                actor: this._actor,
                duration: this._duration,
            });
            this._frameSigId = this._timeline.connect('new-frame', () => this._onTick());
            this._compleSigId = this._timeline.connect('completed', () => this.destroy());
            this._timeline.start();
        }

        vfunc_modify_paint_volume(paintVolume) {
            return false;
        }

        vfunc_deform_vertex(actWid, actHei, vertex) {
            if (!this._isReady) {
                return;
            }

            const winWid = this._winRect.w;
            const winHei = this._winRect.h;
            const icoWid = this._icoRect.w;
            const icoHei = this._icoRect.h;

            const isVertical = (this._dockSide === St.Side.BOTTOM || this._dockSide === St.Side.TOP);

            if (isVertical) {
                const along = vertex.ty;
                const across = vertex.tx;
                const towardIco = (this._dockSide === St.Side.BOTTOM);
                const proxToIco = towardIco ? along : 1 - along;

                const staggerSpan = Math.max(this._rowStagger, 1e-6);
                const rawRowProg = Math.min(1, Math.max(0, (this._progress - (1 - proxToIco) * staggerSpan) / staggerSpan));
                const rowProg = rawRowProg * rawRowProg * (3 - 2 * rawRowProg);

                const icoAnchorY = this._icoRect.y - this._winRect.y;
                const localY = vertex.ty * actHei;
                const finalY = localY + (icoAnchorY - localY) * rowProg;

                const winLeftX = 0;
                const winRightX = winWid;
                let icoLeftX = this._icoRect.x - this._winRect.x;
                let icoRightX = (this._icoRect.x + icoWid) - this._winRect.x;
                const icoCenterX = (icoLeftX + icoRightX) / 2;

                if (icoRightX - icoLeftX < this._minSeparate) {
                    icoLeftX = icoCenterX - this._minSeparate / 2;
                    icoRightX = icoCenterX + this._minSeparate / 2;
                }

                const narrowFactor = this._narrowBias * proxToIco;
                icoLeftX += (icoCenterX - icoLeftX) * narrowFactor;
                icoRightX += (icoCenterX - icoRightX) * narrowFactor;

                const ctlLeftMidX = (winLeftX + icoLeftX) / 2;
                const ctlRightMidX = (winRightX + icoRightX) / 2;
                const ctlLeftX = ctlLeftMidX + Math.abs(icoLeftX - winLeftX) * this._curvature;
                const ctlRightX = ctlRightMidX - Math.abs(icoRightX - winRightX) * this._curvature;

                const oneMinusT = 1 - rowProg;
                const leftEdgeX = oneMinusT * oneMinusT * winLeftX + 2 * oneMinusT * rowProg * ctlLeftX + rowProg * rowProg * icoLeftX;
                const rightEdgeX = oneMinusT * oneMinusT * winRightX + 2 * oneMinusT * rowProg * ctlRightX + rowProg * rowProg * icoRightX;

                const finalX = leftEdgeX + (rightEdgeX - leftEdgeX) * across;

                vertex.x = finalX * (actWid / winWid);
                vertex.y = finalY * (actHei / winHei);
            } else {
                const along = vertex.tx;
                const across = vertex.ty;
                const towardIco = (this._dockSide === St.Side.RIGHT);
                const proxToIco = towardIco ? along : 1 - along;

                const staggerSpan = Math.max(this._rowStagger, 1e-6);
                const rawRowProg = Math.min(1, Math.max(0, (this._progress - (1 - proxToIco) * staggerSpan) / staggerSpan));
                const rowProg = rawRowProg * rawRowProg * (3 - 2 * rawRowProg);

                const icoAnchorX = this._icoRect.x - this._winRect.x;
                const localX = vertex.tx * actWid;
                const finalX = localX + (icoAnchorX - localX) * rowProg;

                const winTopY = 0;
                const winBottomY = winHei;
                let icoTopY = this._icoRect.y - this._winRect.y;
                let icoBottomY = (this._icoRect.y + icoHei) - this._winRect.y;
                const icoCenterY = (icoTopY + icoBottomY) / 2;

                if (icoBottomY - icoTopY < this._minSeparate) {
                    icoTopY = icoCenterY - this._minSeparate / 2;
                    icoBottomY = icoCenterY + this._minSeparate / 2;
                }

                const narrowFactor = this._narrowBias * proxToIco;
                icoTopY += (icoCenterY - icoTopY) * narrowFactor;
                icoBottomY += (icoCenterY - icoBottomY) * narrowFactor;

                const ctlTopMidY = (winTopY + icoTopY) / 2;
                const ctlBottomMidY = (winBottomY + icoBottomY) / 2;
                const ctlTopY = ctlTopMidY + Math.abs(icoTopY - winTopY) * this._curvature;
                const ctlBottomY = ctlBottomMidY - Math.abs(icoBottomY - winBottomY) * this._curvature;

                const oneMinusT = 1 - rowProg;
                const topEdgeY = oneMinusT * oneMinusT * winTopY + 2 * oneMinusT * rowProg * ctlTopY + rowProg * rowProg * icoTopY;
                const bottomEdgeY = oneMinusT * oneMinusT * winBottomY + 2 * oneMinusT * rowProg * ctlBottomY + rowProg * rowProg * icoBottomY;

                const finalY = topEdgeY + (bottomEdgeY - topEdgeY) * across;

                vertex.x = finalX * (actWid / winWid);
                vertex.y = finalY * (actHei / winHei);
            }
        }
    }
);

const WindowMinimizeGenie = GObject.registerClass(
    {
        GTypeName: 'VisualTweakWindowMinimizeGenie',
    },
    class WindowMinimizeGenie extends WindowGenieBase {

        _onTick() {
            if (!this._timeline) {
                return;
            }
            this._progress = this._timeline.get_progress();

            this._actor.get_parent().queue_redraw();
            this.invalidate();
        }

        destroy() {
            if (this._timeline) {
                if (this._frameSigId) {
                    this._timeline.disconnect(this._frameSigId);
                    this._frameSigId = null;
                }
                if (this._compleSigId) {
                    this._timeline.disconnect(this._compleSigId);
                    this._compleSigId = null;
                }
                this._timeline = null;
            }

            const act = this.get_actor();
            if (act) {
                act.remove_effect(this);
                act.hide();
            }

            const shellWm = Main.wm._shellwm;
            if (shellWm.original_completed_minimize) {
                shellWm.original_completed_minimize(act);
            }

            this._actor = null;
        }
    }
);

const WindowUnminimizeGenie = GObject.registerClass(
    {
        GTypeName: 'VisualTweakWindowUnminimizeGenie',
    },
    class WindowUnminimizeGenie extends WindowGenieBase {

        _onTick() {
            if (!this._timeline) {
                return;
            }
            const timelineProg = this._timeline.get_progress();
            this._progress = 1 - timelineProg;

            this._actor.get_parent().queue_redraw();
            this.invalidate();
        }

        destroy() {
            if (this._timeline) {
                if (this._frameSigId) {
                    this._timeline.disconnect(this._frameSigId);
                    this._frameSigId = null;
                }
                if (this._compleSigId) {
                    this._timeline.disconnect(this._compleSigId);
                    this._compleSigId = null;
                }
                this._timeline = null;
            }

            const act = this.get_actor();
            if (act) {
                act.remove_effect(this);
                act.show();
                act.opacity = 255;
            }

            const shellWm = Main.wm._shellwm;
            if (shellWm.original_completed_unminimize) {
                shellWm.original_completed_unminimize(act);
            }

            this._actor = null;
        }
    }
);

// ====== Scale ======

const WindowScaleBase = GObject.registerClass(
    class WindowScaleBase extends Clutter.DeformEffect {

        _init(actor, icoGeom = null) {
            super._init();
            this._actor = actor;
            this._icon = icoGeom;
            this._initialized = false;

            this._px = 0;
            this._py = 0;
            this._actorW = 1;
            this._actorH = 1;

            this._progress = 0;

            this._timerId = null;
            this._newFrameEvent = null;
            this._completedEvent = null;

            this.set_n_tiles(2, 2);
        }

        vfunc_set_actor(actor) {
            super.vfunc_set_actor(actor);
            if (!this._actor || this._initialized) {
                return;
            }
            this._initialized = true;

            const win = this._actor.meta_window;
            if (!win) {
                return;
            }

            const rect = win.get_frame_rect();
            const ax = rect.x;
            const ay = rect.y;
            const aw = rect.width;
            const ah = rect.height;
            if (aw <= 0 || ah <= 0) {
                return;
            }

            let iconCx, iconCy;
            if (this._icon) {
                iconCx = this._icon.x + (this._icon.width || 0) / 2;
                iconCy = this._icon.y + (this._icon.height || 0) / 2;
            } else {
                const monitor = Main.layoutManager.monitors[win.get_monitor()];
                iconCx = monitor.x + monitor.width / 2;
                iconCy = monitor.y + monitor.height;
            }

            this._actorW = aw;
            this._actorH = ah;
            this._px = iconCx - ax;
            this._py = iconCy - ay;

            this._timerId = new Clutter.Timeline({ actor: this._actor, duration: 300 });
            this._newFrameEvent = this._timerId.connect('new-frame', () => this._onTick());
            this._completedEvent = this._timerId.connect('completed', () => this.destroy());
            this._timerId.start();
        }

        vfunc_modify_paint_volume(pv) {
            return false;
        }

        vfunc_deform_vertex(w, h, v) {
            if (!this._initialized) {
                return;
            }

            const eased = 1 - Math.pow(1 - this._progress, 3);
            const s = this._getScale(eased);

            const px = this._px * (w / this._actorW);
            const py = this._py * (h / this._actorH);

            v.x = px + (v.tx * w - px) * s;
            v.y = py + (v.ty * h - py) * s;
        }
    }
);

const WindowMinimizeScale = GObject.registerClass(
    {
        GTypeName: 'VisualTweakWindowMinimizeScale',
    },
    class WindowMinimizeScale extends WindowScaleBase {

        _onTick() {
            if (!this._timerId) {
                return;
            }
            this._progress = this._timerId.get_progress();
            this._actor.get_parent().queue_redraw();
            this.invalidate();
        }

        _getScale(eased) {
            return Math.max(0.001, 1.0 - eased);
        }

        destroy() {
            if (this._timerId) {
                if (this._newFrameEvent) {
                    this._timerId.disconnect(this._newFrameEvent);
                }
                if (this._completedEvent) {
                    this._timerId.disconnect(this._completedEvent);
                }
                this._timerId = null;
                this._newFrameEvent = null;
                this._completedEvent = null;
            }

            const actor = this.get_actor();
            if (actor) {
                actor.remove_effect(this);
                actor.hide();
            }

            const shellWm = Main.wm._shellwm;
            if (shellWm.original_completed_minimize) {
                shellWm.original_completed_minimize(actor);
            }

            this._actor = null;
        }
    }
);

const WindowUnminimizeScale = GObject.registerClass(
    {
        GTypeName: 'VisualTweakWindowUnminimizeScale',
    },
    class WindowUnminimizeScale extends WindowScaleBase {

        _onTick() {
            if (!this._timerId) {
                return;
            }
            this._progress = this._timerId.get_progress();
            this._actor.get_parent().queue_redraw();
            this.invalidate();
        }

        _getScale(eased) {
            return Math.max(0.001, eased);
        }

        destroy() {
            if (this._timerId) {
                if (this._newFrameEvent) {
                    this._timerId.disconnect(this._newFrameEvent);
                }
                if (this._completedEvent) {
                    this._timerId.disconnect(this._completedEvent);
                }
                this._timerId = null;
                this._newFrameEvent = null;
                this._completedEvent = null;
            }

            const actor = this.get_actor();
            if (actor) {
                actor.remove_effect(this);
                actor.show();
                actor.opacity = 255;
            }

            const shellWm = Main.wm._shellwm;
            if (shellWm.original_completed_unminimize) {
                shellWm.original_completed_unminimize(actor);
            }

            this._actor = null;
        }
    }
);
