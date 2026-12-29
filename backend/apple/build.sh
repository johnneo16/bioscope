#!/bin/sh
# Builds the program that lets the backend use Apple's on-device model.
# Needs a Mac with Apple Intelligence turned on, macOS 26 or later, and Xcode.
set -e
cd "$(dirname "$0")"
swiftc -O -parse-as-library reader.swift -o reader
echo "Built. Restart the API to use it."
