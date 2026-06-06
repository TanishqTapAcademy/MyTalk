#!/usr/bin/env bash
# Fetch + build the whisper.cpp engine for LOCAL DEVELOPMENT (this machine).
# Produces:
#   resources/whisper/<mac-arm64|mac-x64>/whisper-cli   (CPU-only binary)
#   resources/models/ggml-base.en.bin                   (English model)
#
# Upstream: https://github.com/ggml-org/whisper.cpp.git  (we fork later for release)
set -euo pipefail

REPO="https://github.com/ggml-org/whisper.cpp.git"
SRC="${TMPDIR:-/tmp}/whisper.cpp"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Map this machine to our resources subfolder layout.
case "$(uname -s)-$(uname -m)" in
  Darwin-arm64) SUBDIR="mac-arm64" ;;
  Darwin-x86_64) SUBDIR="mac-x64" ;;
  *) echo "Unsupported dev platform: $(uname -s)-$(uname -m)"; exit 1 ;;
esac

echo "==> Cloning whisper.cpp (if needed)"
if [ ! -d "$SRC/.git" ]; then
  git clone --depth 1 "$REPO" "$SRC"
fi

echo "==> Building whisper-cli (CPU-only, STATIC, no BLAS/GPU)"
# Static (BUILD_SHARED_LIBS=OFF) => self-contained binary, no loose .dylib/.dll
# to ship. Matches our locked packaging decision for zero-install distribution.
rm -rf "$SRC/build"
cmake -S "$SRC" -B "$SRC/build" \
  -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF \
  -DGGML_STATIC=ON \
  -DGGML_NATIVE=OFF \
  -DGGML_BLAS=OFF \
  -DGGML_METAL=OFF \
  -DGGML_OPENMP=OFF \
  -DWHISPER_BUILD_TESTS=OFF \
  -DWHISPER_BUILD_SERVER=OFF \
  -DWHISPER_BUILD_EXAMPLES=ON
cmake --build "$SRC/build" --config Release --target whisper-cli -j

echo "==> Installing binary into resources/whisper/$SUBDIR"
mkdir -p "$ROOT/resources/whisper/$SUBDIR"
cp "$SRC/build/bin/whisper-cli" "$ROOT/resources/whisper/$SUBDIR/whisper-cli"

echo "==> Downloading model ggml-base.en"
mkdir -p "$ROOT/resources/models"
bash "$SRC/models/download-ggml-model.sh" base.en
cp "$SRC/models/ggml-base.en.bin" "$ROOT/resources/models/ggml-base.en.bin"

echo "==> Done."
echo "    binary: resources/whisper/$SUBDIR/whisper-cli"
echo "    model : resources/models/ggml-base.en.bin"
