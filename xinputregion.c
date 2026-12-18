/* xinputregion — set (or clear) the X11 ShapeInput region of a window.

   Usage: xinputregion <window-xid> [x y width height ...]

   The Shiru island window is a transparent 900x700 X11 window. Under KWin
   Wayland, XQueryPointer / pointer events only update while the pointer is
   over a real X11 input region; with setIgnoreMouseEvents(true) (empty input
   region) over a native Wayland surface the pointer position goes stale, so
   the renderer's hover strip stops receiving hover/reveal events.

   Instead of toggling ignoreMouseEvents from a polling loop, main.js keeps the
   window's bounding box intact for rendering and gives it only the input shape
   the renderer reported as capturable (hidden hint strip, visible island zone,
   or the full window while a panel is open). Outside that region clicks fall
   through natively; inside it hover/click events are delivered normally and
   the X11 pointer position stays live. Passing no rectangles sets an empty
   input region (click-through everywhere).

   Build: gcc -O2 -o xinputregion xinputregion.c -lX11 -lXext */
#include <stdio.h>
#include <stdlib.h>
#include <X11/Xlib.h>
#include <X11/extensions/shape.h>

int main (int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr, "usage: %s <window-xid> [x y width height ...]\n", argv[0]);
        return 2;
    }

    Display *d = XOpenDisplay(NULL);
    if (!d) {
        fprintf(stderr, "xinputregion: cannot open DISPLAY\n");
        return 1;
    }

    Window w = (Window)strtoul(argv[1], NULL, 0);
    if (!w) {
        fprintf(stderr, "xinputregion: invalid window id\n");
        XCloseDisplay(d);
        return 2;
    }

    int cap = argc > 2 ? (argc - 2) / 4 : 0;
    int n = 0;
    XRectangle *rects = NULL;
    if (cap > 0) {
        rects = calloc((size_t)cap, sizeof(*rects));
        if (!rects) {
            fprintf(stderr, "xinputregion: out of memory\n");
            XCloseDisplay(d);
            return 1;
        }
        for (int i = 0; i < cap; i++) {
            char *end = NULL;
            long x = strtol(argv[2 + i * 4 + 0], &end, 10);
            long y = strtol(argv[2 + i * 4 + 1], &end, 10);
            long rw = strtol(argv[2 + i * 4 + 2], &end, 10);
            long rh = strtol(argv[2 + i * 4 + 3], &end, 10);
            if (rw <= 0 || rh <= 0) continue;
            if (rw > 65535) rw = 65535;
            if (rh > 65535) rh = 65535;
            rects[n].x = (short)x;
            rects[n].y = (short)y;
            rects[n].width = (unsigned short)rw;
            rects[n].height = (unsigned short)rh;
            n++;
        }
    }

    XShapeCombineRectangles(d, w, ShapeInput, 0, 0, rects, n, ShapeSet, Unsorted);
    XSync(d, False);
    free(rects);
    XCloseDisplay(d);
    return 0;
}
