/* x11skip — ask the window manager to mark a window as "not an app window".

   Usage: x11skip <window-xid>

   Electron maps the island as a dock (type: 'dock') so KWin keeps it out of
   the Overview, but the dock type does not carry SKIP_TASKBAR, so the Plasma
   task manager still lists it as an "electron / Dynamic Island" entry.

   Per EWMH, client state changes must be sent as a _NET_WM_STATE ClientMessage
   to the root window - the WM owns the _NET_WM_STATE property and ignores
   direct property writes - so this helper sends ADD messages for
   SKIP_TASKBAR, SKIP_PAGER and the KDE-specific SKIP_SWITCHER.

   Build: gcc -O2 -o x11skip x11skip.c -lX11 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <X11/Xlib.h>
#include <X11/Xatom.h>

static void send_state (Display *d, Window w, Atom a1, Atom a2) {
    XEvent e;
    memset(&e, 0, sizeof(e));
    e.xclient.type = ClientMessage;
    e.xclient.window = w;
    e.xclient.message_type = XInternAtom(d, "_NET_WM_STATE", False);
    e.xclient.format = 32;
    e.xclient.data.l[0] = 1;   /* _NET_WM_STATE_ADD */
    e.xclient.data.l[1] = (long)a1;
    e.xclient.data.l[2] = (long)a2;
    e.xclient.data.l[3] = 1;   /* source indication: normal application */
    e.xclient.data.l[4] = 0;
    XSendEvent(d, DefaultRootWindow(d), False,
               SubstructureRedirectMask | SubstructureNotifyMask, &e);
}

int main (int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "usage: %s <window-xid>\n", argv[0]);
        return 2;
    }
    Display *d = XOpenDisplay(NULL);
    if (!d) {
        fprintf(stderr, "x11skip: cannot open DISPLAY\n");
        return 1;
    }
    Window w = (Window)strtoul(argv[1], NULL, 0);
    if (!w) {
        fprintf(stderr, "x11skip: invalid window id\n");
        XCloseDisplay(d);
        return 2;
    }

    send_state(d, w,
               XInternAtom(d, "_NET_WM_STATE_SKIP_TASKBAR", False),
               XInternAtom(d, "_NET_WM_STATE_SKIP_PAGER", False));
    send_state(d, w,
               XInternAtom(d, "_NET_WM_STATE_SKIP_SWITCHER", False), 0);

    XSync(d, False);
    XCloseDisplay(d);
    return 0;
}
