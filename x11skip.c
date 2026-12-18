/* x11skip — add the "not an application window" EWMH states to a window.

   Usage: x11skip <window-xid>

   Electron maps the island as a dock (type: 'dock') so KWin keeps it out of
   the Overview, but the dock type does not carry _NET_WM_STATE_SKIP_TASKBAR,
   so the Plasma task manager still lists it as an "electron / Dynamic Island"
   entry. This helper merges SKIP_TASKBAR, SKIP_PAGER and the KDE-specific
   SKIP_SWITCHER into the existing _NET_WM_STATE atoms (keeping ABOVE /
   STAYS_ON_TOP etc. intact).

   Build: gcc -O2 -o x11skip x11skip.c -lX11 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <X11/Xlib.h>
#include <X11/Xatom.h>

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

    Atom stateAtom = XInternAtom(d, "_NET_WM_STATE", False);
    const char *wanted[] = {
        "_NET_WM_STATE_SKIP_TASKBAR",
        "_NET_WM_STATE_SKIP_PAGER",
        "_NET_WM_STATE_SKIP_SWITCHER"
    };
    const int wantN = (int)(sizeof(wanted) / sizeof(wanted[0]));

    Atom current[64];
    int n = 0;
    Atom type;
    int fmt;
    unsigned long count, after;
    unsigned char *data = NULL;
    if (XGetWindowProperty(d, w, stateAtom, 0, 64, False, XA_ATOM,
                           &type, &fmt, &count, &after, &data) == Success && data) {
        Atom *atoms = (Atom *)data;
        for (unsigned long i = 0; i < count && n < 64; i++) current[n++] = atoms[i];
        XFree(data);
    }

    for (int i = 0; i < wantN; i++) {
        Atom a = XInternAtom(d, wanted[i], False);
        int found = 0;
        for (int j = 0; j < n; j++) if (current[j] == a) { found = 1; break; }
        if (!found && n < 64) current[n++] = a;
    }

    XChangeProperty(d, w, stateAtom, XA_ATOM, 32, PropModeReplace,
                    (unsigned char *)current, n);
    XSync(d, False);
    XCloseDisplay(d);
    return 0;
}
