SUMMARY = "Root over SSH only with the key paired by the laptop"
DESCRIPTION = "Until a laptop has paired, root accepts an empty password over the USB link, so the first ThingPerch install can push its key. \
After that only the paired key works. Holding the knob down while the device boots clears the pairing."
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"

SRC_URI = "file://thingperch-ssh-auth file://thingperch-ssh-auth.service file://keyheld.c"
S = "${UNPACKDIR}"

inherit systemd
SYSTEMD_SERVICE:${PN} = "thingperch-ssh-auth.service"
SYSTEMD_AUTO_ENABLE = "enable"

do_compile() {
    ${CC} ${CFLAGS} ${LDFLAGS} -O2 -o ${B}/thingperch-keyheld ${S}/keyheld.c
}

do_install() {
    install -d ${D}${sbindir} ${D}${systemd_system_unitdir} ${D}${sysconfdir}/ssh/sshd_config.d
    install -m 0755 ${S}/thingperch-ssh-auth ${D}${sbindir}/
    install -m 0755 ${B}/thingperch-keyheld ${D}${sbindir}/
    install -m 0644 ${S}/thingperch-ssh-auth.service ${D}${systemd_system_unitdir}/
    # rootfs is read-only: the policy is written at boot under /run. sshd_config Includes sshd_config.d first, and the first value wins.
    ln -sf /run/thingperch/sshd.conf ${D}${sysconfdir}/ssh/sshd_config.d/50-thingperch.conf
}

FILES:${PN} = "${sbindir} ${systemd_system_unitdir} ${sysconfdir}/ssh/sshd_config.d"
RDEPENDS:${PN} = "openssh-sshd"
