#!/bin/sh
# whatever is printed reaches the page: JSON becomes an object, anything else a string
printf '{"uptime":"%s","kernel":"%s"}\n' "$(uptime -p)" "$(uname -r)"
