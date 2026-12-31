/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: module_proxy.js 2026-12-30 17:57:28 Bleakwind Exp $                |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is module_proxy.js.                                    |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GdkPixbuf from 'gi://GdkPixbuf';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const PROXY_SCHEMA = 'org.gnome.system.proxy';
const PROXY_MODE_KEY = 'mode';

const PROXY_HTTP_SCHEMA = 'org.gnome.system.proxy.http';
const PROXY_HTTPS_SCHEMA = 'org.gnome.system.proxy.https';
const PROXY_FTP_SCHEMA = 'org.gnome.system.proxy.ftp';
const PROXY_SOCKS_SCHEMA = 'org.gnome.system.proxy.socks';

const PROXY_MENU_TITLE = 'Proxy';
const PROXY_MENU_NAME = 'visual-tweak-proxy';

const PROXY_ICON_FALLBACK = 'network-vpn-symbolic';

const PROXY_PANEL_FBCOLOR = '#000000';
const PROXY_MENU_FBCOLOR = '#000000';

const PROXY_SVG_NONE = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <g fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="butt" stroke-linejoin="round">
    <circle cx="256" cy="256" r="216"/>
    <path d="M51 188 H461"/>
    <path d="M51 324 H461"/>
    <path d="M220 48 C140 160 140 352 220 464"/>
    <path d="M292 48 C372 160 372 352 292 464"/>
  </g>
</svg>`;

const PROXY_SVG_MANUAL = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <mask id="hole">
      <rect width="512" height="512" fill="white"/>
      <circle cx="372" cy="352" r="180" fill="black"/>
    </mask>
  </defs>
  <g mask="url(#hole)" fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="butt" stroke-linejoin="round">
    <circle cx="256" cy="256" r="216"/>
    <path d="M51 188 H461"/>
    <path d="M51 324 H461"/>
    <path d="M220 48 C140 160 140 352 220 464"/>
    <path d="M292 48 C372 160 372 352 292 464"/>
  </g>
  <path d="M280 469 V275 C280 259 288 253 302 261 L372 440 L442 261 C456 253 464 259 464 275 V469" fill="none" stroke="currentColor" stroke-width="35" stroke-linecap="butt" stroke-linejoin="round"/>
</svg>`;

const PROXY_SVG_AUTO = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <mask id="hole">
      <rect width="512" height="512" fill="white"/>
      <circle cx="372" cy="352" r="180" fill="black"/>
    </mask>
  </defs>
  <g mask="url(#hole)" fill="none" stroke="currentColor" stroke-width="40" stroke-linecap="butt" stroke-linejoin="round">
    <circle cx="256" cy="256" r="216"/>
    <path d="M51 188 H461"/>
    <path d="M51 324 H461"/>
    <path d="M220 48 C140 160 140 352 220 464"/>
    <path d="M292 48 C372 160 372 352 292 464"/>
  </g>
  <path d="M280 469 L356 242 C364 228 380 228 388 242 L464 469 M310 400 H434" fill="none" stroke="currentColor" stroke-width="35" stroke-linecap="butt" stroke-linejoin="round"/>
</svg>`;

const PROXY_ICON_SVGS = {
    none: PROXY_SVG_NONE,
    manual: PROXY_SVG_MANUAL,
    auto: PROXY_SVG_AUTO,
};

export class ModuleProxy {

    constructor(settings) {
        this._settings = settings;

        this._button = null;
        this._buttonIcon = null;
        this._menu = null;
        this._modeItems = new Map();
        this._modeValues = new Map();
        this._proxySettings = null;
        this._proxyHttpSettings = null;
        this._proxyHttpsSettings = null;
        this._proxyFtpSettings = null;
        this._proxySocksSettings = null;
        this._proxyModeChangedId = null;
        this._settingsItem = null;
        this._showEnableChangedId = null;
        this._proxySetModeChangedId = null;
        this._proxyHostChangedId = null;
        this._proxyPortChangedId = null;
        this._proxyAutoUrlChangedId = null;
        this._menuOpenStateChangedId = null;
        this._themeChangedId = null;
        this._panelGlobalEnableChangedId = null;
        this._panelFgEnableChangedId = null;
        this._panelFgColorChangedId = null;

        this._loginManager = null;
        this._sleepResumeId = null;
        this._sessionModeUpdatedId = null;
        this._repositionId = null;
        this._rightBoxChildAddedId = null;
        this._repositioning = false;

        this._iconCache = new Map();
        this._menuIconCache = new Map();
    }

    enable() {
        if (!Main.panel) {
            return;
        }

        // org.gnome.system.proxy is a system schema; bail out if it is missing
        if (!Gio.Settings.list_schemas().includes(PROXY_SCHEMA)) {
            logError(new Error(`Schema "${PROXY_SCHEMA}" not found`),
                'VisualTweak: proxy schema missing');
            return;
        }

        this._proxySettings = new Gio.Settings({ schema: PROXY_SCHEMA });
        this._proxyHttpSettings = new Gio.Settings({ schema: PROXY_HTTP_SCHEMA });
        this._proxyHttpsSettings = new Gio.Settings({ schema: PROXY_HTTPS_SCHEMA });
        this._proxyFtpSettings = new Gio.Settings({ schema: PROXY_FTP_SCHEMA });
        this._proxySocksSettings = new Gio.Settings({ schema: PROXY_SOCKS_SCHEMA });

        this._button = new PanelMenu.Button(0.0, PROXY_MENU_NAME, false);

        this._buttonIcon = new St.Icon({
            gicon: Gio.ThemedIcon.new_from_names([
                'preferences-system-network-proxy-symbolic',
                PROXY_ICON_FALLBACK,
            ]),
            style_class: 'system-status-icon',
            icon_size: 16,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._button.add_child(this._buttonIcon);

        this._menu = new PopupMenu.PopupMenu(this._button, 0.5, St.Side.TOP);
        this._menu.actor.add_style_class_name('visual-tweak-proxy');
        Main.panel.menuManager.addMenu(this._menu);
        this._button.setMenu(this._menu);

        this._buildMenu();

        // place it right after keyboard; fall back to the start of the right box
        const kbIndex = Main.sessionMode.panel.right.indexOf('keyboard');
        const index = kbIndex >= 0 ? kbIndex + 1 : 0;
        Main.panel.addToStatusArea(PROXY_MENU_NAME, this._button, index, 'right');

        this._queueReposition(0);

        this._showEnableChangedId = this._settings.connect(
            'changed::proxy-show-enable', () => this._applyVisibility());
        this._applyVisibility();

        this._proxyModeChangedId = this._proxySettings.connect(
            `changed::${PROXY_MODE_KEY}`, () => this._syncFromSettings());

        this._proxySetModeChangedId = this._settings.connect(
            'changed::proxy-set-mode', () => this._syncModeFromExtension());

        this._proxyHostChangedId = this._settings.connect(
            'changed::proxy-manual-host', () => {
                this._syncManualSettings();
                this._syncMenuValues();
            });
        this._proxyPortChangedId = this._settings.connect(
            'changed::proxy-manual-port', () => {
                this._syncManualSettings();
                this._syncMenuValues();
            });
        this._proxyAutoUrlChangedId = this._settings.connect(
            'changed::proxy-auto-url', () => {
                this._syncAutoSettings();
                this._syncMenuValues();
            });

        this._menuOpenStateChangedId = this._menu.connect(
            'open-state-changed', (_menu, open) => {
                if (open) {
                    this._syncMenuValues();
                }
            });

        this._panelGlobalEnableChangedId = this._settings.connect(
            'changed::panel-global-enable', () => this._refreshPanelIcon());
        this._panelFgEnableChangedId = this._settings.connect(
            'changed::panel-fgcolor-enable', () => this._refreshPanelIcon());
        this._panelFgColorChangedId = this._settings.connect(
            'changed::panel-fgcolor-color', () => this._refreshPanelIcon());

        const themeContext = St.ThemeContext.get_for_stage(global.stage);
        if (themeContext) {
            this._themeChangedId = themeContext.connect('changed', () => {
                this._refreshPanelIcon();
            });
        }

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
        const rightBox = Main.panel._rightBox;
        if (rightBox) {
            this._rightBoxChildAddedId = rightBox.connect(
                'child-added', () => {
                    if (this._repositioning) {
                        return;
                    }
                    this._reposition();
                });
        }

        if (this._settings.get_boolean('proxy-show-enable')) {
            this._syncModeFromExtension();
            this._syncManualSettings();
            this._syncAutoSettings();
        }
        this._syncFromSettings();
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
        const rightBox = Main.panel._rightBox;
        if (!rightBox) {
            return;
        }

        if (Main.sessionMode.isLocked || Main.overview?.visible) {
            this._queueReposition(500);
            return;
        }

        const container = this._button.container;
        const children = rightBox.get_children();
        const myIndex = children.indexOf(container);
        if (myIndex < 0) {
            return;
        }

        // The keyboard indicator may not be back in the box while the panel
        // is still being rebuilt; do nothing in that case.
        const indicator = Main.panel.statusArea['keyboard'];
        if (!indicator?.container) {
            return;
        }
        const physical = children.indexOf(indicator.container);
        if (physical < 0) {
            return;
        }

        // Right box children are LTR; place the proxy right after keyboard.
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
        rightBox.insert_child_at_index(container, targetIndex);
        this._repositioning = false;
    }

    _colorToHex(color) {
        const toHex = v => Math.max(0, Math.min(255, v))
            .toString(16).padStart(2, '0');
        return `#${toHex(color.red)}${toHex(color.green)}${toHex(color.blue)}`;
    }

    _userPanelFgColor() {
        if (!this._settings) {
            return null;
        }
        if (!this._settings.get_boolean('panel-global-enable')) {
            return null;
        }
        if (!this._settings.get_boolean('panel-fgcolor-enable')) {
            return null;
        }
        return this._settings.get_string('panel-fgcolor-color');
    }

    _panelIconColor() {
        const userColor = this._userPanelFgColor();
        if (userColor) {
            return userColor;
        }

        if (this._button && this._button.get_stage()) {
            const node = this._button.get_theme_node();
            if (node) {
                const fg = node.get_foreground_color();
                if (fg) {
                    return this._colorToHex(fg);
                }
            }
        }
        return PROXY_PANEL_FBCOLOR;
    }

    _menuIconColor() {
        const actor = this._menu?.actor;
        if (actor && actor.get_stage()) {
            const node = actor.get_theme_node();
            if (node) {
                const fg = node.get_foreground_color();
                if (fg) {
                    return this._colorToHex(fg);
                }
            }
        }
        return PROXY_MENU_FBCOLOR;
    }

    _refreshPanelIcon() {
        this._iconCache.clear();
        if (this._buttonIcon && this._proxySettings) {
            const mode = this._proxySettings.get_string(PROXY_MODE_KEY);
            this._buttonIcon.gicon = this._resolveIcon(mode);
        }
    }

    _svgToBytes(svg) {
        const loader = GdkPixbuf.PixbufLoader.new_with_type('svg');
        if (!loader) {
            return null;
        }

        loader.write(new TextEncoder().encode(svg));
        loader.close();

        const pixbuf = loader.get_pixbuf();
        if (!pixbuf) {
            return null;
        }

        const [, pngBytes] = pixbuf.save_to_bufferv('png', [], []);
        return GLib.Bytes.new(pngBytes);
    }

    _resolveIcon(mode) {
        if (this._iconCache.has(mode)) {
            return this._iconCache.get(mode);
        }

        const svg = PROXY_ICON_SVGS[mode] ?? PROXY_ICON_SVGS.none;
        const coloredSvg = svg.replaceAll('currentColor', this._panelIconColor());
        const bytes = this._svgToBytes(coloredSvg);

        if (bytes) {
            const icon = new Gio.BytesIcon({ bytes });
            this._iconCache.set(mode, icon);
            return icon;
        }

        return Gio.ThemedIcon.new_from_names([
            'preferences-system-network-proxy-symbolic',
            PROXY_ICON_FALLBACK,
        ]);
    }

    _resolveMenuIcon(mode) {
        if (this._menuIconCache.has(mode)) {
            return this._menuIconCache.get(mode);
        }

        const svg = PROXY_ICON_SVGS[mode] ?? PROXY_ICON_SVGS.none;
        const coloredSvg = svg.replaceAll('currentColor', this._menuIconColor());
        const bytes = this._svgToBytes(coloredSvg);

        if (bytes) {
            const icon = new Gio.BytesIcon({ bytes });
            this._menuIconCache.set(mode, icon);
            return icon;
        }

        return Gio.ThemedIcon.new_from_names([
            'preferences-system-network-proxy-symbolic',
            PROXY_ICON_FALLBACK,
        ]);
    }

    _applyVisibility() {
        if (!this._button) {
            return;
        }

        const on = this._settings.get_boolean('proxy-show-enable');
        this._button.visible = on;
        if (on) {
            this._syncModeFromExtension();
            this._syncManualSettings();
            this._syncAutoSettings();
            this._syncFromSettings();
            this._syncMenuValues();
        }
        if (!on && this._menu && this._menu.isOpen) {
            this._menu.close();
        }
    }

    _buildMenu() {
        const section = new PopupMenu.PopupMenuSection();
        this._menu.addMenuItem(section);

        // non-interactive menu title
        const titleItem = new PopupMenu.PopupMenuItem(_('Proxy'), {
            reactive: false,
            can_focus: false,
        });
        titleItem.add_style_class_name('popup-menu-title-box');
        if (titleItem.label) {
            titleItem.label.add_style_class_name('popup-menu-title-label');
        }
        section.addMenuItem(titleItem);

        this._modeItems.clear();
        this._modeValues.clear();
        const items = [
            { mode: 'none' },
            { mode: 'manual' },
            { mode: 'auto' },
        ];
        for (const { mode } of items) {
            const item = new PopupMenu.PopupMenuItem(_(mode));
            item.connect('activate', () => this._setMode(mode));

            const box = new St.BoxLayout({
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });

            const icon = new St.Icon({
                gicon: this._resolveMenuIcon(mode),
                style_class: 'proxy-mode-icon',
                y_align: Clutter.ActorAlign.CENTER,
            });
            box.add_child(icon);

            const label = new St.Label({
                text: _(mode),
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const value = new St.Label({
                text: '',
                style_class: 'proxy-mode-value',
                y_align: Clutter.ActorAlign.CENTER,
            });
            box.add_child(label);
            box.add_child(value);
            item.add_child(box);
            if (item.label) {
                item.label.visible = false;
            }

            section.addMenuItem(item);
            this._modeItems.set(mode, item);
            this._modeValues.set(mode, value);
        }

        this._menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._settingsItem = this._menu.addAction(
            _('Settings'), () => this._openSettings());
    }

    _syncMenuValues() {
        if (!this._modeValues.size) {
            return;
        }

        const manualValue = this._modeValues.get('manual');
        if (manualValue) {
            const host = this._settings.get_string('proxy-manual-host');
            const port = this._settings.get_int('proxy-manual-port');
            manualValue.text = (host || port)
                ? `${host}:${port}`
                : '';
        }

        const autoValue = this._modeValues.get('auto');
        if (autoValue) {
            autoValue.text = this._settings.get_string('proxy-auto-url');
        }

        const noneValue = this._modeValues.get('none');
        if (noneValue) {
            noneValue.text = '';
        }
    }

    _setMode(mode) {
        if (this._settings.get_string('proxy-set-mode') !== mode) {
            this._settings.set_string('proxy-set-mode', mode);
        }
        if (this._proxySettings) {
            this._proxySettings.set_string(PROXY_MODE_KEY, mode);
        }
    }

    _syncModeFromExtension() {
        if (!this._proxySettings) {
            return;
        }

        const mode = this._settings.get_string('proxy-set-mode');
        if (this._proxySettings.get_string(PROXY_MODE_KEY) !== mode) {
            this._proxySettings.set_string(PROXY_MODE_KEY, mode);
        }
    }

    _syncManualSettings() {
        if (!this._proxyHttpSettings || !this._proxyHttpsSettings ||
            !this._proxyFtpSettings || !this._proxySocksSettings) {
            return;
        }

        const host = this._settings.get_string('proxy-manual-host');
        const port = this._settings.get_int('proxy-manual-port');

        for (const s of [
            this._proxyHttpSettings,
            this._proxyHttpsSettings,
            this._proxyFtpSettings,
            this._proxySocksSettings,
        ]) {
            s.set_string('host', host);
            s.set_int('port', port);
        }
    }

    _syncAutoSettings() {
        if (!this._proxySettings) {
            return;
        }
        const url = this._settings.get_string('proxy-auto-url');
        this._proxySettings.set_string('autoconfig-url', url);
    }

    _openSettings() {
        if (this._settings &&
            this._settings.get_string('prefs-show-tab') !== 'proxy') {
            this._settings.set_string('prefs-show-tab', 'proxy');
        }
        Main.extensionManager.openExtensionPrefs(
            'visual-tweak@bleakwind.github.com', '', {});
    }

    _syncFromSettings() {
        if (!this._proxySettings || !this._menu) {
            return;
        }

        const mode = this._proxySettings.get_string(PROXY_MODE_KEY);

        if (this._settings.get_string('proxy-set-mode') !== mode) {
            this._settings.set_string('proxy-set-mode', mode);
        }

        for (const [itemMode, item] of this._modeItems) {
            item.setOrnament(mode === itemMode
                ? PopupMenu.Ornament.DOT
                : PopupMenu.Ornament.NONE);
        }

        if (this._buttonIcon) {
            this._buttonIcon.gicon = this._resolveIcon(mode);
        }

        if (this._button) {
            const title = _(PROXY_MENU_TITLE);
            let modeText = '';
            if (mode === 'manual') {
                modeText = _('Manual');
            } else if (mode === 'auto') {
                modeText = _('Auto');
            }
            const status = modeText
                ? `${title} (${modeText})`
                : title;
            this._button.set_accessible_name(status);
            this._button.set_tooltip_text?.(status);
        }

        this._syncMenuValues();
    }

    disable() {
        if (this._repositionId) {
            GLib.source_remove(this._repositionId);
            this._repositionId = null;
        }
        if (this._rightBoxChildAddedId) {
            const rightBox = Main.panel?._rightBox;
            if (rightBox) {
                rightBox.disconnect(this._rightBoxChildAddedId);
            }
            this._rightBoxChildAddedId = null;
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

        if (this._themeChangedId) {
            const themeContext = St.ThemeContext.get_for_stage(global.stage);
            if (themeContext) {
                themeContext.disconnect(this._themeChangedId);
            }
            this._themeChangedId = null;
        }
        if (this._panelGlobalEnableChangedId) {
            this._settings.disconnect(this._panelGlobalEnableChangedId);
            this._panelGlobalEnableChangedId = null;
        }
        if (this._panelFgEnableChangedId) {
            this._settings.disconnect(this._panelFgEnableChangedId);
            this._panelFgEnableChangedId = null;
        }
        if (this._panelFgColorChangedId) {
            this._settings.disconnect(this._panelFgColorChangedId);
            this._panelFgColorChangedId = null;
        }
        if (this._menuOpenStateChangedId && this._menu) {
            this._menu.disconnect(this._menuOpenStateChangedId);
            this._menuOpenStateChangedId = null;
        }
        if (this._showEnableChangedId) {
            this._settings.disconnect(this._showEnableChangedId);
            this._showEnableChangedId = null;
        }
        if (this._proxySetModeChangedId) {
            this._settings.disconnect(this._proxySetModeChangedId);
            this._proxySetModeChangedId = null;
        }
        if (this._proxyHostChangedId) {
            this._settings.disconnect(this._proxyHostChangedId);
            this._proxyHostChangedId = null;
        }
        if (this._proxyPortChangedId) {
            this._settings.disconnect(this._proxyPortChangedId);
            this._proxyPortChangedId = null;
        }
        if (this._proxyAutoUrlChangedId) {
            this._settings.disconnect(this._proxyAutoUrlChangedId);
            this._proxyAutoUrlChangedId = null;
        }

        if (this._proxyModeChangedId && this._proxySettings) {
            this._proxySettings.disconnect(this._proxyModeChangedId);
            this._proxyModeChangedId = null;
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

        this._buttonIcon = null;
        this._proxySettings = null;
        this._proxyHttpSettings = null;
        this._proxyHttpsSettings = null;
        this._proxyFtpSettings = null;
        this._proxySocksSettings = null;
        this._modeItems = null;
        this._modeValues = null;
        this._settingsItem = null;
        this._settings = null;
        this._iconCache = null;
        this._menuIconCache = null;
    }
}
