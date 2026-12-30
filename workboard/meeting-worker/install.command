#!/bin/zsh
# 회의 자동 기록을 이 맥에 설치한다. 다시 실행하면 업데이트하거나 토큰을 바꾼다.  제거: install.command --remove
set -e
SOURCE="${0:A:h}"
HOME_DIR="$HOME/Library/Application Support/studymeta-meeting-worker"
NAME=com.studymeta.meeting-worker
PLIST="$HOME/Library/LaunchAgents/$NAME.plist"
launchctl bootout "gui/$UID/$NAME" 2>/dev/null || true
if [[ "$1" == "--remove" ]]; then
  rm -f "$PLIST"
  security delete-generic-password -s studymeta-meeting-worker >/dev/null 2>&1 || true
  echo "자동 기록을 껐어요. 내려받은 모델과 프로그램은 이 폴더를 휴지통에 넣으면 지워져요:"; echo "$HOME_DIR"
  exit 0
fi
[[ "$(uname -m)" == arm64 ]] || { echo "Apple Silicon 맥에서만 쓸 수 있어요."; exit 1; }
# launchd는 바탕화면 폴더를 읽지 못하므로 실행 파일을 여기로 복사한다.
mkdir -p "$HOME_DIR" "$HOME/Library/LaunchAgents"
cp "$SOURCE/worker.py" "$SOURCE/engine.py" "$SOURCE/requirements.txt" "$HOME_DIR/"
echo "1/3 Whisper를 설치해요. 처음에는 몇 분 걸려요."
[[ -x "$HOME_DIR/venv/bin/python" ]] || python3 -m venv "$HOME_DIR/venv"
"$HOME_DIR/venv/bin/pip" install -q --disable-pip-version-check --only-binary :all: -r "$HOME_DIR/requirements.txt"
echo "2/3 음성인식 모델(약 460MB)을 준비해요."
export HF_HOME="$HOME_DIR/models"
"$HOME_DIR/venv/bin/python" -c "from huggingface_hub import snapshot_download as d; d('mlx-community/whisper-large-v3-turbo-q4')"
echo "3/3 워크스페이스의 계정 · AI 연결 화면에서 만든 개인 연결 토큰을 붙여넣어 주세요. 입력한 글자는 보이지 않고, 두 번 물어봐요."
security add-generic-password -U -a "$USER" -s studymeta-meeting-worker -T /usr/bin/security -w
cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>$NAME</string>
<key>ProgramArguments</key><array><string>$HOME_DIR/venv/bin/python</string><string>$HOME_DIR/worker.py</string></array>
<key>EnvironmentVariables</key><dict><key>HF_HOME</key><string>$HOME_DIR/models</string><key>HF_HUB_OFFLINE</key><string>1</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ProcessType</key><string>Background</string>
<key>StandardOutPath</key><string>$HOME_DIR/worker.log</string><key>StandardErrorPath</key><string>$HOME_DIR/worker.log</string>
</dict></plist>
P
launchctl bootstrap "gui/$UID" "$PLIST"
echo "끝났어요. 맥이 켜져 있으면 새 회의 녹음이 자동으로 글이 돼요."
