# Maintainer: SHIRU <shiru@example.com>
pkgname=shiru-island-git
_pkgname=shiru-island
pkgver=r14.0d694c5
pkgrel=1
pkgdesc="Custom top-center Dynamic Island widget for KDE Plasma Wayland"
arch=('x86_64')
url="https://github.com/SHIRU-28/SHIRU-DYNAMIC-ISLAND-FOR-ARCH-LINUX-WAYLAND"
license=('MIT')
depends=('electron' 'pacman-contrib' 'networkmanager' 'bluez' 'bluez-utils' 'upower' 'libx11' 'libxext')
makedepends=('git' 'npm' 'nodejs' 'gcc' 'libx11' 'libxext')
provides=("$_pkgname")
conflicts=("$_pkgname")
source=("$pkgname::git+$url.git")
sha256sums=('SKIP')
options=('!debug')

pkgver() {
    cd "$srcdir/$pkgname"
    printf "r%s.%s" "$(git rev-list --count HEAD)" "$(git rev-parse --short HEAD)"
}

build() {
    cd "$srcdir/$pkgname"
    npm install --omit=dev
    # cursor-position fallback helper for click-through (pre-Phase-7 path)
    gcc -O2 -o cursorpos cursorpos.c -lX11
    # X11 ShapeInput helper: restricts input/click-through to capturable rects
    # and keeps hover live over native Wayland surfaces
    gcc -O2 -o xinputregion xinputregion.c -lX11 -lXext
    # EWMH state helper: keeps the dock window out of the task manager/switcher
    gcc -O2 -o x11skip x11skip.c -lX11
}

package() {
    cd "$srcdir/$pkgname"

    install -d "$pkgdir/usr/lib/$_pkgname"
    cp -r main.js preload.js settings.js settings-registry.js package.json renderer settings-window daemon node_modules \
        "$pkgdir/usr/lib/$_pkgname/"
    install -m755 cursorpos "$pkgdir/usr/lib/$_pkgname/cursorpos"
    install -m755 xinputregion "$pkgdir/usr/lib/$_pkgname/xinputregion"
    install -m755 x11skip "$pkgdir/usr/lib/$_pkgname/x11skip"
    # never ship the local *.pre-* backups
    find "$pkgdir/usr/lib/$_pkgname" -name '*.pre-*' -delete

    install -d "$pkgdir/usr/lib/systemd/user"
    install -m644 shiru-island.service "$pkgdir/usr/lib/systemd/user/shiru-island.service"

    install -d "$pkgdir/usr/bin"
    install -m755 scripts/shiru-island-setup "$pkgdir/usr/bin/shiru-island-setup"

    install -Dm644 LICENSE "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}
