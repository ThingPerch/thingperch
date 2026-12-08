SUMMARY = "ThingPerch dashboard UI (Claude usage, Spotify, quick links)"
DESCRIPTION = "Static page loaded by the chromium kiosk from file://. Data and actions come from the laptop service through an SSH reverse tunnel on localhost:28750; it shows 'PC non collegato' while the tunnel is down. Synced from ../ui by scripts/sync-ui.sh."
LICENSE = "MIT"
LIC_FILES_CHKSUM = "file://${COMMON_LICENSE_DIR}/MIT;md5=0835ade698e0bcf8506ecda2f7b4f302"

SRC_URI = "file://dashboard.html"
S = "${UNPACKDIR}"

inherit allarch

do_install() {
    install -d ${D}${datadir}/thingperch-ui
    install -m 0644 ${S}/dashboard.html ${D}${datadir}/thingperch-ui/dashboard.html
}

FILES:${PN} = "${datadir}/thingperch-ui"
