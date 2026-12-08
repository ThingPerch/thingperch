// ThingPerch focus: one D-Bus method that does what a click on the app's icon in the taskbar does.
// It can only activate applications that are installed (a .desktop id); it cannot run arbitrary commands.
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const IFACE = `<node>
  <interface name="org.thingperch.Focus">
    <method name="ActivateApp">
      <arg type="s" direction="in" name="desktopId"/>
      <arg type="s" direction="out" name="result"/>
    </method>
  </interface>
</node>`;

export default class ThingPerchFocus extends Extension {
    enable() {
        this._impl = Gio.DBusExportedObject.wrapJSObject(IFACE, this);
        this._impl.export(Gio.DBus.session, '/org/thingperch/Focus');
        this._ownerId = Gio.bus_own_name(Gio.BusType.SESSION, 'org.thingperch.Focus', Gio.BusNameOwnerFlags.NONE, null, null, null);
    }

    disable() {
        if (this._ownerId) Gio.bus_unown_name(this._ownerId);
        this._ownerId = null;
        if (this._impl) this._impl.unexport();
        this._impl = null;
    }

    ActivateApp(desktopId) {
        if (!/^[\w.+-]+\.desktop$/.test(desktopId)) return 'invalid';
        const app = Shell.AppSystem.get_default().lookup_app(desktopId);
        if (!app) return 'unknown';
        const running = app.state === Shell.AppState.RUNNING;
        app.activate();   // raises the most recently used window, or starts the app when it has none
        return running ? 'focused' : 'launched';
    }
}
