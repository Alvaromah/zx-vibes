; __NAME__ — ZX Spectrum Next starter
; Demonstrates Z80N, NextReg fallback colour, a copper raster split and a
; direct-boot IM2 frame interrupt (the Next profile ships no ROM ISR).
; Edit running code — after EVERY change: zxs verify
        ORG 0x8000

start:
        ld sp, 0xFF00
        ld a, 2
        out (0xFE), a           ; border = red (port 0xFE)

        ; Z80N: SWAPNIB 0x12 -> 0x21, MIRROR 0x21 -> 0x84
        ld a, 0x12
        swapnib
        mirror
        ld (0x9001), a

        ; Next video: hide the ULA so the fallback colour is visible (magenta)
        nextreg 0x68, 0x80
        nextreg 0x4A, 0xE3

        ; Upload a copper program: WAIT line 100 dot 0, MOVE 0x4A=green, HALT
        ld hl, copper_bytes
        ld b, copper_bytes_end - copper_bytes
upload:
        ld a, (hl)
        nextreg 0x60, a
        inc hl
        djnz upload
        nextreg 0x62, 0xC0      ; enable copper, mode 3 (restart every frame)

        ; Direct boot has no NextZXOS ROM at 0x0038. Map a RAM page at 0x0000,
        ; put our IM 2 handler vector at 0x00FF (I=0, data bus=0xFF), enable IM 2.
        nextreg 0x50, 0x20
        ld hl, isr
        ld (0x00FF), hl
        ld a, 0
        ld i, a
        im 2
        ei

        ld a, 0x2A
        ld (0x9000), a

loop:
        halt
        jr loop

isr:
        push af
        ld a, (0x9002)
        inc a
        ld (0x9002), a
        pop af
        ei
        reti

copper_bytes:
        db 0x80, 0x64, 0x4A, 0x0C, 0xFF, 0xFF
copper_bytes_end:
