# __NAME__ - zx-vibes Next shortcuts

ZXS ?= npm run zxs --

build:
	$(ZXS) build --nex

run: build
	$(ZXS) run --frames 300 --screenshot screen.png --json

test:
	$(ZXS) verify

wav:
	$(ZXS) run --frames 300 --wav next.wav --json

.PHONY: build run test wav
