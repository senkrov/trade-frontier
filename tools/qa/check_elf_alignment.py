#!/usr/bin/env python3
"""Verify 16 KB (0x4000) ELF PT_LOAD alignment for 64-bit native libraries in an APK."""

import struct
import sys
import zipfile

PAGE_SIZE_16KB = 0x4000
PT_LOAD = 1


def check_apk(apk_path: str) -> int:
    checked = 0
    failures: list[str] = []
    with zipfile.ZipFile(apk_path, "r") as zf:
        for name in zf.namelist():
            if not (name.startswith("lib/") and name.endswith(".so")):
                continue
            data = zf.read(name)
            if len(data) < 64 or data[:4] != b"\x7fELF" or data[4] != 2:
                continue
            endian = "<" if data[5] == 1 else ">"
            e_phoff = struct.unpack_from(endian + "Q", data, 32)[0]
            e_phentsize, e_phnum = struct.unpack_from(endian + "HH", data, 54)
            checked += 1
            for i in range(e_phnum):
                off = e_phoff + i * e_phentsize
                p_type = struct.unpack_from(endian + "I", data, off)[0]
                if p_type != PT_LOAD:
                    continue
                p_align = struct.unpack_from(endian + "Q", data, off + 48)[0]
                if p_align < PAGE_SIZE_16KB or (p_align % PAGE_SIZE_16KB) != 0:
                    failures.append(f"{name}: PT_LOAD[{i}] p_align=0x{p_align:x} (< 0x4000)")
                    break

    if failures:
        for msg in failures:
            print(f"FAIL: {msg}", file=sys.stderr)
        return 1

    print(f"OK: {checked} 64-bit .so libraries checked in {apk_path} (16 KB page compatible).")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: check_elf_alignment.py <path-to-apk>", file=sys.stderr)
        sys.exit(2)
    sys.exit(check_apk(sys.argv[1]))
