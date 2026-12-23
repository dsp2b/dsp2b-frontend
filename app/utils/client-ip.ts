import { isIP } from "node:net";

// IPv6 用户通常拿到整个 /64，后 64 位可以随意换，所以按前 64 位归并
function normalize(raw: string): string | null {
  const ip = raw.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6) return null;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  const rest = tail ? tail.split(":").length : 0;
  if (tail !== undefined) {
    while (groups.length + rest < 8) groups.push("0");
  }
  return (
    groups
      .concat("0", "0", "0", "0")
      .slice(0, 4)
      .map((group) => Number.parseInt(group, 16).toString(16))
      .join(":") + "::/64"
  );
}

/**
 * 访客的真实地址，用于限流；取不到时返回 null。
 *
 * 只看 X-Forwarded-For，并且从右往左数。网关（Traefik）只信任 Cloudflare 地址段发来的
 * 这个头，并在最右边追加它看到的连接地址，所以：
 * - 经过 Cloudflare：“访客自己写的…, 访客地址（Cloudflare 写入）, Cloudflare 节点”，取倒数第二个；
 * - 绕过 Cloudflare 直连网关：访客写的内容被丢掉，只剩一个连接地址，取它。
 * 这两种情况访客都伪造不了。CF-Connecting-IP 不能用：直连网关时它不会被清掉，可以随意填。
 *
 * 依赖网关的 forwardedHeaders.trustedIPs 只含 Cloudflare。要是在中间多加一层代理，
 * 或者网关不再信任 Cloudflare，这里取到的就是代理的地址，必须一起改。
 */
export function clientIp(request: Request): string | null {
  const hops = (request.headers.get("X-Forwarded-For") ?? "")
    .split(",")
    .filter((hop) => hop.trim());
  const visitor = hops.length > 1 ? hops[hops.length - 2] : hops[0];
  return visitor ? normalize(visitor) : null;
}
