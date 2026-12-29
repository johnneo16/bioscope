"""Tests must give the same result on every computer, so Apple's model stays off."""

import os

os.environ["BIOSCOPE_APPLE"] = "0"
