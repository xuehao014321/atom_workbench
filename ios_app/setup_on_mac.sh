#!/bin/bash
set -e
cd "$(dirname "$0")"

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "⏳ 正在通过 Homebrew 安装 xcodegen..."
  if ! command -v brew >/dev/null 2>&1; then
    echo "❌ 未检测到 Homebrew。你可以："
    echo "   1) 先安装 Homebrew: /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
    echo "   2) 或直接按 README_MAC_BUILD.md 中的方式在 Xcode 手动拖入文件"
    exit 1
  fi
  brew install xcodegen
fi

echo "🛠️ 正在生成 AtomicLife.xcodeproj ..."
xcodegen generate
echo "✅ 生成完成！正在打开 Xcode..."
open AtomicLife.xcodeproj
