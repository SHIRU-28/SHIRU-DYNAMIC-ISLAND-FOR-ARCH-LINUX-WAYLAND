/* cursorpos — prints X11 root-window pointer position every ~8ms (≈120Hz;
   main polls at the current display's frame interval, 8ms@120Hz / 17ms@60Hz).
   Electron's screen.getCursorScreenPoint() is frozen on Linux Wayland while a
   window ignores mouse events (it only updates from events the app receives),
   so main.js polls this helper for the live cursor position instead.
   Build: gcc -O2 -o cursorpos cursorpos.c -lX11 */
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <X11/Xlib.h>

int main(void) {
    Display *dpy = XOpenDisplay(NULL);
    if (!dpy) { fprintf(stderr, "cursorpos: cannot open DISPLAY\n"); return 1; }
    Window root = DefaultRootWindow(dpy);
    for (;;) {
        Window rw, cw;
        int rx, ry, wx, wy;
        unsigned int mask;
        if (XQueryPointer(dpy, root, &rw, &cw, &rx, &ry, &wx, &wy, &mask)) {
            printf("%d %d\n", rx, ry);
            fflush(stdout);
        }
        usleep(8000);
    }
    return 0;
}
