#!/usr/bin/env bash
# 一键：重新编译镜像 → 更新容器 → 重启服务 → 健康检查 → 冒烟验证（失败自动回滚）
#
#   ./scripts/docker-rebuild.sh               # 增量构建（有缓存，最快）
#   ./scripts/docker-rebuild.sh --no-cache    # 全量重建（依赖变更、排查诡异问题用）
#   ./scripts/docker-rebuild.sh --prune       # 成功后删掉更早的悬空镜像，省磁盘
#   ./scripts/docker-rebuild.sh --no-verify   # 跳过冒烟验证（不推荐）
#   ./scripts/docker-rebuild.sh --logs        # 结束后跟踪容器日志（Ctrl+C 退出），服务不受影响
#
# 退出码：0 成功；1 失败（已尝试回滚）；2 前置条件不满足
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2

SERVICE="strategy-web"
CONTAINER="strategy-web"
IMAGE="strategy-web:latest"
ROLLBACK_TAG="strategy-web:rollback"
COMPOSE_FILE="$ROOT/docker-compose.yml"
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-120}   # 等健康的秒数
BASE_URL=${BASE_URL:-http://127.0.0.1:3000}

NO_CACHE=0
DO_VERIFY=1
DO_PRUNE=0
FOLLOW_LOGS=0
for arg in "$@"; do
  case "$arg" in
    --no-cache) NO_CACHE=1 ;;
    --no-verify) DO_VERIFY=0 ;;
    --prune) DO_PRUNE=1 ;;
    --logs) FOLLOW_LOGS=1 ;;
    --keep|--) : ;;
    -h|--help) sed -n '2,10p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数：${arg}（用 --help 看用法）" >&2; exit 2 ;;
  esac
done

STAMP() { date '+%H:%M:%S'; }
step() { printf '\n\033[1;36m[%s] %s\033[0m\n' "$(STAMP)" "$*"; }
ok()   { printf '\033[1;32m  ✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m  ! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m  ✗ %s\033[0m\n' "$*" >&2; exit "${2:-1}"; }

# compose 命令：优先 v2 插件，兼容独立版 docker-compose
if docker compose version >/dev/null 2>&1; then
  DC=(docker compose -f "$COMPOSE_FILE")
elif command -v docker-compose >/dev/null 2>&1; then
  DC=(docker-compose -f "$COMPOSE_FILE")
else
  die "未安装 docker compose / docker-compose" 2
fi

# ---------------------------------- 前置检查 ----------------------------------
step "前置检查"
command -v docker >/dev/null 2>&1 || die "未安装 docker" 2
docker info >/dev/null 2>&1 || die "Docker 守护进程未运行（Docker Desktop 启动了吗？）" 2
[[ -f "$COMPOSE_FILE" ]] || die "找不到 $COMPOSE_FILE" 2
ok "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null) / $("${DC[@]}" version --short 2>/dev/null | head -1)"
ok "项目目录：$ROOT"

# 记录当前镜像，供失败回滚
PREV_IMAGE_ID="$(docker image inspect -f '{{.Id}}' "$IMAGE" 2>/dev/null || true)"
if [[ -n "$PREV_IMAGE_ID" ]]; then
  docker tag "$IMAGE" "$ROLLBACK_TAG" >/dev/null 2>&1 && ok "已存档回滚镜像：$ROLLBACK_TAG"
else
  warn "当前没有 ${IMAGE}，首次构建不做回滚存档"
fi
BEFORE_STATUS="$("${DC[@]}" ps --format '{{.Status}}' 2>/dev/null | head -1)"

# ----------------------------------- 构建 ------------------------------------
step "构建镜像 ${IMAGE}$([[ $NO_CACHE -eq 1 ]] && echo '（--no-cache 全量）')"
BUILD_START=$(date +%s)
# 注意：macOS 自带 bash 3.2，空数组在 set -u 下展开会报 unbound，这里分支写死
if [[ $NO_CACHE -eq 1 ]]; then
  "${DC[@]}" build --no-cache "$SERVICE" || die "镜像构建失败，服务未做任何改动（仍在跑：${BEFORE_STATUS:-未知}）"
else
  "${DC[@]}" build "$SERVICE" || die "镜像构建失败，服务未做任何改动（仍在跑：${BEFORE_STATUS:-未知}）"
fi
BUILD_SEC=$(( $(date +%s) - BUILD_START ))
NEW_IMAGE_ID="$(docker image inspect -f '{{.Id}}' "$IMAGE")"
ok "构建完成，用时 ${BUILD_SEC}s，镜像 ${NEW_IMAGE_ID:7:12}"

# ----------------------------------- 重启 ------------------------------------
step "更新并重启容器"
if ! "${DC[@]}" up -d --remove-orphans; then
  die "docker compose up 失败，见上方输出"
fi
ok "容器已按新镜像重建"

# --------------------------------- 健康等待 ----------------------------------
step "等待健康检查（最多 ${HEALTH_TIMEOUT}s）"
deadline=$(( $(date +%s) + HEALTH_TIMEOUT ))
health="unknown"
while :; do
  health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$CONTAINER" 2>/dev/null || echo missing)"
  case "$health" in
    healthy) ok "健康状态：healthy"; break ;;
    none)    ok "容器未定义 HEALTHCHECK，改为依赖冒烟验证"; break ;;
    missing)
      die "容器 $CONTAINER 不存在（up 之后被删除或崩溃重启中）" ;;
  esac
  if [[ $(date +%s) -ge $deadline ]]; then
    warn "超过 ${HEALTH_TIMEOUT}s 仍未 healthy（当前：${health}），输出最近日志："
    "${DC[@]}" logs --tail=40 "$SERVICE" 2>&1 | sed 's/^/    /'
    rollback "健康检查超时"
  fi
  sleep 2
done

# --------------------------------- 冒烟验证 ----------------------------------
NEW_IMAGE_NOW="$(docker image inspect -f '{{.Id}}' "$CONTAINER" 2>/dev/null || true)"
if [[ -n "$NEW_IMAGE_NOW" && "$NEW_IMAGE_NOW" != "$NEW_IMAGE_ID" ]]; then
  warn "容器实际镜像与刚构建的不一致（可能被其它 compose 文件覆盖）"
fi

rollback() {
  local reason="$1"
  [[ -n "$PREV_IMAGE_ID" ]] || die "${reason}，且无回滚镜像可用" 1
  warn "开始回滚到上一个镜像 ..."
  docker tag "$ROLLBACK_TAG" "$IMAGE" >/dev/null 2>&1 \
    && "${DC[@]}" up -d --force-recreate >/dev/null 2>&1 \
    && ok "已回滚到 ${ROLLBACK_TAG}，服务恢复为上一版本" \
    || die "${reason}，回滚也失败了，请手动检查：${DC[*]} ps / logs" 1
  exit 1
}

http_code() { curl -q -s -o /dev/null -m 10 -w '%{http_code}' "$1" || echo 000; }

if [[ $DO_VERIFY -eq 1 ]]; then
  step "冒烟验证 ${BASE_URL}"
  # 1) 元信息
  meta="$(curl -q -s -m 10 "$BASE_URL/api/meta" || true)"
  total="$(printf '%s' "$meta" | sed -n 's/.*"totalStrategies":\([0-9]*\).*/\1/p')"
  if [[ -n "$total" && "$total" -gt 0 ]]; then
    ok "GET /api/meta  策略总量 ${total}"
  else
    rollback "GET /api/meta 异常：${meta:0:120}"
  fi

  # 2) 首页
  code="$(http_code "$BASE_URL/")"
  [[ "$code" == "200" ]] && ok "GET /          HTTP $code" || rollback "首页返回 $code"

  # 3) 列表接口 + 分享链接（每轮取真实 hash，验证 /s/<hash> 链路）
  list="$(curl -q -s -m 15 "$BASE_URL/api/strategies?pageSize=1" || true)"
  hash="$(printf '%s' "$list" | sed -n 's/.*"hash":"\([0-9a-f]\{12\}\)".*/\1/p')"
  if [[ -z "$hash" ]]; then
    rollback "GET /api/strategies 未返回 hash 字段：${list:0:120}"
  fi
  ok "GET /api/strategies  首条 hash=${hash}"

  code="$(http_code "$BASE_URL/s/$hash")"
  [[ "$code" == "200" ]] && ok "GET /s/$hash  HTTP ${code}（分享链接可用）" || rollback "分享链接返回 $code"

  # 4) 容器内网络自检（确认真的是新代码在跑）
  if docker exec "$CONTAINER" node -e "fetch('http://127.0.0.1:3000/api/meta').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    ok "容器内自检通过"
  else
    warn "容器内自检失败（可能只是 node 版本差异，不影响外网访问）"
  fi
fi

# ---------------------------------- 收尾 ------------------------------------
step "完成"
"${DC[@]}" ps
ok "服务已更新：${BASE_URL}"
docker image ls --format '{{.Repository}}:{{.Tag}}\t{{.ID}}\t{{.CreatedSince}}\t{{.Size}}' \
  | grep -E "^${IMAGE%:*}" | head -5 | sed 's/^/    /'
printf '  %s\n' "回滚镜像保留：${ROLLBACK_TAG}（确认无问题后可 docker rmi ${ROLLBACK_TAG}）"

if [[ $DO_PRUNE -eq 1 ]]; then
  step "清理悬空镜像"
  docker image prune -f | sed 's/^/    /'
fi

if [[ $FOLLOW_LOGS -eq 1 ]]; then
  step "跟踪容器日志（Ctrl+C 退出，不影响服务）"
  "${DC[@]}" logs -f --tail=30 "$SERVICE"
fi

exit 0
