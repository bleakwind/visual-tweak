/* vim: set expandtab tabstop=4 softtabstop=4 shiftwidth=4: */
/**
 * +-------------------------------------------------------------------------+
 * | $Id: prefs.js 2026-12-26 21:07:31 Bleakwind Exp $                       |
 * +-------------------------------------------------------------------------+
 * | Copyright (c) 2008-2026 Bleakwind(Rick Wu).                             |
 * +-------------------------------------------------------------------------+
 * | This source file is prefs.js.                                           |
 * | This source file is released under BSD license.                         |
 * +-------------------------------------------------------------------------+
 * | Author: Bleakwind(Rick Wu) <bleakwind@qq.com>                           |
 * +-------------------------------------------------------------------------+
 */

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import { ExtensionPreferences, gettext as _ } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const HOMEPAGE_URL = 'https://github.com/bleakwind/visual-tweak';
const HOMEPAGE_DISPLAY = 'github.com/bleakwind/visual-tweak';

const DOCK_ICON_SIZE_STEPS = [16, 24, 32, 48, 64, 96, 128];

export default class VisualTweakPreferences extends ExtensionPreferences {

    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.search_enabled = false;
        window.set_title(_('Visual Tweak'));

        window.set_default_size(760, 680);
        window.set_resizable(false);

        const cssProvider = new Gtk.CssProvider();
        cssProvider.load_from_file(this.dir.get_child('prefs.css'));
        const display = Gdk.Display.get_default();
        Gtk.StyleContext.add_provider_for_display(
            display,
            cssProvider,
            Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        );

        const settingsHandlerIds = [];
        const bindSettings = (key, callback) => {
            settingsHandlerIds.push(settings.connect(`changed::${key}`, callback));
        };

        window.connect('destroy', () => {
            Gtk.StyleContext.remove_provider_for_display(display, cssProvider);
            for (const id of settingsHandlerIds) {
                settings.disconnect(id);
            }
            settingsHandlerIds.length = 0;
        });

        const vbox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 0,
        });

        const header = new Gtk.HeaderBar();
        header.add_css_class('visual-tweak-prefs-headerbar');
        header.set_title_widget(new Gtk.Label({
            label: _('Visual Tweak'),
            css_classes: ['title'],
        }));
        header.set_show_title_buttons(true);
        window.set_titlebar(header);

        const notebook = new Gtk.Notebook();
        notebook.add_css_class('visual-tweak-prefs-notebook');
        notebook.set_size_request(700, -1);
        notebook.set_hexpand(false);
        notebook.set_halign(Gtk.Align.CENTER);

        const pages = [
            { name: 'panel',   label: _('Panel'),   widget: this._createPanelPage(settings, bindSettings) },
            { name: 'window',  label: _('Window'),  widget: this._createWindowPage(settings, bindSettings) },
            { name: 'dock',    label: _('Dock'),    widget: this._createDockPage(settings, bindSettings) },
            { name: 'clock',   label: _('Clock'),   widget: this._createClockPage(settings, bindSettings) },
            { name: 'appmenu', label: _('Appmenu'), widget: this._createAppmenuPage(settings) },
            { name: 'proxy',   label: _('Proxy'),   widget: this._createProxyPage(settings, bindSettings) },
            { name: 'about',   label: _('About'),   widget: this._createAboutPage() },
        ];

        for (const p of pages) {
            notebook.append_page(p.widget, new Gtk.Label({ label: p.label }));
        }

        const TABS_KEY = 'prefs-show-tab';
        const pageNames = pages.map(p => p.name);

        notebook.connect('switch-page', (_notebook, _page, pageNum) => {
            const name = pageNames[pageNum];
            if (name && settings.get_string(TABS_KEY) !== name) {
                settings.set_string(TABS_KEY, name);
            }
        });

        const initialTab = settings.get_string(TABS_KEY);
        if (initialTab) {
            const idx = pageNames.indexOf(initialTab);
            if (idx >= 0) {
                notebook.set_current_page(idx);
            }
        }

        const centerBox = new Gtk.CenterBox({ orientation: Gtk.Orientation.HORIZONTAL });
        centerBox.set_center_widget(notebook);
        centerBox.set_hexpand(true);
        vbox.append(header);
        vbox.append(centerBox);

        window.set_content(vbox);
    }

    _createSwitchRow(settings, key, title, subtitle) {
        const row = new Adw.SwitchRow({ title, subtitle });
        settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
        return row;
    }

    _bindEnable(settings, bindSettings, enableKey, ...rows) {
        const apply = () => {
            const on = settings.get_boolean(enableKey);
            for (const row of rows) {
                row.set_sensitive(on);
            }
        };
        bindSettings(enableKey, apply);
        apply();
    }

    _createPanelPage(settings, bindSettings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Panel Beautification:'),
            description: _('Configure some panel beautification effects'),
        });

        group.add(this._createSwitchRow(
            settings, 'panel-global-enable',
            _('Enable Panel Beautification'),
            _('When enabled, the panel applies beautification effects')
        ));

        group.add(this._createScaleRow({
            settings, bindSettings, key: 'panel-background-opacity',
            title: _('Panel Background Opacity'),
            subtitle: _('Opacity of the panel background, 0 = fully transparent, 100 = fully opaque'),
            lower: 0, upper: 100, step: 1, digits: 0, suffix: '%',
        }));

        group.add(this._createSwitchRow(
            settings, 'panel-bgcolor-enable',
            _('Custom Background Color'),
            _('When enabled, the panel background uses the color specified below')
        ));

        const bgColorRow = this._createColorRow({
            settings, bindSettings, key: 'panel-bgcolor-color',
            title: _('Background Color'),
            subtitle: _('Panel background color in hexadecimal format, e.g. #000000 or #1c1c1c'),
        });
        group.add(bgColorRow);
        this._bindEnable(settings, bindSettings, 'panel-bgcolor-enable', bgColorRow);

        group.add(this._createSwitchRow(
            settings, 'panel-fgcolor-enable',
            _('Custom Text Color'),
            _('When enabled, the panel text uses the color specified below')
        ));

        const fgColorRow = this._createColorRow({
            settings, bindSettings, key: 'panel-fgcolor-color',
            title: _('Text Color'),
            subtitle: _('Panel text color in hexadecimal format, e.g. #ffffff or #ececec'),
        });
        group.add(fgColorRow);
        this._bindEnable(settings, bindSettings, 'panel-fgcolor-enable', fgColorRow);

        page.add(group);
        return page;
    }

    _createWindowPage(settings, bindSettings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Window Effects:'),
            description: _('Configure some window operation effects'),
        });

        group.add(this._createSwitchRow(
            settings, 'window-open-enable',
            _('Enable Window Open Effect'),
            _('When enabled, play an animation when a window opens')
        ));

        const openTypeRow = this._createDropDownRow({
            settings, bindSettings, key: 'window-open-type',
            title: _('Window Open Effect Type'),
            subtitle: _('Select the window open animation effect'),
            options: [
                { value: 'tv', label: _('TV Effect') },
                { value: 'blinds', label: _('Blinds Effect') },
            ],
        });
        group.add(openTypeRow);
        this._bindEnable(settings, bindSettings, 'window-open-enable', openTypeRow);

        group.add(this._createSwitchRow(
            settings, 'window-close-enable',
            _('Enable Window Close Effect'),
            _('When enabled, play an animation when a window closes')
        ));

        const closeTypeRow = this._createDropDownRow({
            settings, bindSettings, key: 'window-close-type',
            title: _('Window Close Effect Type'),
            subtitle: _('Select the window close animation effect'),
            options: [
                { value: 'tv', label: _('TV Effect') },
                { value: 'blinds', label: _('Blinds Effect') },
            ],
        });
        group.add(closeTypeRow);
        this._bindEnable(settings, bindSettings, 'window-close-enable', closeTypeRow);

        group.add(this._createSwitchRow(
            settings, 'window-minimize-enable',
            _('Enable Window Minimize Effect'),
            _('When enabled, play an animation when a window is minimized')
        ));

        const minimizeTypeRow = this._createDropDownRow({
            settings, bindSettings, key: 'window-minimize-type',
            title: _('Window Minimize Effect Type'),
            subtitle: _('Select the window minimize animation effect'),
            options: [
                { value: 'genie', label: _('Genie Effect') },
                { value: 'scale', label: _('Scale Effect') },
            ],
        });
        group.add(minimizeTypeRow);
        this._bindEnable(settings, bindSettings, 'window-minimize-enable', minimizeTypeRow);

        group.add(this._createSwitchRow(
            settings, 'window-unminimize-enable',
            _('Enable Window Unminimize Effect'),
            _('When enabled, play an animation when a window is restored')
        ));

        const unminimizeTypeRow = this._createDropDownRow({
            settings, bindSettings, key: 'window-unminimize-type',
            title: _('Window Unminimize Effect Type'),
            subtitle: _('Select the window unminimize animation effect'),
            options: [
                { value: 'genie', label: _('Genie Effect') },
                { value: 'scale', label: _('Scale Effect') },
            ],
        });
        group.add(unminimizeTypeRow);
        this._bindEnable(settings, bindSettings, 'window-unminimize-enable', unminimizeTypeRow);

        page.add(group);
        return page;
    }

    _createDockPage(settings, bindSettings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Dock Settings:'),
            description: _('Show the dock when the pointer touches the bottom edge of the screen'),
        });

        group.add(this._createSwitchRow(
            settings, 'dock-show-enable',
            _('Enable Dock'),
            _('When enabled, the dock is shown when the pointer touches the bottom edge of the screen')
        ));

        const iconSizeRow = new Adw.ActionRow({
            title: _('Dock Icon Size'),
            subtitle: _('Size of the dock icons in pixels'),
        });
        const iconSizeScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: 16, upper: 128, step_increment: 1, page_increment: 10,
            }),
            digits: 0, draw_value: false, hexpand: false,
            width_request: 220, valign: Gtk.Align.CENTER,
        });
        const iconSizeLabel = new Gtk.Label({
            width_chars: 5, xalign: 1, valign: Gtk.Align.CENTER,
            css_classes: ['dim-label'], hexpand: false,
        });

        const snapToNearestSize = (val) => {
            let best = DOCK_ICON_SIZE_STEPS[0];
            let minDiff = Infinity;
            for (const s of DOCK_ICON_SIZE_STEPS) {
                const diff = Math.abs(s - val);
                if (diff < minDiff) {
                    minDiff = diff;
                    best = s;
                }
            }
            return best;
        };

        const initialSize = settings.get_int('dock-icon-size');
        iconSizeScale.set_value(initialSize);
        iconSizeLabel.set_label(`${initialSize} px`);

        const iconSizeHandlerId = iconSizeScale.connect('value-changed', () => {
            const rawVal = iconSizeScale.get_value();
            const snapped = snapToNearestSize(rawVal);
            iconSizeLabel.set_label(`${snapped} px`);

            if (snapped !== rawVal) {
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    GObject.signal_handler_block(iconSizeScale, iconSizeHandlerId);
                    iconSizeScale.set_value(snapped);
                    GObject.signal_handler_unblock(iconSizeScale, iconSizeHandlerId);
                    return GLib.SOURCE_REMOVE;
                });
            }

            if (settings.get_int('dock-icon-size') !== snapped) {
                settings.set_int('dock-icon-size', snapped);
            }
        });

        bindSettings('dock-icon-size', () => {
            const v = settings.get_int('dock-icon-size');
            if (Math.abs(iconSizeScale.get_value() - v) > 0.1) {
                // block the handler while snapping so set_value does not re-enter
                GObject.signal_handler_block(iconSizeScale, iconSizeHandlerId);
                iconSizeScale.set_value(v);
                iconSizeLabel.set_label(`${v} px`);
                GObject.signal_handler_unblock(iconSizeScale, iconSizeHandlerId);
            } else {
                iconSizeLabel.set_label(`${v} px`);
            }
        });

        iconSizeRow.add_suffix(iconSizeScale);
        iconSizeRow.add_suffix(iconSizeLabel);
        iconSizeRow.activatable_widget = iconSizeScale;
        group.add(iconSizeRow);

        const bgColorRow = this._createColorRow({
            settings, bindSettings, key: 'dock-background-color',
            title: _('Dock Background Color'),
            subtitle: _('Dock background color in hexadecimal format, e.g. #000000 or #1c1c1c'),
        });
        group.add(bgColorRow);

        const bgOpacityRow = this._createScaleRow({
            settings, bindSettings, key: 'dock-background-opacity',
            title: _('Dock Background Opacity'),
            subtitle: _('Opacity of the dock background, 0 = fully transparent, 100 = fully opaque'),
            lower: 0, upper: 100, step: 1, digits: 0, suffix: '%',
        });
        group.add(bgOpacityRow);

        this._bindEnable(settings, bindSettings, 'dock-show-enable',
            iconSizeRow, bgColorRow, bgOpacityRow);

        page.add(group);
        return page;
    }

    _createClockPage(settings, bindSettings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Clock Format:'),
            description: _('Customize the format of the panel clock'),
        });

        group.add(this._createSwitchRow(
            settings, 'clock-format-enable',
            _('Enable Clock Format'),
            _('When enabled, the panel clock uses the custom format specified')
        ));

        const clockFormatRow = new Adw.ActionRow({
            title: _('Clock Format'),
            subtitle: _('Custom clock format using strftime-style specifiers, e.g. %Y-%m-%d %H:%M or %H:%M:%S'),
        });

        const formatLabel = new Gtk.Label({
            label: settings.get_string('clock-format-string'),
            valign: Gtk.Align.CENTER,
            xalign: 1,
            css_classes: ['dim-label'],
        });

        const formatEntry = new Gtk.Entry({
            text: settings.get_string('clock-format-string'),
            valign: Gtk.Align.CENTER,
            width_request: 220,
            visible: false,
        });

        const formatButton = new Gtk.Button({
            icon_name: 'document-edit-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Edit'),
            css_classes: ['flat'],
        });

        let editing = false;

        const beginEdit = () => {
            editing = true;
            formatEntry.text = settings.get_string('clock-format-string');
            formatLabel.visible = false;
            formatEntry.visible = true;
            formatButton.icon_name = 'object-select-symbolic';
            formatButton.tooltip_text = _('Apply');
            formatEntry.grab_focus();
            formatEntry.set_position(-1);
        };

        const endEdit = (commit) => {
            editing = false;
            if (commit) {
                const value = formatEntry.text;
                if (value !== settings.get_string('clock-format-string')) {
                    settings.set_string('clock-format-string', value);
                }
            }
            formatLabel.label = settings.get_string('clock-format-string');
            formatEntry.visible = false;
            formatLabel.visible = true;
            formatButton.icon_name = 'document-edit-symbolic';
            formatButton.tooltip_text = _('Edit');
        };

        formatButton.connect('clicked', () => {
            if (!editing) {
                beginEdit();
            } else {
                endEdit(true);
            }
        });

        formatEntry.connect('activate', () => {
            if (editing) {
                endEdit(true);
            }
        });

        bindSettings('clock-format-string', () => {
            const v = settings.get_string('clock-format-string');
            formatLabel.label = v;
            if (!editing && formatEntry.text !== v) {
                formatEntry.text = v;
            }
        });

        clockFormatRow.add_suffix(formatLabel);
        clockFormatRow.add_suffix(formatEntry);
        clockFormatRow.add_suffix(formatButton);
        group.add(clockFormatRow);
        this._bindEnable(settings, bindSettings, 'clock-format-enable', clockFormatRow);

        const specifiers = [
            ['%Y', _('Year (4-digit)')], ['%y', _('Year (2-digit)')], ['%m', _('Month (01-12)')],
            ['%d', _('Day (01-31)')], ['%e', _('Day (1-31)')], ['%H', _('Hour, 24h (00-23)')],
            ['%I', _('Hour, 12h (01-12)')], ['%M', _('Minute (00-59)')], ['%S', _('Second (00-59)')],
            ['%p', _('AM/PM')], ['%A', _('Weekday (full)')], ['%a', _('Weekday (short)')],
            ['%B', _('Month name (full)')], ['%b', _('Month name (short)')], ['%j', _('Day of year (001-366)')],
            ['%u', _('Weekday (1-7, Mon=1)')], ['%w', _('Weekday (0-6, Sun=0)')], ['%V', _('ISO week number (01-53)')],
            ['%Z', _('Time zone name')], ['%z', _('Time zone offset (+hhmm)')], ['%%', _('Literal %')],
        ];

        const specGrid = new Gtk.Grid({
            column_spacing: 24, row_spacing: 6,
            margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6,
            hexpand: true,
        });

        for (let i = 0; i < specifiers.length; i++) {
            const [code, desc] = specifiers[i];
            const col = i % 2;
            const row = Math.floor(i / 2);

            specGrid.attach(
                new Gtk.Label({ label: code, xalign: 0, width_chars: 4, css_classes: ['monospace'] }),
                col * 2, row, 1, 1
            );
            specGrid.attach(
                new Gtk.Label({ label: desc, xalign: 0, hexpand: true }),
                col * 2 + 1, row, 1, 1
            );
        }

        const specBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            margin_top: 6, margin_bottom: 6, margin_start: 6, margin_end: 6,
            hexpand: true,
        });
        specBox.append(new Gtk.Label({ label: _('Format Specifiers'), xalign: 0, css_classes: ['heading'] }));
        specBox.append(specGrid);

        const specFrame = new Gtk.Frame({
            child: specBox,
            hexpand: true,
            margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12,
            css_classes: ['visual-tweak-prefs-frame'],
        });

        const specContainer = new Adw.ActionRow({ activatable: false });
        specContainer.set_child(specFrame);
        group.add(specContainer);

        page.add(group);
        return page;
    }

    _createAppmenuPage(settings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Appmenu Settings:'),
            description: _('Show the application menu button in the top panel'),
        });

        group.add(this._createSwitchRow(
            settings, 'appmenu-show-enable',
            _('Enable Appmenu'),
            _('When enabled, show the application menu button in the top panel')
        ));

        page.add(group);
        return page;
    }

    _createProxyPage(settings, bindSettings) {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('Proxy Settings:'),
            description: _('Configure the proxy button and its connection settings'),
        });

        group.add(this._createSwitchRow(
            settings, 'proxy-show-enable',
            _('Enable Proxy Switching'),
            _('When enabled, show the proxy button in the top panel')
        ));

        // Proxy mode radio group
        const modeRow = new Adw.ActionRow({
            title: _('Proxy Mode'),
            subtitle: _('Select the proxy mode'),
        });
        const modeBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 12,
            valign: Gtk.Align.CENTER,
        });
        const modeButtons = [];
        const modes = [
            { value: 'none', label: _('none') },
            { value: 'manual', label: _('manual') },
            { value: 'auto', label: _('auto') },
        ];
        const syncModeButtons = () => {
            const cur = settings.get_string('proxy-set-mode');
            for (const b of modeButtons) {
                b.set_active(b._value === cur);
            }
        };
        for (const m of modes) {
            const cb = new Gtk.CheckButton({ label: m.label });
            cb._value = m.value;
            cb.connect('toggled', () => {
                if (cb.get_active() &&
                    settings.get_string('proxy-set-mode') !== m.value) {
                    settings.set_string('proxy-set-mode', m.value);
                }
            });
            modeButtons.push(cb);
            modeBox.append(cb);
        }
        syncModeButtons();
        bindSettings('proxy-set-mode', syncModeButtons);
        modeRow.add_suffix(modeBox);
        group.add(modeRow);
        this._bindEnable(settings, bindSettings, 'proxy-show-enable', modeRow);

        const hostRow = new Adw.ActionRow({
            title: _('Proxy Host'),
            subtitle: _('Manual proxy host, e.g. 127.0.0.1'),
        });
        const hostLabel = new Gtk.Label({
            label: settings.get_string('proxy-manual-host'),
            valign: Gtk.Align.CENTER,
            xalign: 1,
            css_classes: ['dim-label'],
        });
        const hostEntry = new Gtk.Entry({
            text: settings.get_string('proxy-manual-host'),
            valign: Gtk.Align.CENTER,
            width_request: 220,
            visible: false,
        });
        const hostButton = new Gtk.Button({
            icon_name: 'document-edit-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Edit'),
            css_classes: ['flat'],
        });

        let hostEditing = false;
        const beginHostEdit = () => {
            hostEditing = true;
            hostEntry.text = settings.get_string('proxy-manual-host');
            hostLabel.visible = false;
            hostEntry.visible = true;
            hostButton.icon_name = 'object-select-symbolic';
            hostButton.tooltip_text = _('Apply');
            hostEntry.grab_focus();
            hostEntry.set_position(-1);
        };
        const endHostEdit = (commit) => {
            hostEditing = false;
            if (commit) {
                const value = hostEntry.text;
                if (value !== settings.get_string('proxy-manual-host')) {
                    settings.set_string('proxy-manual-host', value);
                }
            }
            hostLabel.label = settings.get_string('proxy-manual-host');
            hostEntry.visible = false;
            hostLabel.visible = true;
            hostButton.icon_name = 'document-edit-symbolic';
            hostButton.tooltip_text = _('Edit');
        };
        hostButton.connect('clicked', () => {
            if (!hostEditing) {
                beginHostEdit();
            } else {
                endHostEdit(true);
            }
        });
        hostEntry.connect('activate', () => {
            if (hostEditing) {
                endHostEdit(true);
            }
        });
        bindSettings('proxy-manual-host', () => {
            const v = settings.get_string('proxy-manual-host');
            hostLabel.label = v;
            if (!hostEditing && hostEntry.text !== v) {
                hostEntry.text = v;
            }
        });
        hostRow.add_suffix(hostLabel);
        hostRow.add_suffix(hostEntry);
        hostRow.add_suffix(hostButton);
        group.add(hostRow);

        const portRow = new Adw.ActionRow({
            title: _('Proxy Port'),
            subtitle: _('Manual proxy port, 0 means disabled'),
        });
        const portLabel = new Gtk.Label({
            label: String(settings.get_int('proxy-manual-port')),
            valign: Gtk.Align.CENTER,
            xalign: 1,
            css_classes: ['dim-label'],
        });
        const portEntry = new Gtk.Entry({
            text: String(settings.get_int('proxy-manual-port')),
            valign: Gtk.Align.CENTER,
            width_request: 120,
            visible: false,
        });
        const portButton = new Gtk.Button({
            icon_name: 'document-edit-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Edit'),
            css_classes: ['flat'],
        });

        let portEditing = false;
        const beginPortEdit = () => {
            portEditing = true;
            portEntry.text = String(settings.get_int('proxy-manual-port'));
            portLabel.visible = false;
            portEntry.visible = true;
            portButton.icon_name = 'object-select-symbolic';
            portButton.tooltip_text = _('Apply');
            portEntry.grab_focus();
            portEntry.set_position(-1);
        };
        const endPortEdit = (commit) => {
            portEditing = false;
            if (commit) {
                const value = parseInt(portEntry.text, 10);
                if (!Number.isNaN(value) && value >= 0 && value <= 65535 &&
                    value !== settings.get_int('proxy-manual-port')) {
                    settings.set_int('proxy-manual-port', value);
                }
            }
            portLabel.label = String(settings.get_int('proxy-manual-port'));
            portEntry.visible = false;
            portLabel.visible = true;
            portButton.icon_name = 'document-edit-symbolic';
            portButton.tooltip_text = _('Edit');
        };
        portButton.connect('clicked', () => {
            if (!portEditing) {
                beginPortEdit();
            } else {
                endPortEdit(true);
            }
        });
        portEntry.connect('activate', () => {
            if (portEditing) {
                endPortEdit(true);
            }
        });
        bindSettings('proxy-manual-port', () => {
            const v = String(settings.get_int('proxy-manual-port'));
            portLabel.label = v;
            if (!portEditing && portEntry.text !== v) {
                portEntry.text = v;
            }
        });
        portRow.add_suffix(portLabel);
        portRow.add_suffix(portEntry);
        portRow.add_suffix(portButton);
        group.add(portRow);

        const urlRow = new Adw.ActionRow({
            title: _('Autoconfig URL'),
            subtitle: _('URL used in auto proxy mode, e.g. http://example.com/proxy.pac'),
        });
        const urlLabel = new Gtk.Label({
            label: settings.get_string('proxy-auto-url'),
            valign: Gtk.Align.CENTER,
            xalign: 1,
            css_classes: ['dim-label'],
        });
        const urlEntry = new Gtk.Entry({
            text: settings.get_string('proxy-auto-url'),
            valign: Gtk.Align.CENTER,
            width_request: 220,
            visible: false,
        });
        const urlButton = new Gtk.Button({
            icon_name: 'document-edit-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Edit'),
            css_classes: ['flat'],
        });

        let urlEditing = false;
        const beginUrlEdit = () => {
            urlEditing = true;
            urlEntry.text = settings.get_string('proxy-auto-url');
            urlLabel.visible = false;
            urlEntry.visible = true;
            urlButton.icon_name = 'object-select-symbolic';
            urlButton.tooltip_text = _('Apply');
            urlEntry.grab_focus();
            urlEntry.set_position(-1);
        };
        const endUrlEdit = (commit) => {
            urlEditing = false;
            if (commit) {
                const value = urlEntry.text;
                if (value !== settings.get_string('proxy-auto-url')) {
                    settings.set_string('proxy-auto-url', value);
                }
            }
            urlLabel.label = settings.get_string('proxy-auto-url');
            urlEntry.visible = false;
            urlLabel.visible = true;
            urlButton.icon_name = 'document-edit-symbolic';
            urlButton.tooltip_text = _('Edit');
        };
        urlButton.connect('clicked', () => {
            if (!urlEditing) {
                beginUrlEdit();
            } else {
                endUrlEdit(true);
            }
        });
        urlEntry.connect('activate', () => {
            if (urlEditing) {
                endUrlEdit(true);
            }
        });
        bindSettings('proxy-auto-url', () => {
            const v = settings.get_string('proxy-auto-url');
            urlLabel.label = v;
            if (!urlEditing && urlEntry.text !== v) {
                urlEntry.text = v;
            }
        });
        urlRow.add_suffix(urlLabel);
        urlRow.add_suffix(urlEntry);
        urlRow.add_suffix(urlButton);
        group.add(urlRow);

        page.add(group);
        return page;
    }

    _createAboutPage() {
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({
            title: _('About Extension:'),
            description: _('Visual Tweak customizes some display effects of GNOME Shell'),
        });

        const websiteRow = new Adw.ActionRow({
            title: _('Homepage'),
            subtitle: HOMEPAGE_DISPLAY,
            activatable: true,
        });
        websiteRow.connect('activated', () => {
            Gtk.show_uri(null, HOMEPAGE_URL, Gdk.CURRENT_TIME);
        });
        group.add(websiteRow);

        page.add(group);
        return page;
    }

    _createScaleRow({
        settings, bindSettings, key, title, subtitle, lower, upper, step, digits, suffix,
    }) {
        const row = new Adw.ActionRow({ title, subtitle });
        const scale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower, upper, step_increment: step, page_increment: step * 10,
            }),
            digits, draw_value: false, hexpand: false,
            width_request: 220, valign: Gtk.Align.CENTER,
        });

        const valueLabel = new Gtk.Label({
            width_chars: 5, xalign: 1, valign: Gtk.Align.CENTER,
            css_classes: ['dim-label'], hexpand: false,
        });

        const storedType = settings.get_value(key).get_type_string();
        const rawInit = settings.get_value(key).recursiveUnpack();
        scale.set_value(rawInit);
        valueLabel.set_label(`${rawInit.toFixed(digits)}${suffix}`);

        scale.connect('value-changed', () => {
            const v = scale.get_value();
            valueLabel.set_label(`${v.toFixed(digits)}${suffix}`);
            const stored = storedType === 'd' ? v : Math.round(v);
            settings.set_value(key, new GLib.Variant(storedType, stored));
        });

        bindSettings(key, () => {
            const r = settings.get_value(key).recursiveUnpack();
            if (Math.abs(scale.get_value() - r) > 1e-6) {
                scale.set_value(r);
                valueLabel.set_label(`${r.toFixed(digits)}${suffix}`);
            }
        });

        row.add_suffix(scale);
        row.add_suffix(valueLabel);
        row.activatable_widget = scale;
        return row;
    }

    _createColorRow({ settings, bindSettings, key, title, subtitle }) {
        const row = new Adw.ActionRow({ title, subtitle });
        const colorButton = new Gtk.ColorButton({ valign: Gtk.Align.CENTER, use_alpha: false });

        const applyToButton = (hex) => {
            const rgba = new Gdk.RGBA();
            if (rgba.parse(hex)) {
                colorButton.set_rgba(rgba);
            }
        };
        applyToButton(settings.get_string(key));

        colorButton.connect('color-set', () => {
            const hex = this._rgbaToHex(colorButton.get_rgba());
            settings.set_string(key, hex);
        });

        bindSettings(key, () => {
            applyToButton(settings.get_string(key));
        });

        row.add_suffix(colorButton);
        row.activatable_widget = colorButton;
        return row;
    }

    _createDropDownRow({ settings, bindSettings, key, title, subtitle, options }) {
        const row = new Adw.ActionRow({ title, subtitle });

        const stringList = new Gtk.StringList();
        for (const opt of options) {
            stringList.append(opt.label);
        }

        const dropDown = new Gtk.DropDown({
            model: stringList, valign: Gtk.Align.CENTER, width_request: 200,
        });

        const syncFromSettings = () => {
            const curVal = settings.get_string(key);
            const idx = options.findIndex(item => item.value === curVal);
            if (idx >= 0) {
                dropDown.set_selected(idx);
            }
        };
        syncFromSettings();

        dropDown.connect('notify::selected', () => {
            const selIdx = dropDown.get_selected();
            if (options[selIdx]) {
                settings.set_string(key, options[selIdx].value);
            }
        });

        bindSettings(key, syncFromSettings);

        row.add_suffix(dropDown);
        row.activatable_widget = dropDown;
        return row;
    }

    _rgbaToHex(rgba) {
        const toByte = (v) => Math.round(Math.max(0, Math.min(1, v)) * 255)
            .toString(16)
            .padStart(2, '0');
        return `#${toByte(rgba.red)}${toByte(rgba.green)}${toByte(rgba.blue)}`;
    }
}
