; next-copper-split demo — NextReg fallback + copper split + own IM 2 ISR.
        ORG 0x8000

start:
        ld sp, 0xFF00
        ld a, 2
        out (0xFE), a

        ld a, 0x12             ; Z80N: SWAPNIB -> 0x21, MIRROR -> 0x84
        swapnib
        mirror
        ld (0x9001), a

        nextreg 0x68, 0x80     ; hide ULA so the fallback colour is visible
        nextreg 0x4A, 0xE3     ; fallback magenta

        ld hl, copper_bytes
        ld b, copper_bytes_end - copper_bytes
upload:
        ld a, (hl)
        nextreg 0x60, a
        inc hl
        djnz upload
        nextreg 0x62, 0xC0     ; copper mode 3 (restart at frame start)

        nextreg 0x50, 0x20     ; map RAM page 0x20 at 0x0000 for the vector
        ld hl, isr
        ld (0x00FF), hl        ; IM 2 vector for I=0, data bus 0xFF
        xor a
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
