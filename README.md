# Spark Pass Deepin Sync Server

GXDE/Deepin 云同步的新服务端，使用 Spark Pass OIDC 认证，替代已缺失的闭源
Deepin 同步服务。

## 特性

- Spark Pass Access Token 校验（OIDC introspection）
- 设备级凭证（Device Token 只显示一次）
- 11 个同步模块：network、audio、peripherals、updater、dock、launcher、
  background、screensaver、appearance、power、screen_edge
- Wi‑Fi 个人 WPA/WPA2/WPA3 密码同步
- AES-256-GCM 信封加密：每账户 DEK + 主密钥封装
- revision 冲突检测（409）
- 审计、限流、健康检查
- 账户删除时 crypto-shredding
- 主密钥轮换脚本

## 安全模型

服务端托管密钥（方案 C）：服务端可以解密 Wi‑Fi 密码。必须保护
`SYNC_MASTER_KEY`、数据库和备份。数据库只存密文；日志/审计不记录秘密。

每个同步请求需要：

```text
Authorization: Bearer <Spark Pass access token>
X-Device-Token: <device token>
```

Access Token 必须由 `SPARK_PASS_TOKEN_CLIENT_ID`（默认 `deepin-sync`）签发。

## 本地运行

```bash
cp .env.example .env
# 填写数据库、Redis、Spark Pass introspection 凭据、主密钥

pnpm install
pnpm prisma generate
pnpm prisma migrate dev

# 需要 PostgreSQL/Redis
pnpm dev
```

健康检查：

```bash
curl http://localhost:4200/health
curl http://localhost:4200/health/ready
```

## 测试

集成测试需要真实 PostgreSQL 与 Redis：

```bash
createdb deepin_sync_test
DATABASE_URL='postgresql://user:pass@localhost:5432/deepin_sync_test?schema=public' \
  pnpm prisma migrate deploy

TEST_DATABASE_URL='postgresql://user:pass@localhost:5432/deepin_sync_test?schema=public' \
TEST_REDIS_URL='redis://localhost:6379' \
  pnpm test
```

测试覆盖：加解密、AAD 篡改、Token 校验、设备凭证、跨账户隔离、revision 冲突、
Wi‑Fi 明文不落库、审计、限流、主密钥轮换、账户删除。

## API

### 注册设备

```http
POST /v1/devices
Authorization: Bearer <access token>
Content-Type: application/json

{ "name": "My Laptop", "platform": "linux" }
```

首次注册响应还包含 `recoveryCode`，只显示一次。

新增设备时：

- 已有设备可用 `X-Device-Token` 批准；
- 或使用一次性 `X-Recovery-Code`（每次使用后轮换）；
- 两者都没有时返回 403 `device_approval_required`。

这是为了防止窃取 Access Token 后自助注册设备并下载 Wi‑Fi 密码。

### 写入模块

```http
PUT /v1/sync/network
Authorization: Bearer <access token>
X-Device-Token: <device token>
Content-Type: application/json

{
  "baseRevision": 0,
  "data": {
    "connections": [
      {
        "ssid": "SparkWiFi",
        "security": "wpa2-psk",
        "password": "wifi-password"
      }
    ]
  }
}
```

### 读取模块

```http
GET /v1/sync/network
Authorization: Bearer <access token>
X-Device-Token: <device token>
```

### 状态 / 删除账户

```text
GET    /v1/sync/status
DELETE /v1/sync
```

### 设备管理

```text
GET    /v1/devices
DELETE /v1/devices/:id
```

## 备份

```bash
./deploy/backup/backup.sh
./deploy/backup/restore.sh backups/deepin-sync-<timestamp>.dump
```

数据库备份与 `SYNC_MASTER_KEY` 必须分开保存；缺少主密钥时密文无法恢复。

## 主密钥轮换

```bash
SYNC_OLD_MASTER_KEY='<old 64 hex>' \
SYNC_OLD_MASTER_KEY_VERSION=1 \
SYNC_NEW_MASTER_KEY_VERSION=2 \
SYNC_MASTER_KEY='<new 64 hex>' \
pnpm rotate-master-key
```

轮换只重新封装每账户 DEK，不重加密历史载荷。轮换期间服务端可通过
`SYNC_OLD_MASTER_KEY` + `SYNC_OLD_MASTER_KEY_VERSION` 同时读取旧版本和当前版本。

## 备份

必须同时备份数据库，但**分开保存** `SYNC_MASTER_KEY`。缺少主密钥时密文不可恢复。
删除账户会删除 DEK，旧备份中的密文无法再解密（crypto-shredding 依赖备份生命周期）。

## Docker

```bash
docker compose config
docker compose up -d --build
```

服务只暴露内部 4200 端口，应由现有 Nginx/HTTPS 反向代理接入。

## 生产密钥

不要把主密钥只放在普通 Docker 环境变量中。生产应使用 Docker secret、独立
`0400` 文件或 KMS/HSM 注入；`docker inspect` 不应暴露 `SYNC_MASTER_KEY`。

## 当前阶段

阶段 1：服务端。客户端/守护进程与控制中心适配在后续计划中实现。
