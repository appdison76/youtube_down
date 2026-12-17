#!/bin/bash
# 맥: 더블클릭하면 서버를 안전하게 재시작하고, 이 창에서 서버 로그를 계속 보여줍니다.
# 서버 자체는 백그라운드 자동 실행(com.mini.youtube-down-server)이 돌리므로
# 이 창을 닫아도 서버는 꺼지지 않습니다.
LOG="$HOME/Library/Logs/youtube-down-server.log"
echo "MelodySnap 서버를 재시작합니다..."
launchctl kickstart -k gui/$(id -u)/com.mini.youtube-down-server
for i in $(seq 1 20); do
  if [ "$(curl -s -m 3 -o /dev/null -w '%{http_code}' http://localhost:3000/health)" = "200" ]; then
    echo "✅ 서버 정상 (localhost:3000)"
    if [ "$(curl -s -m 10 -o /dev/null -w '%{http_code}' https://melodysnap.mediacommercelab.com/health)" = "200" ]; then
      echo "✅ 공개 주소 정상 (melodysnap.mediacommercelab.com)"
    else
      echo "⚠️ 공개 주소 응답 없음 - Cloudflare 터널 확인 필요"
    fi
    break
  fi
  sleep 2
  [ "$i" = 20 ] && echo "❌ 40초 안에 서버가 켜지지 않았습니다. 아래 로그를 확인하세요."
done
# 기존 로그 창 닫기: 열려 있던 로그(tail)를 끝내면 그 창은 정상 종료되어 자동으로 닫힘
pkill -f "tail -n [0-9]* -F .*youtube-down-server.log" 2>/dev/null
for _ in 1 2 3 4 5; do   # 창이 완전히 끝날 때까지 잠깐 기다리며 닫기
  sleep 1
  osascript -e 'tell application "Terminal" to close (every window whose busy is false and (name contains "Server-Log" or name contains "Start-Server"))' >/dev/null 2>&1
done
echo ""
echo "=== 서버 로그 (이 창을 닫아도 서버는 계속 실행돼요) ==="
tail -n 30 -F "$LOG"
exit 0
