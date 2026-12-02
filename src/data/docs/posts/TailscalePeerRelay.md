---

title: Tailscale Peer Relay
date: 2026-11-20
tags: [Tailscale, Networking]
---

## 一、云厂商控制台配置（安全组放行）

**安全组** → **入方向**，添加规则：

| 优先级 | 策略 | 协议类型 | 端口范围（目的） | 访问来源 | 说明 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `1`（或空余值） | 允许 | **自定义 UDP** | `40000/40000` | `0.0.0.0/0` | Peer Relay 主中继端口（核心必开） |
| `1`（或空余值） | 允许 | **自定义 UDP** | `41641/41641` | `0.0.0.0/0` | Tailscale 默认直连端口（建议放行） |

> 注：如果页面同时启用了云防火墙或实例内 `ufw`/`firewalld`，也需同步放行 `40000/udp`。

---

## 二、系统初始化与 UDP 性能调优

SSH 登服务器（以下按 `root` 用户演示；非 `root` 用户请在命令前加 `sudo`）。


### 0.装软件

```bash
apt update && apt upgrade -y && apt install -y curl sudo ca-certificates gnupg
curl -fsSL https://tailscale.com/install.sh | sh
```

### 1. 检查内存与 Swap（防止 0.5G 小内存溢出）
先看系统是否已自带虚拟内存：
```bash
free -h
```
* **情况 A**：如果 `Swap` 一栏已有容量（例如阿里云 Debian 镜像默认自带 `2.0Gi`），**无需任何操作，直接跳过建 Swap**。
* **情况 B**：如果 `Swap` 显示为 `0B`，再执行以下命令创建 1GB Swap：
  ```bash
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  ```

### 2. 调大系统 UDP 缓冲区上限（防止高带宽突发丢包）
写入 Tailscale 官方推荐的 UDP 缓冲参数：
```bash
cat << 'EOF' > /etc/sysctl.d/99-tailscale-relay.conf
net.core.rmem_max = 7340032
net.core.wmem_max = 7340032
EOF
sysctl --system
```
输出末尾出现 `net.core.rmem_max = 7340032` 和 `net.core.wmem_max = 7340032` 即为生效。

### 3. （可选）检查系统本地防火墙
如果系统启用了 `ufw`，放行端口；未安装或未启用可跳过：
```bash
ufw status
# 若显示 active，执行下面两句：
# ufw allow 40000/udp
# ufw allow 41641/udp
```

---

## 三、Tailscale 网页后台配置 ACL 权限


1. 打开 `https://login.tailscale.com/admin/acls` → 切换到 **JSON editor**。
2. 保留原有规则，加入 `"tagOwners"` 和 `"grants"` 中的中继权限块：

```json
{
	// 1. 定义 tag:relay 标签所有权
	"tagOwners": {
		"tag:relay": ["autogroup:admin"],
	},

	"grants": [
		// 保留原有全部互访规则
		{"src": ["*"], "dst": ["*"], "ip": ["*"]},

		// 2. 允许名下设备通过 tag:relay 进行 Peer Relay 中继
		{
			"src": ["*"],
			"dst": ["tag:relay"],
			"app": {
				"tailscale.com/cap/relay": [],
			},
		},
	],

	"ssh": [
		{
			"action": "check",
			"src":    ["autogroup:member"],
			"dst":    ["autogroup:self"],
			"users":  ["autogroup:nonroot", "root"],
		},
	],
}
```
3. 点击 **Save** 保存。

---

## 四、开启 Peer Relay


### 1. 登录账号并绑定 `tag:relay`
```bash
tailscale up --advertise-tags=tag:relay
```
* 复制终端输出的一串 `https://login.tailscale.com/a/...` 链接到浏览器打开，登录账号并点击 **Connect**。
* 打上标签后，该服务器节点会自动开启 **Expiry disabled（密钥永不过期）**。

### 2. 开启中继端口并绑定服务器【公网 IP】
```bash
tailscale set --relay-server-port=40000 --relay-server-static-endpoints="<你的公网IP>:40000"
```

---

## 五、验证配置是否生效

### 1. 服务端检查（SSH 内执行）
```bash
# 1. 确认 UDP 40000 端口已由 tailscaled 正常监听
ss -ulnp | grep 40000

# 2. 确认 Peer Relay 参数已正确写入（检查公网 IP 与端口格式无误）
tailscale debug prefs | grep -i -A 3 relay
```
同时登录 Tailscale 网页后台 **Machines** 列表，确认该节点名字下方出现 **`tag:relay`**、**`Expiry disabled`** 和蓝色 **`Peer Relay`** 徽章。

### 2. 客户端检查（在主控端电脑 CMD 执行）
确保主控端和被控端客户端均已更新至最新版（≥ v1.86），且**未主动连接 Exit Node**：
```cmd
:: 查看客户端是否已发现你的中继服务器 IP
tailscale debug peer-relay-servers

:: 测试到被控端的路径和延迟（多等几秒让握手完成）
tailscale ping <被控端Tailscale_IP>
```
* **路径优先级**：`直连 (direct)` > `自建中继 (via peer-relay)` > `官方中继 (via DERP)`。
* 只要不再卡在海外 `DERP`，而是显示 `via peer-relay(公网IP:40000)` 或成功 `direct` 直连，即代表配置完成。

---

