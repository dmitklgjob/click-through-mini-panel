import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Panel} from './shell/panel.js';

export default class TransparentMiniPanel extends Extension {
    enable() {
        this._panel = new Panel(this.getSettings(), () => this.openPreferences());
        // Shell can destroy the chrome directly during logout.
        this._destroyId = this._panel.actor.connect('destroy', () => this._releasePanel());
        Main.layoutManager.addTopChrome(this._panel.actor);
    }

    disable() {
        if (!this._panel)
            return;

        const actor = this._panel.actor;
        this._releasePanel();
        actor.destroy();
    }

    _releasePanel() {
        this._panel.actor.disconnect(this._destroyId);
        this._destroyId = 0;
        this._panel.destroy();
        this._panel = null;
    }
}
