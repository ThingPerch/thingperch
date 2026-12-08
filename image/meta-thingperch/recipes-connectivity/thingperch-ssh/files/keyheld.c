// thingperch-keyheld CODE: exit 0 if the key with that Linux code (28 = knob press) is held on any input device
#include <fcntl.h>
#include <glob.h>
#include <linux/input.h>
#include <stdlib.h>
#include <sys/ioctl.h>
#include <unistd.h>

int main(int argc, char **argv) {
    int code = argc > 1 ? atoi(argv[1]) : -1;
    glob_t g;
    if (code < 0 || code > KEY_MAX || glob("/dev/input/event*", 0, NULL, &g)) return 1;
    for (size_t i = 0; i < g.gl_pathc; i++) {
        unsigned char bits[KEY_MAX / 8 + 1] = {0};
        int fd = open(g.gl_pathv[i], O_RDONLY);
        if (fd < 0) continue;
        int ok = ioctl(fd, EVIOCGKEY(sizeof bits), bits) >= 0;
        close(fd);
        if (ok && (bits[code / 8] & (1 << (code % 8)))) return 0;
    }
    return 1;
}
