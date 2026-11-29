// Keep the probe on the selected host. Only aggregate counters leave it.
export const sampleCommand = `export LC_ALL=C PATH=/usr/bin:/bin:/usr/sbin:/sbin
case "$(uname -s)" in
  Darwin)
    iostat -n 0 -w 1 -c 2 | awk '$1 ~ /^[0-9]+$/ && $3 ~ /^[0-9]+$/ {idle=$3; n++} END {if (n==2) print "cpu", 100-idle}'
    vm_stat | awk -v total="$(sysctl -n hw.memsize)" '
      NR==1 {page=$(NF-1)}
      /^Anonymous pages:/ {anon=$NF+0}
      /^Pages purgeable:/ {purge=$NF+0}
      /^Pages wired down:/ {wired=$NF+0}
      /^Pages occupied by compressor:/ {compressed=$NF+0}
      END {if (page>0 && total>0 && anon!="" && wired!="" && compressed!="")
        printf "ram %.0f %.0f\\n", ((anon>purge ? anon-purge : 0)+wired+compressed)*page,total}'
    ;;
  Linux)
    { head -n1 /proc/stat; sleep 1; head -n1 /proc/stat; } | awk '
      $1=="cpu" {t=0; for(i=2;i<=9;i++) t+=$i; idle=$5+$6
        if(NR==2 && t>prev) print "cpu", 100*(1-(idle-prevIdle)/(t-prev))
        prev=t; prevIdle=idle}'
    awk '/^MemTotal:/ {t=$2}
         /^MemAvailable:/ {a=$2; have=1}
         /^(MemFree|Buffers|Cached):/ {fallback+=$2}
         END {if(t>0) printf "ram %.0f %.0f\\n",(t-(have?a:fallback))*1024,t*1024}' /proc/meminfo
    ;;
  *) exit 1 ;;
esac
df -Pk / "$HOME" | awk 'NR>1 && $3 ~ /^[0-9]+$/ && $4 ~ /^-?[0-9]+$/ {
    used=$3; avail=$4; for (i=0;i<5;i++) sub(/^[[:space:]]*[^[:space:]]+[[:space:]]+/,"")
    printf "disk %.0f %.0f %s\\n",used*1024,(used+(avail>0?avail:0))*1024,$0
}'`;

export function parseStats(output) {
  const result = {};
  for (const line of output.trim().split("\n")) {
    const [key, a, b, ...mount] = line.trim().split(/\s+/);
    const used = Number(a), total = Number(b);
    if (!Number.isFinite(used) || used < 0) continue;
    if (key === "cpu" && used <= 100) result.cpu = { percent: used };
    if ((key !== "ram" && key !== "disk") || !Number.isFinite(total) || total <= 0) continue;
    const percent = Math.min(100, 100 * used / total);
    if (key === "disk" && result.disk?.percent >= percent) continue;
    result[key] = { percent, used, total, mount: mount.join(" ") };
  }
  return result;
}
