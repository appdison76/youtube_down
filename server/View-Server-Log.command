#!/bin/bash
# YouTube Down 서버 로그 보기 (더블클릭)
# 서버는 백그라운드에서 따로 돌고 있어서, 이 창을 닫아도 서버는 꺼지지 않아요.
LOG="$HOME/Library/Logs/youtube-down-server.log"
echo "=== 서버 로그: $LOG ==="
echo "=== (이 창을 닫아도 서버는 계속 실행돼요) ==="
echo ""
touch "$LOG"
tail -n 100 -F "$LOG"
exit 0  # 재시작으로 로그가 끝나면 창이 깔끔하게 닫히도록
